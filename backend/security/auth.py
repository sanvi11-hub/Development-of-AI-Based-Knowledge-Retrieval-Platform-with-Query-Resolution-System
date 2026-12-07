
import os
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jwt.exceptions import InvalidTokenError
from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from backend.database.connection import SessionLocal, get_db
from backend.database.models import User

SECRET_KEY = os.getenv("JWT_SECRET_KEY")
if not SECRET_KEY:
    raise RuntimeError(
        "Set JWT_SECRET_KEY in your environment before starting the API."
    )

ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = 30

password_hasher = PasswordHash.recommended()
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")


def hash_password(password: str) -> str:
    return password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    return password_hasher.verify(password, password_hash)


def _resolve_token_version(user_id: int) -> int:
    with SessionLocal() as db:
        user = db.get(User, user_id)
        return user.token_version if user is not None else 0


def create_access_token(
    user_id: int,
    token_version: int | None = None,
) -> str:
    now = datetime.now(timezone.utc)
    resolved_version = (
        _resolve_token_version(user_id)
        if token_version is None
        else token_version
    )
    payload = {
        "sub": str(user_id),
        "type": "access",
        "tv": resolved_version,
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_MINUTES),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired authentication token.",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],
        )
        if payload.get("type", "access") != "access":
            raise unauthorized
        user_id = int(payload["sub"])
        token_version = int(payload.get("tv", 0))
    except (InvalidTokenError, KeyError, TypeError, ValueError):
        raise unauthorized

    user = db.get(User, user_id)

    if (
        user is None
        or not user.is_active
        or token_version != user.token_version
    ):
        raise unauthorized

    return user
