from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from backend.database.connection import SessionLocal, init_db
from backend.database.models import EmailOTP, User
from backend.main import app
from backend.security.auth import create_access_token, hash_password
from backend.security.otp import hash_otp

init_db()
client = TestClient(app)


def _unique_email(prefix="auth-test"):
    return f"{prefix}-{uuid.uuid4().hex[:10]}@example.com"


def _unique_phone():
    digits = str(int(uuid.uuid4().hex[:10], 16)).zfill(10)[:10]
    return f"91{digits}"


def create_test_user(
    *,
    channel="email",
    password="OldStrongPassword123!",
    phone_number=None,
):
    db = SessionLocal()
    email = _unique_email()
    resolved_phone = (
        phone_number if phone_number is not None else (_unique_phone() if channel == "sms" else None)
    )

    user = User(
        name="OTP Test User",
        email=email,
        phone_number=resolved_phone,
        password_hash=hash_password(password),
        email_verified=False,
        phone_verified=False,
        preferred_verification=channel,
        is_active=True,
        role="user",
    )

    db.add(user)
    db.commit()
    db.refresh(user)
    user_id = user.id
    db.close()

    return user_id, email, resolved_phone


def create_test_otp(
    user_id,
    *,
    channel="email",
    destination=None,
    purpose="password_reset",
    otp="123456",
    expired=False,
    verified=False,
    used=False,
    created_at=None,
):
    db = SessionLocal()
    now = datetime.now(timezone.utc)
    user = db.get(User, user_id)

    resolved_destination = destination or (
        user.phone_number if channel == "sms" else user.email
    )

    challenge = EmailOTP(
        user_id=user_id,
        channel=channel,
        destination=resolved_destination,
        purpose=purpose,
        otp_hash=hash_otp(otp),
        expires_at=(
            now - timedelta(minutes=1)
            if expired
            else now + timedelta(minutes=5)
        ),
        verified_at=now if verified else None,
        used_at=now if used else None,
        attempts=0,
        created_at=created_at or now,
    )

    db.add(challenge)
    db.commit()
    db.refresh(challenge)
    challenge_id = challenge.id
    db.close()

    return challenge_id


def cleanup_user_by_email(email: str):
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == email.lower()).first()
        if user:
            db.query(EmailOTP).filter(EmailOTP.user_id == user.id).delete()
            db.query(User).filter(User.id == user.id).delete()
            db.commit()
    finally:
        db.close()


def cleanup_test_user(user_id: int):
    db = SessionLocal()
    try:
        db.query(EmailOTP).filter(EmailOTP.user_id == user_id).delete()
        db.query(User).filter(User.id == user_id).delete()
        db.commit()
    finally:
        db.close()


def test_signup_succeeds_without_otp_provider_and_unverified_user_can_login(monkeypatch):
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    monkeypatch.delenv("RESEND_FROM_EMAIL", raising=False)
    monkeypatch.delenv("MSG91_AUTH_KEY", raising=False)
    monkeypatch.delenv("MSG91_OTP_TEMPLATE_ID", raising=False)

    email = _unique_email("signup")
    password = "ValidPassword123!"

    try:
        with (
            patch("backend.api.routes_auth.send_email_otp") as mock_email,
            patch("backend.api.routes_auth.send_sms_otp") as mock_sms,
        ):
            signup_res = client.post(
                "/api/auth/signup",
                json={
                    "name": "New User",
                    "email": email,
                    "password": password,
                    "verification_method": "email",
                },
            )

        assert signup_res.status_code == 201
        mock_email.assert_not_called()
        mock_sms.assert_not_called()

        db = SessionLocal()
        created = db.query(User).filter(User.email == email).first()
        assert created is not None
        assert created.email_verified is False
        assert created.phone_verified is False
        db.close()

        login_res = client.post(
            "/api/auth/login",
            data={"username": email, "password": password},
        )
        assert login_res.status_code == 200
        token = login_res.json()["access_token"]

        me_res = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert me_res.status_code == 200
        assert me_res.json()["email"] == email
    finally:
        cleanup_user_by_email(email)


def test_forgot_password_request_does_not_leak_account_existence():
    response = client.post(
        "/api/auth/password/forgot/request",
        json={"identifier": _unique_email("missing")},
    )
    assert response.status_code == 200
    assert "If a matching account exists" in response.json()["message"]


