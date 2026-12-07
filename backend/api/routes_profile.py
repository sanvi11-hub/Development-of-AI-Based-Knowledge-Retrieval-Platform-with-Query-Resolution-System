import os
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Response,
    UploadFile,
)
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.api.routes_auth import normalize_phone
from backend.config import (
    ALLOWED_AVATAR_EXTENSIONS,
    AVATARS_DIR,
    MAX_AVATAR_SIZE_MB,
)
from backend.database.connection import get_db
from backend.database.models import User
from backend.security.auth import get_current_user

router = APIRouter(prefix="/profile", tags=["profile"])

AVATAR_MEDIA_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}


class NotificationPreferencesSchema(BaseModel):
    product_updates: bool = False
    document_processing: bool = True
    query_alerts: bool = True
    security_alerts: bool = True


class ProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: EmailStr
    phone_number: str | None = None
    role: str
    preferred_verification: str = "email"
    email_verified: bool = False
    phone_verified: bool = False
    is_active: bool = True
    created_at: datetime | None = None
    has_avatar: bool = False
    notifications: NotificationPreferencesSchema


class UpdateProfileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=100)
    phone_number: str | None = Field(default=None, max_length=20)


class UpdateNotificationPreferencesRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_updates: bool
    document_processing: bool
    query_alerts: bool
    security_alerts: bool


def _resolve_user_avatar_path(user_id: int, filename: str | None) -> Path | None:
    if not filename or Path(filename).name != filename:
        return None
    user_dir = (AVATARS_DIR / str(user_id)).resolve()
    candidate = (user_dir / filename).resolve()
    try:
        candidate.relative_to(user_dir)
    except ValueError:
        return None
    return candidate


def _detect_verified_image_extension(content: bytes, declared_suffix: str) -> str:
    """Validate uploaded avatar magic bytes and extension against an allowlist."""
    if declared_suffix not in ALLOWED_AVATAR_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format. Allowed: PNG, JPG, JPEG, or WebP.",
        )

    if content.startswith(b"\x89PNG\r\n\x1a\n") and declared_suffix == ".png":
        return ".png"

    if content.startswith(b"\xff\xd8\xff") and declared_suffix in {".jpg", ".jpeg"}:
        return ".jpg"

    if (
        len(content) >= 12
        and content[:4] == b"RIFF"
        and content[8:12] == b"WEBP"
        and declared_suffix == ".webp"
    ):
        return ".webp"

    raise HTTPException(
        status_code=400,
        detail="Uploaded file content does not match a valid PNG, JPEG, or WebP image.",
    )


@router.get("", response_model=ProfileResponse)
def get_profile(current_user: User = Depends(get_current_user)):
    return current_user


@router.patch("", response_model=ProfileResponse)
def update_profile(
    request: UpdateProfileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    cleaned_name = request.name.strip()
    if len(cleaned_name) < 2:
        raise HTTPException(
            status_code=422,
            detail="Full name must be at least 2 characters long.",
        )

    cleaned_phone = None
    if request.phone_number is not None and request.phone_number.strip():
        cleaned_phone = normalize_phone(request.phone_number)
        existing_phone_user = db.scalar(
            select(User).where(
                User.phone_number == cleaned_phone,
                User.id != current_user.id,
            )
        )
        if existing_phone_user is not None:
            raise HTTPException(
                status_code=409,
                detail="This phone number is already associated with another account.",
            )

    current_user.name = cleaned_name
    if current_user.phone_number != cleaned_phone:
        current_user.phone_number = cleaned_phone
        current_user.phone_verified = False

    db.commit()
    db.refresh(current_user)
    return current_user


@router.patch("/notifications", response_model=ProfileResponse)
def update_notification_preferences(
    request: UpdateNotificationPreferencesRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    current_user.notify_product_updates = request.product_updates
    current_user.notify_document_processing = request.document_processing
    current_user.notify_query_alerts = request.query_alerts
    current_user.notify_security_alerts = request.security_alerts

    db.commit()
    db.refresh(current_user)
    return current_user


@router.post("/avatar", response_model=ProfileResponse)
async def upload_profile_avatar(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    original_filename = Path(file.filename or "").name
    declared_suffix = Path(original_filename).suffix.lower()

    content = await file.read()
    max_bytes = MAX_AVATAR_SIZE_MB * 1024 * 1024

    if not content:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")

    if len(content) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Profile image exceeds {MAX_AVATAR_SIZE_MB} MB limit.",
        )

    verified_ext = _detect_verified_image_extension(content, declared_suffix)

    user_avatar_dir = (AVATARS_DIR / str(current_user.id)).resolve()
    user_avatar_dir.mkdir(parents=True, exist_ok=True)

    new_filename = f"avatar_{uuid.uuid4().hex}{verified_ext}"
    destination = user_avatar_dir / new_filename

    temp_path = destination.with_suffix(destination.suffix + ".tmp")
    temp_path.write_bytes(content)
    os.replace(temp_path, destination)

    old_path = _resolve_user_avatar_path(
        current_user.id,
        current_user.avatar_filename,
    )

    current_user.avatar_filename = new_filename
    db.commit()
    db.refresh(current_user)

    if old_path is not None and old_path != destination:
        old_path.unlink(missing_ok=True)

    return current_user


@router.get("/avatar")
def get_profile_avatar(current_user: User = Depends(get_current_user)):
    avatar_path = _resolve_user_avatar_path(
        current_user.id,
        current_user.avatar_filename,
    )

    if avatar_path is None or not avatar_path.is_file():
        raise HTTPException(status_code=404, detail="No profile avatar uploaded.")

    media_type = AVATAR_MEDIA_TYPES.get(
        avatar_path.suffix.lower(),
        "application/octet-stream",
    )

    return Response(
        content=avatar_path.read_bytes(),
        media_type=media_type,
        headers={"Cache-Control": "no-store"},
    )


@router.delete("/avatar", response_model=ProfileResponse)
def delete_profile_avatar(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    avatar_path = _resolve_user_avatar_path(
        current_user.id,
        current_user.avatar_filename,
    )

    current_user.avatar_filename = None
    db.commit()
    db.refresh(current_user)

    if avatar_path is not None:
        avatar_path.unlink(missing_ok=True)

    return current_user
