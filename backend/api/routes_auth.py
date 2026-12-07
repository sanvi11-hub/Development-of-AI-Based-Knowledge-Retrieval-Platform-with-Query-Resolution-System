import re
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from backend.database.connection import get_db
from backend.database.models import EmailOTP, User
from backend.security.auth import (
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)
from backend.security.otp import (
    create_otp_action_token,
    generate_otp,
    hash_otp,
    verify_otp,
    verify_otp_action_token,
)
from backend.security.otp_delivery import (
    send_email_otp,
    send_sms_otp,
)

router = APIRouter(prefix="/auth", tags=["authentication"])

OTP_EXPIRY_MINUTES = 5
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_MAX_REQUESTS_PER_HOUR = 5

OTP_PURPOSE_RESET = "password_reset"
OTP_PURPOSE_CHANGE = "password_change"


def utc_now():
    return datetime.now(timezone.utc)


def normalize_phone(phone: str) -> str:
    """Normalize a phone number to international digit format."""

    normalized = re.sub(r"[\s\-()]", "", phone)

    if normalized.startswith("+"):
        normalized = normalized[1:]

    if not normalized.isdigit() or not 8 <= len(normalized) <= 15:
        raise HTTPException(
            status_code=422,
            detail="Enter a valid international phone number with country code.",
        )

    return normalized


def to_utc(value: datetime) -> datetime:
    """Handle timezone-aware and SQLite-naive datetimes."""

    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)

    return value.astimezone(timezone.utc)


def _find_user_by_identifier(db: Session, identifier: str) -> User | None:
    """Look up an account by email address or international phone number."""

    cleaned = identifier.strip()
    if not cleaned:
        return None

    if "@" in cleaned:
        return db.scalar(
            select(User).where(func.lower(User.email) == cleaned.lower())
        )

    try:
        normalized_phone = normalize_phone(cleaned)
    except HTTPException:
        return None

    return db.scalar(
        select(User).where(User.phone_number == normalized_phone)
    )


def _resolve_otp_target(user: User) -> tuple[str, str] | None:
    """Resolve the user's configured OTP delivery channel and destination."""

    if user.preferred_verification == "sms":
        if not user.phone_number:
            return None
        return "sms", user.phone_number

    return "email", user.email


def _mask_destination(channel: str, destination: str) -> str:
    """Mask an email or phone number for UI display."""

    if channel == "email" and "@" in destination:
        local, domain = destination.split("@", 1)
        prefix = local[0] if local else "*"
        return f"{prefix}***@{domain}"

    if len(destination) > 4:
        return f"{'*' * (len(destination) - 4)}{destination[-4:]}"

    return "****"


def _issue_and_send_otp(
    db: Session,
    user: User,
    purpose: str,
    *,
    enforce_explicit_limits: bool = False,
) -> tuple[str, str] | None:
    """Generate, persist, rate-limit, and deliver an OTP challenge."""

    target = _resolve_otp_target(user)
    if target is None:
        if enforce_explicit_limits:
            raise HTTPException(
                status_code=400,
                detail="No destination is registered for your verification method.",
            )
        return None

    channel, destination = target
    now = utc_now()

    latest_otp = db.scalar(
        select(EmailOTP)
        .where(
            EmailOTP.user_id == user.id,
            EmailOTP.purpose == purpose,
            EmailOTP.used_at.is_(None),
        )
        .order_by(EmailOTP.created_at.desc())
        .limit(1)
    )

    if latest_otp:
        elapsed = (now - to_utc(latest_otp.created_at)).total_seconds()
        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            if enforce_explicit_limits:
                raise HTTPException(
                    status_code=429,
                    detail="Please wait before requesting another verification code.",
                )
            return None

    one_hour_ago = now - timedelta(hours=1)
    request_count = (
        db.scalar(
            select(func.count(EmailOTP.id)).where(
                EmailOTP.user_id == user.id,
                EmailOTP.purpose == purpose,
                EmailOTP.created_at >= one_hour_ago,
            )
        )
        or 0
    )

    if request_count >= OTP_MAX_REQUESTS_PER_HOUR:
        if enforce_explicit_limits:
            raise HTTPException(
                status_code=429,
                detail="Too many verification code requests. Please try again later.",
            )
        return None

    otp = generate_otp()

    # Invalidate previous unused challenges for this user and purpose.
    db.query(EmailOTP).filter(
        EmailOTP.user_id == user.id,
        EmailOTP.purpose == purpose,
        EmailOTP.used_at.is_(None),
    ).update(
        {"used_at": now},
        synchronize_session=False,
    )

    challenge = EmailOTP(
        user_id=user.id,
        channel=channel,
        destination=destination,
        purpose=purpose,
        otp_hash=hash_otp(otp),
        expires_at=now + timedelta(minutes=OTP_EXPIRY_MINUTES),
        attempts=0,
    )

    db.add(challenge)
    db.commit()
    db.refresh(challenge)

    try:
        if channel == "email":
            send_email_otp(destination, otp)
        else:
            send_sms_otp(destination, otp)
    except Exception:
        challenge.used_at = utc_now()
        db.commit()

        raise HTTPException(
            status_code=503,
            detail="OTP delivery failed. Check the verification provider configuration.",
        )

    return channel, destination