def test_forgot_password_email_flow_and_session_invalidation():
    old_pw = "OldPassword1234!"
    new_pw = "NewPassword5678!"
    user_id, email, _ = create_test_user(channel="email", password=old_pw)

    try:
        old_token = create_access_token(user_id)

        with patch("backend.api.routes_auth.send_email_otp") as mock_send:
            mock_send.return_value = True
            req_res = client.post(
                "/api/auth/password/forgot/request",
                json={"identifier": email},
            )

        assert req_res.status_code == 200
        mock_send.assert_called_once()
        sent_dest, sent_otp = mock_send.call_args.args
        assert sent_dest == email
        assert len(sent_otp) == 6 and sent_otp.isdigit()

        verify_res = client.post(
            "/api/auth/password/forgot/verify",
            json={"identifier": email, "otp": sent_otp},
        )
        assert verify_res.status_code == 200
        reset_token = verify_res.json()["reset_token"]

        # Same OTP cannot be verified a second time.
        reuse_verify = client.post(
            "/api/auth/password/forgot/verify",
            json={"identifier": email, "otp": sent_otp},
        )
        assert reuse_verify.status_code == 400

        reset_res = client.post(
            "/api/auth/password/forgot/reset",
            json={"reset_token": reset_token, "new_password": new_pw},
        )
        assert reset_res.status_code == 200

        # Reset token cannot be reused.
        reuse_reset = client.post(
            "/api/auth/password/forgot/reset",
            json={"reset_token": reset_token, "new_password": "AnotherPassword123!"},
        )
        assert reuse_reset.status_code == 400

        # Old password no longer works.
        old_login = client.post(
            "/api/auth/login",
            data={"username": email, "password": old_pw},
        )
        assert old_login.status_code == 401

        # Pre-reset JWT is invalidated.
        stale_me = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {old_token}"},
        )
        assert stale_me.status_code == 401

        # New password works.
        new_login = client.post(
            "/api/auth/login",
            data={"username": email, "password": new_pw},
        )
        assert new_login.status_code == 200
    finally:
        cleanup_test_user(user_id)


def test_forgot_password_sms_channel_identifier():
    old_pw = "SmsOldPassword123!"
    new_pw = "SmsNewPassword456!"
    user_id, email, phone = create_test_user(channel="sms", password=old_pw)

    try:
        with patch("backend.api.routes_auth.send_sms_otp") as mock_sms:
            mock_sms.return_value = True
            req_res = client.post(
                "/api/auth/password/forgot/request",
                json={"identifier": f"+{phone}"},
            )

        assert req_res.status_code == 200
        mock_sms.assert_called_once()
        sent_dest, sent_otp = mock_sms.call_args.args
        assert sent_dest == phone

        verify_res = client.post(
            "/api/auth/password/forgot/verify",
            json={"identifier": f"+{phone}", "otp": sent_otp},
        )
        assert verify_res.status_code == 200
        reset_token = verify_res.json()["reset_token"]

        reset_res = client.post(
            "/api/auth/password/forgot/reset",
            json={"reset_token": reset_token, "new_password": new_pw},
        )
        assert reset_res.status_code == 200

        new_login = client.post(
            "/api/auth/login",
            data={"username": email, "password": new_pw},
        )
        assert new_login.status_code == 200
    finally:
        cleanup_test_user(user_id)


def test_incorrect_expired_and_max_attempt_otps_rejected():
    user_id, email, _ = create_test_user(channel="email")

    try:
        # Expired OTP
        create_test_otp(user_id, purpose="password_reset", otp="123456", expired=True)
        expired_res = client.post(
            "/api/auth/password/forgot/verify",
            json={"identifier": email, "otp": "123456"},
        )
        assert expired_res.status_code == 400
        assert expired_res.json()["detail"] == "Verification code has expired."

        # Incorrect OTP + max attempts
        create_test_otp(user_id, purpose="password_reset", otp="654321")
        for _ in range(5):
            bad_res = client.post(
                "/api/auth/password/forgot/verify",
                json={"identifier": email, "otp": "999999"},
            )
        assert bad_res.status_code == 400

        locked_res = client.post(
            "/api/auth/password/forgot/verify",
            json={"identifier": email, "otp": "654321"},
        )
        assert locked_res.status_code == 400
    finally:
        cleanup_test_user(user_id)


def test_password_reset_cannot_bypass_otp_verification():
    res = client.post(
        "/api/auth/password/forgot/reset",
        json={
            "reset_token": "not-a-valid-reset-token",
            "new_password": "ValidNewPassword123!",
        },
    )
    assert res.status_code == 400


