
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from jwt.exceptions import InvalidTokenError

OTP_LENGTH = 6
OTP_ACTION_TOKEN_MINUTES = 10
OTP_TOKEN_ALGORITHM = "HS256"


def generate_otp() -> str:
    """Generate a cryptographically secure six-digit OTP."""
    return f"{secrets.randbelow(10 ** OTP_LENGTH):06d}"


def _get_otp_secret() -> str:
    """
    Get the secret used to hash OTPs.

    OTP_SECRET_KEY is preferred. JWT_SECRET_KEY is retained
    as a fallback for local development compatibility.
    """
    secret = (
        os.getenv("OTP_SECRET_KEY")
        or os.getenv("JWT_SECRET_KEY")
    )

    if not secret:
        raise RuntimeError(
            "Set OTP_SECRET_KEY or JWT_SECRET_KEY "
            "before generating OTPs."
        )

    return secret


def hash_otp(otp: str) -> str:
    """Create a keyed SHA-256 hash of an OTP."""
    if not otp.isdigit() or len(otp) != OTP_LENGTH:
        raise ValueError("OTP must contain exactly six digits.")

    secret = _get_otp_secret().encode("utf-8")

    return hmac.new(
        secret,
        otp.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def verify_otp(otp: str, stored_hash: str) -> bool:
    """Compare an OTP against its stored hash securely."""
    if not otp.isdigit() or len(otp) != OTP_LENGTH:
        return False

    calculated_hash = hash_otp(otp)

    return hmac.compare_digest(
        calculated_hash,
        stored_hash,
    )


def create_otp_action_token(
    user_id: int,
    challenge_id: int,
    purpose: str,
    token_version: int,
    expires_minutes: int = OTP_ACTION_TOKEN_MINUTES,
) -> str:
    """Create a short-lived, purpose-bound token after OTP verification."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "cid": challenge_id,
        "purpose": purpose,
        "type": "otp_action",
        "tv": token_version,
        "iat": now,
        "exp": now + timedelta(minutes=expires_minutes),
    }
    return jwt.encode(
        payload,
        _get_otp_secret(),
        algorithm=OTP_TOKEN_ALGORITHM,
    )


def verify_otp_action_token(
    token: str,
    expected_purpose: str,
) -> dict:
    """Decode and validate an OTP action token for a specific purpose."""
    try:
        payload = jwt.decode(
            token,
            _get_otp_secret(),
            algorithms=[OTP_TOKEN_ALGORITHM],
        )
        if payload.get("type") != "otp_action":
            raise ValueError("Invalid token type.")
        if payload.get("purpose") != expected_purpose:
            raise ValueError("Invalid token purpose.")
        return {
            "user_id": int(payload["sub"]),
            "challenge_id": int(payload["cid"]),
            "token_version": int(payload["tv"]),
        }
    except (InvalidTokenError, KeyError, TypeError, ValueError) as exc:
        raise ValueError("Invalid or expired verification session.") from exc