def _verify_otp_challenge(
    db: Session,
    user: User,
    purpose: str,
    otp: str,
) -> str:
    """Verify a single-use OTP challenge and return a short-lived action token."""

    target = _resolve_otp_target(user)
    if target is None:
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired verification code.",
        )

    channel, destination = target

    challenge = db.scalar(
        select(EmailOTP)
        .where(
            EmailOTP.user_id == user.id,
            EmailOTP.purpose == purpose,
            EmailOTP.channel == channel,
            EmailOTP.destination == destination,
            EmailOTP.used_at.is_(None),
            EmailOTP.verified_at.is_(None),
        )
        .order_by(EmailOTP.created_at.desc())
        .limit(1)
    )

    if challenge is None:
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired verification code.",
        )

    now = utc_now()

    if to_utc(challenge.expires_at) <= now:
        challenge.used_at = now
        db.commit()

        raise HTTPException(
            status_code=400,
            detail="Verification code has expired.",
        )

    if challenge.attempts >= OTP_MAX_ATTEMPTS:
        challenge.used_at = now
        db.commit()

        raise HTTPException(
            status_code=429,
            detail="Too many incorrect attempts. Request a new code.",
        )

    challenge.attempts += 1

    if not verify_otp(otp, challenge.otp_hash):
        if challenge.attempts >= OTP_MAX_ATTEMPTS:
            challenge.used_at = now

        db.commit()

        raise HTTPException(
            status_code=400,
            detail="Invalid verification code.",
        )

    challenge.verified_at = now
    db.commit()

    return create_otp_action_token(
        user_id=user.id,
        challenge_id=challenge.id,
        purpose=purpose,
        token_version=user.token_version,
    )


def _complete_password_update(
    db: Session,
    user: User,
    challenge_id: int,
    purpose: str,
    new_password: str,
) -> None:
    """Atomically consume a verified OTP challenge, update password, and revoke prior JWTs."""

    now = utc_now()

    claim_result = db.execute(
        update(EmailOTP)
        .where(
            EmailOTP.id == challenge_id,
            EmailOTP.user_id == user.id,
            EmailOTP.purpose == purpose,
            EmailOTP.verified_at.is_not(None),
            EmailOTP.used_at.is_(None),
        )
        .values(used_at=now)
        .execution_options(synchronize_session=False)
    )

    if claim_result.rowcount != 1:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired verification session.",
        )

    # Invalidate any other pending OTP challenges for this user.
    db.execute(
        update(EmailOTP)
        .where(
            EmailOTP.user_id == user.id,
            EmailOTP.used_at.is_(None),
        )
        .values(used_at=now)
        .execution_options(synchronize_session=False)
    )

    user.password_hash = hash_password(new_password)
    user.token_version += 1
    db.commit()
    db.refresh(user)


class SignupRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    verification_method: Literal["email", "sms"] = "email"
    phone_number: str | None = Field(default=None, max_length=20)


class UserResponse(BaseModel):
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
    notifications: dict[str, bool] | None = None


class ForgotPasswordRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)


class ForgotPasswordVerifyRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)
    otp: str = Field(pattern=r"^\d{6}$")


class ForgotPasswordResetRequest(BaseModel):
    reset_token: str = Field(min_length=10)
    new_password: str = Field(min_length=12, max_length=128)


class ChangePasswordVerifyRequest(BaseModel):
    otp: str = Field(pattern=r"^\d{6}$")


class ChangePasswordConfirmRequest(BaseModel):
    change_token: str = Field(min_length=10)
    new_password: str = Field(min_length=12, max_length=128)
    confirm_password: str | None = Field(
        default=None, min_length=12, max_length=128
    )