def test_authenticated_change_password_flow_and_unauthenticated_blocked():
    assert client.post("/api/auth/password/change/request").status_code == 401
    assert (
        client.post(
            "/api/auth/password/change/verify",
            json={"otp": "123456"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/password/change/confirm",
            json={
                "change_token": "some-invalid-token",
                "new_password": "ValidNewPassword123!",
            },
        ).status_code
        == 401
    )

    old_pw = "CurrentPassword123!"
    new_pw = "UpdatedPassword456!"
    user_id, email, _ = create_test_user(channel="email", password=old_pw)

    try:
        old_token = create_access_token(user_id)
        headers = {"Authorization": f"Bearer {old_token}"}

        with patch("backend.api.routes_auth.send_email_otp") as mock_send:
            mock_send.return_value = True
            req_res = client.post("/api/auth/password/change/request", headers=headers)

        assert req_res.status_code == 200
        assert req_res.json()["channel"] == "email"
        _, sent_otp = mock_send.call_args.args

        verify_res = client.post(
            "/api/auth/password/change/verify",
            json={"otp": sent_otp},
            headers=headers,
        )
        assert verify_res.status_code == 200
        change_token = verify_res.json()["change_token"]

        confirm_res = client.post(
            "/api/auth/password/change/confirm",
            json={
                "change_token": change_token,
                "new_password": new_pw,
                "confirm_password": new_pw,
            },
            headers=headers,
        )
        assert confirm_res.status_code == 200
        fresh_token = confirm_res.json()["access_token"]

        # Old JWT is invalidated, fresh JWT works.
        assert client.get("/api/auth/me", headers=headers).status_code == 401
        assert (
            client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {fresh_token}"},
            ).status_code
            == 200
        )

        # Old password rejected, new password accepted.
        assert (
            client.post(
                "/api/auth/login",
                data={"username": email, "password": old_pw},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/api/auth/login",
                data={"username": email, "password": new_pw},
            ).status_code
            == 200
        )
    finally:
        cleanup_test_user(user_id)


def test_otp_cannot_be_reused_across_accounts_or_operations():
    user_a_id, email_a, _ = create_test_user(channel="email")
    user_b_id, email_b, _ = create_test_user(channel="email")

    try:
        token_a = create_access_token(user_a_id)
        token_b = create_access_token(user_b_id)

        # 1. Password-reset OTP for user A cannot verify password-change for user A.
        create_test_otp(user_a_id, purpose="password_reset", otp="111222")
        cross_op_verify = client.post(
            "/api/auth/password/change/verify",
            json={"otp": "111222"},
            headers={"Authorization": f"Bearer {token_a}"},
        )
        assert cross_op_verify.status_code == 400

        # 2. Password-reset token for user A cannot be used on password/change/confirm.
        reset_verify = client.post(
            "/api/auth/password/forgot/verify",
            json={"identifier": email_a, "otp": "111222"},
        )
        assert reset_verify.status_code == 200
        reset_token = reset_verify.json()["reset_token"]

        cross_op_confirm = client.post(
            "/api/auth/password/change/confirm",
            json={
                "change_token": reset_token,
                "new_password": "CrossOpPassword123!",
            },
            headers={"Authorization": f"Bearer {token_a}"},
        )
        assert cross_op_confirm.status_code == 400

        # 3. Password-change OTP and change_token for user A cannot be used by user B.
        create_test_otp(user_a_id, purpose="password_change", otp="333444")
        cross_user_verify = client.post(
            "/api/auth/password/change/verify",
            json={"otp": "333444"},
            headers={"Authorization": f"Bearer {token_b}"},
        )
        assert cross_user_verify.status_code == 400

        verify_a = client.post(
            "/api/auth/password/change/verify",
            json={"otp": "333444"},
            headers={"Authorization": f"Bearer {token_a}"},
        )
        assert verify_a.status_code == 200
        change_token_a = verify_a.json()["change_token"]

        cross_user_confirm = client.post(
            "/api/auth/password/change/confirm",
            json={
                "change_token": change_token_a,
                "new_password": "CrossUserPassword123!",
            },
            headers={"Authorization": f"Bearer {token_b}"},
        )
        assert cross_user_confirm.status_code == 400

        # 4. Forgot-password OTP for user A cannot verify user B.
        create_test_otp(user_a_id, purpose="password_reset", otp="555666")
        cross_forgot = client.post(
            "/api/auth/password/forgot/verify",
            json={"identifier": email_b, "otp": "555666"},
        )
        assert cross_forgot.status_code == 400
    finally:
        cleanup_test_user(user_a_id)
        cleanup_test_user(user_b_id)
