import io
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.config import ALLOWED_DOCUMENT_EXTENSIONS, AVATARS_DIR, SAMPLE_DOCUMENTS_DIR
from backend.database.connection import SessionLocal, init_db
from backend.database.models import (
    Conversation,
    ConversationMessage,
    DocumentFingerprint,
    User,
    WhatsAppAccount,
    WhatsAppLinkToken,
)
from backend.main import app
from backend.security.auth import create_access_token, hash_password

init_db()
client = TestClient(app)

VALID_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    b"\x00\x00\x00\x0cIDATx\x9cc```\x00\x00\x00\x04\x00\x01\xf6\x178U"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _create_user(prefix="saas-user"):
    db = SessionLocal()
    try:
        email = f"{prefix}-{uuid.uuid4().hex[:10]}@example.com"
        user = User(
            name="SaaS Test User",
            email=email,
            password_hash=hash_password("StrongTestPass123!"),
            email_verified=False,
            phone_verified=False,
            preferred_verification="email",
            is_active=True,
            role="user",
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        return user.id, email
    finally:
        db.close()


def _cleanup_user(user_id: int):
    user_doc_dir = SAMPLE_DOCUMENTS_DIR / str(user_id)
    if user_doc_dir.exists():
        for p in user_doc_dir.iterdir():
            p.unlink(missing_ok=True)
        user_doc_dir.rmdir()

    user_avatar_dir = AVATARS_DIR / str(user_id)
    if user_avatar_dir.exists():
        for p in user_avatar_dir.iterdir():
            p.unlink(missing_ok=True)
        user_avatar_dir.rmdir()

    db = SessionLocal()
    try:
        db.query(ConversationMessage).filter(ConversationMessage.user_id == user_id).delete()
        db.query(Conversation).filter(Conversation.user_id == user_id).delete()
        db.query(DocumentFingerprint).filter(DocumentFingerprint.user_id == user_id).delete()
        db.query(WhatsAppLinkToken).filter(WhatsAppLinkToken.user_id == user_id).delete()
        db.query(WhatsAppAccount).filter(WhatsAppAccount.user_id == user_id).delete()
        db.query(User).filter(User.id == user_id).delete()
        db.commit()
    finally:
        db.close()


def test_profile_retrieve_update_and_protection():
    user1_id, email1 = _create_user("prof1")
    user2_id, _ = _create_user("prof2")

    try:
        headers1 = {"Authorization": f"Bearer {create_access_token(user1_id)}"}
        headers2 = {"Authorization": f"Bearer {create_access_token(user2_id)}"}

        res = client.get("/api/profile", headers=headers1)
        assert res.status_code == 200
        body = res.json()
        assert body["email"] == email1
        assert body["role"] == "user"
        assert "password_hash" not in body
        assert "token_version" not in body
        assert body["notifications"] == {
            "product_updates": False,
            "document_processing": True,
            "query_alerts": True,
            "security_alerts": True,
        }

        # Valid update
        upd = client.patch(
            "/api/profile",
            json={"name": "Alex Rivera", "phone_number": "+91 98765 43210"},
            headers=headers1,
        )
        assert upd.status_code == 200
        assert upd.json()["name"] == "Alex Rivera"
        assert upd.json()["phone_number"] == "919876543210"

        # Protected fields rejected
        forged = client.patch(
            "/api/profile",
            json={"name": "Alex Rivera", "role": "admin"},
            headers=headers1,
        )
        assert forged.status_code == 422

        # Duplicate phone across accounts rejected
        dup = client.patch(
            "/api/profile",
            json={"name": "Second User", "phone_number": "919876543210"},
            headers=headers2,
        )
        assert dup.status_code == 409
    finally:
        _cleanup_user(user1_id)
        _cleanup_user(user2_id)


def test_profile_avatar_validation_isolation_and_delete():
    user1_id, _ = _create_user("avatar1")
    user2_id, _ = _create_user("avatar2")

    try:
        headers1 = {"Authorization": f"Bearer {create_access_token(user1_id)}"}
        headers2 = {"Authorization": f"Bearer {create_access_token(user2_id)}"}

        # Reject spoofed file content
        bad = client.post(
            "/api/profile/avatar",
            files={"file": ("evil.png", io.BytesIO(b"not-a-png"), "image/png")},
            headers=headers1,
        )
        assert bad.status_code == 400

        # Upload valid PNG
        good = client.post(
            "/api/profile/avatar",
            files={"file": ("avatar.png", io.BytesIO(VALID_PNG_BYTES), "image/png")},
            headers=headers1,
        )
        assert good.status_code == 200
        assert good.json()["has_avatar"] is True

        # Owner can fetch
        fetch1 = client.get("/api/profile/avatar", headers=headers1)
        assert fetch1.status_code == 200
        assert fetch1.content == VALID_PNG_BYTES

        # Another user cannot fetch user1's avatar via /api/profile/avatar
        fetch2 = client.get("/api/profile/avatar", headers=headers2)
        assert fetch2.status_code == 404

        # Delete avatar
        deleted = client.delete("/api/profile/avatar", headers=headers1)
        assert deleted.status_code == 200
        assert deleted.json()["has_avatar"] is False
        assert client.get("/api/profile/avatar", headers=headers1).status_code == 404
    finally:
        _cleanup_user(user1_id)
        _cleanup_user(user2_id)


def test_notification_preferences_and_session_revocation():
    user_id, _ = _create_user("prefs")

    try:
        old_token = create_access_token(user_id)
        old_headers = {"Authorization": f"Bearer {old_token}"}

        pref_res = client.patch(
            "/api/profile/notifications",
            json={
                "product_updates": True,
                "document_processing": False,
                "query_alerts": True,
                "security_alerts": True,
            },
            headers=old_headers,
        )
        assert pref_res.status_code == 200
        assert pref_res.json()["notifications"]["product_updates"] is True
        assert pref_res.json()["notifications"]["document_processing"] is False

        revoke = client.post("/api/auth/sessions/revoke-all", headers=old_headers)
        assert revoke.status_code == 200
        new_token = revoke.json()["access_token"]

        assert client.get("/api/profile", headers=old_headers).status_code == 401
        assert (
            client.get("/api/profile", headers={"Authorization": f"Bearer {new_token}"}).status_code
            == 200
        )
    finally:
        _cleanup_user(user_id)


def test_workspace_conversations_crud_and_cross_user_isolation():
    user1_id, _ = _create_user("conv1")
    user2_id, _ = _create_user("conv2")

    try:
        headers1 = {"Authorization": f"Bearer {create_access_token(user1_id)}"}
        headers2 = {"Authorization": f"Bearer {create_access_token(user2_id)}"}

        created = client.post(
            "/api/conversations",
            json={"title": "Q4 Audit Review"},
            headers=headers1,
        )
        assert created.status_code == 201
        conv_id = created.json()["conversation_id"]
        assert created.json()["title"] == "Q4 Audit Review"

        listed = client.get("/api/conversations", headers=headers1)
        assert listed.status_code == 200
        assert any(c["conversation_id"] == conv_id for c in listed.json()["conversations"])

        # Cross-user access blocked
        assert (
            client.get(f"/api/history/{conv_id}", headers=headers2).status_code == 404
        )
        assert (
            client.patch(
                f"/api/conversations/{conv_id}",
                json={"title": "Hijacked"},
                headers=headers2,
            ).status_code
            == 404
        )
        assert (
            client.delete(f"/api/conversations/{conv_id}", headers=headers2).status_code
            == 404
        )
        assert (
            client.post(
                "/api/query",
                json={"question": "Hello", "conversation_id": conv_id},
                headers=headers2,
            ).status_code
            == 404
        )

        # Rename, clear, delete by owner
        renamed = client.patch(
            f"/api/conversations/{conv_id}",
            json={"title": "Renamed Audit Review"},
            headers=headers1,
        )
        assert renamed.status_code == 200
        assert renamed.json()["title"] == "Renamed Audit Review"

        cleared = client.post(
            f"/api/conversations/{conv_id}/clear",
            headers=headers1,
        )
        assert cleared.status_code == 200
        assert cleared.json()["cleared"] is True

        deleted = client.delete(f"/api/conversations/{conv_id}", headers=headers1)
        assert deleted.status_code == 200
        assert deleted.json()["deleted"] is True
    finally:
        _cleanup_user(user1_id)
        _cleanup_user(user2_id)


def test_document_details_delete_and_whatsapp_status():
    user1_id, _ = _create_user("docs1")
    user2_id, _ = _create_user("docs2")

    try:
        headers1 = {"Authorization": f"Bearer {create_access_token(user1_id)}"}
        headers2 = {"Authorization": f"Bearer {create_access_token(user2_id)}"}

        user_dir = SAMPLE_DOCUMENTS_DIR / str(user1_id)
        user_dir.mkdir(parents=True, exist_ok=True)
        doc_id = f"{uuid.uuid4().hex}_notes.txt"
        (user_dir / doc_id).write_text("Quarterly revenue notes.", encoding="utf-8")

        details = client.get(f"/api/documents/{doc_id}", headers=headers1)
        assert details.status_code == 200
        assert details.json()["original_filename"] == "notes.txt"

        # Cross-user document detail & delete rejected
        assert client.get(f"/api/documents/{doc_id}", headers=headers2).status_code == 404
        assert client.delete(f"/api/documents/{doc_id}", headers=headers2).status_code == 404

        with patch("backend.api.routes_upload.vector_store.remove_document", return_value=2):
            deleted = client.delete(f"/api/documents/{doc_id}", headers=headers1)
        assert deleted.status_code == 200
        assert deleted.json()["deleted"] is True
        assert not (user_dir / doc_id).exists()

        # WhatsApp status endpoint does not expose secrets
        wa_status = client.get("/api/whatsapp/status", headers=headers1)
        assert wa_status.status_code == 200
        wa_data = wa_status.json()
        assert wa_data["linked"] is False
        assert "failed_messages" in wa_data
    finally:
        _cleanup_user(user1_id)
        _cleanup_user(user2_id)


def test_analytics_summary_counts_real_user_data_and_vector_removal():
    import faiss
    import numpy as np
    from backend.retrieval.vector_store import FaissVectorStore

    user1_id, _ = _create_user("an1")
    user2_id, _ = _create_user("an2")

    try:
        headers1 = {"Authorization": f"Bearer {create_access_token(user1_id)}"}
        user_dir = SAMPLE_DOCUMENTS_DIR / str(user1_id)
        user_dir.mkdir(parents=True, exist_ok=True)
        (user_dir / f"{uuid.uuid4().hex}_sales.csv").write_text("a,b\n1,2\n", encoding="utf-8")
        (user_dir / f"{uuid.uuid4().hex}_guide.txt").write_text("hello world", encoding="utf-8")

        conv = client.post(
            "/api/conversations",
            json={"title": "Analytics Count Check"},
            headers=headers1,
        )
        assert conv.status_code == 201
        conv_id = conv.json()["conversation_id"]

        db = SessionLocal()
        try:
            db.add(
                ConversationMessage(
                    conversation_id=conv_id,
                    user_id=user1_id,
                    role="user",
                    content="Count rows",
                )
            )
            db.add(
                ConversationMessage(
                    conversation_id=conv_id,
                    user_id=user1_id,
                    role="assistant",
                    content="1 row",
                )
            )
            db.commit()
        finally:
            db.close()

        summary = client.get("/api/analytics/summary", headers=headers1)
        assert summary.status_code == 200
        data = summary.json()
        assert data["total_queries"] == 1
        assert data["total_conversations"] == 1
        assert data["total_documents"] == 2
        assert data["csv_datasets"] == 1
        assert data["status"] == "active"

        # Verify isolated FAISS vector removal keeps remaining vectors intact
        store = FaissVectorStore.__new__(FaissVectorStore)
        import threading

        store._save_lock = threading.RLock()
        store.index = faiss.IndexFlatIP(4)
        store.index.add(np.array([[1, 0, 0, 0], [0, 1, 0, 0]], dtype=np.float32))
        store.indexed_metadata = [
            {"user_id": user1_id, "source": "docA", "chunk_id": "0", "text": "A"},
            {"user_id": user2_id, "source": "docB", "chunk_id": "0", "text": "B"},
        ]
        store.pending_metadata = [
            {"user_id": user1_id, "source": "docA", "chunk_id": "1", "text": "A2"},
        ]
        with patch.object(store, "_save"):
            removed = store.remove_document(user_id=user1_id, source="docA")
        assert removed == 2
        assert len(store.indexed_metadata) == 1
        assert store.indexed_metadata[0]["user_id"] == user2_id
        assert store.index.ntotal == 1
    finally:
        _cleanup_user(user1_id)
        _cleanup_user(user2_id)