@router.post(
    "/signup",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def signup(
    request: SignupRequest,
    db: Session = Depends(get_db),
):
    email = str(request.email).strip().lower()

    phone = None

    if request.phone_number:
        phone = normalize_phone(request.phone_number)

    if request.verification_method == "sms" and not phone:
        raise HTTPException(
            status_code=422,
            detail="A mobile number is required for SMS recovery.",
        )

    existing_user = db.scalar(
        select(User).where(func.lower(User.email) == email)
    )

    if existing_user:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists.",
        )

    if phone:
        existing_phone = db.scalar(
            select(User).where(User.phone_number == phone)
        )

        if existing_phone:
            raise HTTPException(
                status_code=409,
                detail="This mobile number is already registered.",
            )

    user = User(
        name=request.name.strip(),
        email=email,
        phone_number=phone,
        password_hash=hash_password(request.password),
        email_verified=False,
        phone_verified=False,
        preferred_verification=request.verification_method,
        is_active=True,
        role="user",
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    return user


@router.post("/sessions/revoke-all")
def revoke_other_sessions(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Invalidate previously issued access tokens and issue a fresh token for the caller."""

    user.token_version += 1
    db.commit()
    db.refresh(user)

    return {
        "message": "All previous sessions have been signed out.",
        "access_token": create_access_token(
            user.id,
            token_version=user.token_version,
        ),
        "token_type": "bearer",
    }


@router.post("/login")
def login(
    form: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    email = form.username.strip().lower()

    user = db.scalar(
        select(User).where(func.lower(User.email) == email)
    )

    if (
        user is None
        or not verify_password(form.password, user.password_hash)
        or not user.is_active
    ):
        raise HTTPException(
            status_code=401,
            detail="Incorrect email or password, or account disabled.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return {
        "access_token": create_access_token(user.id, user.token_version),
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "preferred_verification": user.preferred_verification,
        },
    }


@router.get("/me", response_model=UserResponse)
def get_me(
    user: User = Depends(get_current_user),
):
    return user


@router.post("/sessions/revoke-all")
def revoke_other_sessions(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Invalidate previously issued access tokens and issue a fresh token for the caller."""

    user.token_version += 1
    db.commit()
    db.refresh(user)

    return {
        "message": "All previous sessions have been signed out.",
        "access_token": create_access_token(
            user.id,
            token_version=user.token_version,
        ),
        "token_type": "bearer",
    }


@router.post("/password/forgot/request")
def request_forgot_password(
    request: ForgotPasswordRequest,
    db: Session = Depends(get_db),
):
    """Send a password-reset OTP to a registered account without revealing existence."""

    generic_response = {
        "message": (
            "If a matching account exists, a password reset code has been sent."
        )
    }

    user = _find_user_by_identifier(db, request.identifier)

    if user is None or not user.is_active:
        return generic_response

    _issue_and_send_otp(
        db,
        user,
        OTP_PURPOSE_RESET,
        enforce_explicit_limits=False,
    )

    return generic_response


@router.post("/password/forgot/verify")
def verify_forgot_password(
    request: ForgotPasswordVerifyRequest,
    db: Session = Depends(get_db),
):
    """Verify a password-reset OTP and issue a single-use reset token."""

    user = _find_user_by_identifier(db, request.identifier)

    if user is None or not user.is_active:
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired verification code.",
        )

    reset_token = _verify_otp_challenge(
        db,
        user,
        OTP_PURPOSE_RESET,
        request.otp,
    )

    return {
        "verified": True,
        "reset_token": reset_token,
        "message": "Verification code confirmed. Enter your new password.",
    }


@router.post("/password/forgot/reset")
def reset_forgot_password(
    request: ForgotPasswordResetRequest,
    db: Session = Depends(get_db),
):
    """Complete a password reset using a verified single-use reset token."""

    try:
        token_data = verify_otp_action_token(
            request.reset_token,
            expected_purpose=OTP_PURPOSE_RESET,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc

    user = db.get(User, token_data["user_id"])

    if (
        user is None
        or not user.is_active
        or user.token_version != token_data["token_version"]
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired verification session.",
        )

    _complete_password_update(
        db,
        user,
        token_data["challenge_id"],
        OTP_PURPOSE_RESET,
        request.new_password,
    )

    return {
        "success": True,
        "message": "Your password has been reset. You can now sign in.",
    }


@router.post("/password/change/request")
def request_change_password(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Send a password-change OTP to the authenticated user's registered channel."""

    result = _issue_and_send_otp(
        db,
        current_user,
        OTP_PURPOSE_CHANGE,
        enforce_explicit_limits=True,
    )

    assert result is not None
    channel, destination = result

    return {
        "message": (
            f"A verification code has been sent to your registered "
            f"{'email address' if channel == 'email' else 'mobile number'}."
        ),
        "channel": channel,
        "destination_hint": _mask_destination(channel, destination),
    }


@router.post("/password/change/verify")
def verify_change_password(
    request: ChangePasswordVerifyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Verify a password-change OTP for the authenticated user."""

    change_token = _verify_otp_challenge(
        db,
        current_user,
        OTP_PURPOSE_CHANGE,
        request.otp,
    )

    return {
        "verified": True,
        "change_token": change_token,
        "message": "Verification code confirmed. Enter your new password.",
    }


@router.post("/password/change/confirm")
def confirm_change_password(
    request: ChangePasswordConfirmRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Update the authenticated user's password after OTP verification."""

    if (
        request.confirm_password is not None
        and request.new_password != request.confirm_password
    ):
        raise HTTPException(
            status_code=400,
            detail="New password and confirmation do not match.",
        )

    try:
        token_data = verify_otp_action_token(
            request.change_token,
            expected_purpose=OTP_PURPOSE_CHANGE,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc

    if (
        token_data["user_id"] != current_user.id
        or token_data["token_version"] != current_user.token_version
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired verification session.",
        )

    _complete_password_update(
        db,
        current_user,
        token_data["challenge_id"],
        OTP_PURPOSE_CHANGE,
        request.new_password,
    )

    new_access_token = create_access_token(
        current_user.id,
        current_user.token_version,
    )

    return {
        "success": True,
        "message": "Your password has been updated successfully.",
        "access_token": new_access_token,
        "token_type": "bearer",
    }
