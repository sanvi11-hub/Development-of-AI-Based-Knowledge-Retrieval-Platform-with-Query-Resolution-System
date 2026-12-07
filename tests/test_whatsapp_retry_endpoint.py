
from unittest.mock import patch, MagicMock

from fastapi.testclient import TestClient

from backend.main import app
from backend.api.routes_whatsapp import get_current_user


client = TestClient(app)


def fake_user(user_id):
    user = MagicMock()
    user.id = user_id
    return user


def test_owner_can_queue_retry():
    app.dependency_overrides[get_current_user] = lambda: fake_user(3)

    with patch(
        "backend.api.routes_whatsapp.get_whatsapp_retry_owner",
        return_value=3,
    ), patch(
        "backend.api.routes_whatsapp.retry_whatsapp_message"
    ) as retry_worker:

        response = client.post(
            "/api/whatsapp/retry/wamid.test_owner"
        )

        assert response.status_code == 202
        assert response.json()["status"] == "queued"
        retry_worker.assert_called_once_with("wamid.test_owner")

    app.dependency_overrides.clear()


def test_other_user_cannot_retry():
    app.dependency_overrides[get_current_user] = lambda: fake_user(4)

    with patch(
        "backend.api.routes_whatsapp.get_whatsapp_retry_owner",
        return_value=3,
    ), patch(
        "backend.api.routes_whatsapp.retry_whatsapp_message"
    ) as retry_worker:

        response = client.post(
            "/api/whatsapp/retry/wamid.test_owner"
        )

        assert response.status_code == 403
        retry_worker.assert_not_called()

    app.dependency_overrides.clear()


def test_nonexistent_retry_message():
    app.dependency_overrides[get_current_user] = lambda: fake_user(3)

    with patch(
        "backend.api.routes_whatsapp.get_whatsapp_retry_owner",
        return_value=None,
    ), patch(
        "backend.api.routes_whatsapp.retry_whatsapp_message"
    ) as retry_worker:

        response = client.post(
            "/api/whatsapp/retry/wamid.test_missing"
        )

        assert response.status_code == 404
        retry_worker.assert_not_called()

    app.dependency_overrides.clear()


def test_manual_retry_resets_exhausted_failed_message(tmp_path, monkeypatch):
    from datetime import datetime, timedelta, timezone
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    import backend.api.routes_whatsapp as whatsapp_mod
    from backend.database.connection import Base
    from backend.database.models import WhatsAppProcessedMessage

    db_path = tmp_path / "manual_retry.db"
    engine = create_engine(
        f"sqlite:///{db_path.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(bind=engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(whatsapp_mod, "SessionLocal", TestSession)

    db = TestSession()
    db.add(
        WhatsAppProcessedMessage(
            message_id="wamid.exhausted_001",
            status="failed",
            retry_count=3,
            last_error="Old stale error",
            next_retry_at=datetime.now(timezone.utc) + timedelta(minutes=10),
        )
    )
    db.commit()
    db.close()

    app.dependency_overrides[get_current_user] = lambda: fake_user(3)
    with patch(
        "backend.api.routes_whatsapp.get_whatsapp_retry_owner",
        return_value=3,
    ), patch(
        "backend.api.routes_whatsapp.retry_whatsapp_message"
    ) as retry_worker:
        res = client.post("/api/whatsapp/retry/wamid.exhausted_001")
        assert res.status_code == 202
        retry_worker.assert_called_once_with("wamid.exhausted_001")

    db = TestSession()
    row = db.query(WhatsAppProcessedMessage).filter_by(message_id="wamid.exhausted_001").one()
    assert row.retry_count == 2
    assert row.next_retry_at is None
    assert row.last_error is None
    db.close()

    # Now claim_whatsapp_message_for_retry MUST accept it!
    assert whatsapp_mod.claim_whatsapp_message_for_retry("wamid.exhausted_001") is True

    app.dependency_overrides.clear()
    engine.dispose()


def test_dismiss_failed_message_owner_only(tmp_path):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from backend.database.connection import Base, get_db
    from backend.database.models import WhatsAppProcessedMessage

    db_path = tmp_path / "dismiss_retry.db"
    engine = create_engine(
        f"sqlite:///{db_path.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(bind=engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    db = TestSession()
    db.add(
        WhatsAppProcessedMessage(
            message_id="wamid.dismiss_001",
            status="failed",
            retry_count=3,
            last_error="Old stale error",
        )
    )
    db.commit()
    db.close()

    def override_get_db():
        s = TestSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = lambda: fake_user(4)
    with patch(
        "backend.api.routes_whatsapp.get_whatsapp_retry_owner",
        return_value=3,
    ):
        forbidden = client.delete("/api/whatsapp/retry/wamid.dismiss_001")
        assert forbidden.status_code == 403

    app.dependency_overrides[get_current_user] = lambda: fake_user(3)
    with patch(
        "backend.api.routes_whatsapp.get_whatsapp_retry_owner",
        return_value=3,
    ):
        ok = client.delete("/api/whatsapp/retry/wamid.dismiss_001")
        assert ok.status_code == 200
        assert ok.json()["success"] is True

    db = TestSession()
    assert db.query(WhatsAppProcessedMessage).filter_by(message_id="wamid.dismiss_001").first() is None
    db.close()

    app.dependency_overrides.clear()
    engine.dispose()


if __name__ == "__main__":
    test_owner_can_queue_retry()
    print("Owner retry authorization: PASSED")

    test_other_user_cannot_retry()
    print("Cross-user retry rejection: PASSED")

    test_nonexistent_retry_message()
    print("Nonexistent message rejection: PASSED")

    print("\nALL RETRY ENDPOINT TESTS PASSED.")
