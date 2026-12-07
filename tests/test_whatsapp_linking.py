
import hashlib
import uuid
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from backend.main import app
from backend.database.connection import SessionLocal
from backend.database.models import (
    User,
    WhatsAppAccount,
    WhatsAppLinkToken,
)
from backend.security.auth import (
    create_access_token,
    hash_password,
)

client = TestClient(app)


def create_test_user():
    db = SessionLocal()

    user = User(
        name="WhatsApp Test User",
        email=f"whatsapp-{uuid.uuid4().hex}@example.com",
        password_hash=hash_password("TestPassword123!"),
        email_verified=True,
        phone_verified=False,
        preferred_verification="email",
        is_active=True,
        role="user",
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    user_id = user.id
    db.close()

    return user_id


def cleanup_test_user(user_id):
    db = SessionLocal()

    try:
        db.query(WhatsAppLinkToken).filter(
            WhatsAppLinkToken.user_id == user_id
        ).delete()

        db.query(WhatsAppAccount).filter(
            WhatsAppAccount.user_id == user_id
        ).delete()

        db.query(User).filter(
            User.id == user_id
        ).delete()

        db.commit()
    finally:
        db.close()


def authenticated_headers(user_id):
    token = create_access_token(user_id)

    return {
        "Authorization": f"Bearer {token}"
    }


def test_link_code_requires_authentication():
    response = client.post("/api/whatsapp/link-code")

    assert response.status_code == 401


def test_authenticated_user_can_generate_link_code():
    user_id = create_test_user()

    try:
        response = client.post(
            "/api/whatsapp/link-code",
            headers=authenticated_headers(user_id),
        )

        assert response.status_code == 200

        data = response.json()

        assert data["success"] is True
        assert len(data["link_code"]) == 8
        assert data["link_code"].isdigit()
        assert data["expires_in_minutes"] == 10
        assert "LINK" in data["instruction"]

    finally:
        cleanup_test_user(user_id)


def test_link_code_is_stored_as_hash():
    user_id = create_test_user()

    try:
        response = client.post(
            "/api/whatsapp/link-code",
            headers=authenticated_headers(user_id),
        )

        assert response.status_code == 200

        code = response.json()["link_code"]
        expected_hash = hashlib.sha256(
            code.encode("utf-8")
        ).hexdigest()

        db = SessionLocal()

        try:
            stored_token = db.query(
                WhatsAppLinkToken
            ).filter(
                WhatsAppLinkToken.user_id == user_id
            ).first()

            assert stored_token is not None
            assert stored_token.token_hash == expected_hash
            assert stored_token.token_hash != code
            assert stored_token.used_at is None

        finally:
            db.close()

    finally:
        cleanup_test_user(user_id)


def test_link_code_expires_after_ten_minutes():
    user_id = create_test_user()

    try:
        before_request = datetime.now(timezone.utc)

        response = client.post(
            "/api/whatsapp/link-code",
            headers=authenticated_headers(user_id),
        )

        after_request = datetime.now(timezone.utc)

        assert response.status_code == 200

        db = SessionLocal()

        try:
            stored_token = db.query(
                WhatsAppLinkToken
            ).filter(
                WhatsAppLinkToken.user_id == user_id
            ).first()

            assert stored_token is not None

            expiry = stored_token.expires_at

            if expiry.tzinfo is None:
                expiry = expiry.replace(tzinfo=timezone.utc)

            assert before_request.timestamp() + 590 <= expiry.timestamp()
            assert expiry.timestamp() <= after_request.timestamp() + 610

        finally:
            db.close()

    finally:
        cleanup_test_user(user_id)


def test_generating_new_code_invalidates_previous_code():
    user_id = create_test_user()

    try:
        headers = authenticated_headers(user_id)

        first_response = client.post(
            "/api/whatsapp/link-code",
            headers=headers,
        )

        second_response = client.post(
            "/api/whatsapp/link-code",
            headers=headers,
        )

        assert first_response.status_code == 200
        assert second_response.status_code == 200

        first_code = first_response.json()["link_code"]
        second_code = second_response.json()["link_code"]

        assert first_code != second_code

        first_hash = hashlib.sha256(
            first_code.encode("utf-8")
        ).hexdigest()

        second_hash = hashlib.sha256(
            second_code.encode("utf-8")
        ).hexdigest()

        db = SessionLocal()

        try:
            first_token = db.query(
                WhatsAppLinkToken
            ).filter(
                WhatsAppLinkToken.token_hash == first_hash
            ).first()

            second_token = db.query(
                WhatsAppLinkToken
            ).filter(
                WhatsAppLinkToken.token_hash == second_hash
            ).first()

            assert first_token is None
            assert second_token is not None
            assert second_token.used_at is None

        finally:
            db.close()

    finally:
        cleanup_test_user(user_id)
