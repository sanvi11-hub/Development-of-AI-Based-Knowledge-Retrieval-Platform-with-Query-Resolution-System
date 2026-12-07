
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from dotenv import load_dotenv

# Load the project environment before importing backend modules.
PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env", override=False)

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.database.connection import Base
from backend.database.models import DocumentFingerprint


def create_test_session(tmp_path):
    """Create an isolated database for WhatsApp document tests."""
    test_engine = create_engine(
        f"sqlite:///{(tmp_path / 'whatsapp_test.db').as_posix()}",
        connect_args={"check_same_thread": False},
    )

    Base.metadata.create_all(bind=test_engine)

    test_session_local = sessionmaker(
        bind=test_engine,
        autoflush=False,
        expire_on_commit=False,
    )

    return test_engine, test_session_local


def test_cached_document_reuse(tmp_path):

    test_engine, test_session_local = create_test_session(tmp_path)

    try:
        with TemporaryDirectory() as temp_dir:

            user_id = 98765
            message_id = "wamid.test_cached_document_001"
            filename = "cached_test.txt"

            user_directory = Path(temp_dir) / str(user_id)
            user_directory.mkdir(parents=True)

            message_key = hashlib.sha256(
                message_id.encode("utf-8")
            ).hexdigest()[:24]

            destination_name = f"wa_{message_key}_{filename}"

            cached_file = user_directory / destination_name
            cached_file.write_text(
                "This is a cached document for retry testing.",
                encoding="utf-8",
            )

            fake_chunks = [
                {
                    "text": "This is a cached document for retry testing.",
                    "metadata": {"source": filename},
                }
            ]

            with (
                patch(
                    "backend.api.routes_whatsapp.SAMPLE_DOCUMENTS_DIR",
                    Path(temp_dir),
                ),
                patch(
                    "backend.api.routes_whatsapp.SessionLocal",
                    test_session_local,
                ),
                patch(
                    "backend.api.routes_whatsapp.download_whatsapp_document"
                ) as download_mock,
                patch(
                    "backend.api.routes_whatsapp.ingest_file",
                    return_value={
                        "status": "processed",
                        "chunks": fake_chunks,
                    },
                ) as ingest_mock,
                patch(
                    "backend.api.routes_whatsapp.vector_store.add_chunks",
                    return_value=1,
                ) as index_mock,
                patch(
                    "backend.api.routes_whatsapp.send_whatsapp_message"
                ) as send_mock,
            ):

                from backend.api.routes_whatsapp import (
                    process_incoming_document,
                )

                result = process_incoming_document(
                    sender="15550000000",
                    media_id="test_media_id",
                    filename=filename,
                    user_id=user_id,
                    message_id=message_id,
                )

                assert result is True

                download_mock.assert_not_called()
                ingest_mock.assert_called_once()
                index_mock.assert_called_once()

                indexed_chunks = index_mock.call_args.args[0]
                assert indexed_chunks[0]["user_id"] == user_id

                send_mock.assert_called_once()

                print("Cached document reuse: PASSED")
                print("Meta download skipped: PASSED")
                print("Document ingestion: PASSED")
                print("FAISS indexing: PASSED")
                print("User isolation metadata: PASSED")
                print("WhatsApp confirmation: PASSED")

    finally:
        test_engine.dispose()


def test_duplicate_whatsapp_document_skips_indexing(tmp_path):

    test_engine, test_session_local = create_test_session(tmp_path)

    try:
        with TemporaryDirectory() as temp_dir:

            user_id = 98766
            filename = "duplicate_test.txt"
            content = b"This is identical WhatsApp document content."

            with (
                patch(
                    "backend.api.routes_whatsapp.SAMPLE_DOCUMENTS_DIR",
                    Path(temp_dir),
                ),
                patch(
                    "backend.api.routes_whatsapp.SessionLocal",
                    test_session_local,
                ),
                patch(
                    "backend.api.routes_whatsapp.download_whatsapp_document",
                    return_value=content,
                ) as download_mock,
                patch(
                    "backend.api.routes_whatsapp.ingest_file",
                    return_value={
                        "status": "processed",
                        "chunks": [
                            {
                                "text": content.decode("utf-8"),
                                "metadata": {"source": filename},
                            }
                        ],
                    },
                ) as ingest_mock,
                patch(
                    "backend.api.routes_whatsapp.vector_store.add_chunks",
                    return_value=1,
                ) as index_mock,
                patch(
                    "backend.api.routes_whatsapp.send_whatsapp_message"
                ) as send_mock,
            ):

                from backend.api.routes_whatsapp import (
                    process_incoming_document,
                )

                # First upload: document should be indexed and registered.
                first_result = process_incoming_document(
                    sender="15550000000",
                    media_id="media_first",
                    filename=filename,
                    user_id=user_id,
                    message_id="wamid.first_duplicate_test",
                )

                assert first_result is True
                assert ingest_mock.call_count == 1
                assert index_mock.call_count == 1

                # Second upload: different message ID, identical file bytes.
                second_result = process_incoming_document(
                    sender="15550000000",
                    media_id="media_second",
                    filename=filename,
                    user_id=user_id,
                    message_id="wamid.second_duplicate_test",
                )

                assert second_result is True

                # The duplicate must not be ingested or indexed again.
                assert download_mock.call_count == 2
                assert ingest_mock.call_count == 1
                assert index_mock.call_count == 1

                # Verify that the original fingerprint remains registered.
                db = test_session_local()

                try:
                    records = (
                        db.query(DocumentFingerprint)
                        .filter(
                            DocumentFingerprint.user_id == user_id
                        )
                        .all()
                    )

                    assert len(records) == 1
                    assert records[0].original_filename == filename
                    assert records[0].file_hash == hashlib.sha256(
                        content
                    ).hexdigest()

                finally:
                    db.close()

                assert send_mock.call_count == 2

                duplicate_message = send_mock.call_args.args[1]
                assert "already been uploaded" in duplicate_message

                print("First WhatsApp upload: PASSED")
                print("Duplicate content detected: PASSED")
                print("Duplicate ingestion skipped: PASSED")
                print("Duplicate FAISS indexing skipped: PASSED")
                print("Original fingerprint preserved: PASSED")
                print("Duplicate confirmation sent: PASSED")

    finally:
        test_engine.dispose()


def test_same_whatsapp_document_allowed_for_different_users(tmp_path):

    test_engine, test_session_local = create_test_session(tmp_path)

    try:
        with TemporaryDirectory() as temp_dir:

            filename = "shared_content.txt"
            content = b"Identical content uploaded by two different users."

            with (
                patch(
                    "backend.api.routes_whatsapp.SAMPLE_DOCUMENTS_DIR",
                    Path(temp_dir),
                ),
                patch(
                    "backend.api.routes_whatsapp.SessionLocal",
                    test_session_local,
                ),
                patch(
                    "backend.api.routes_whatsapp.download_whatsapp_document",
                    return_value=content,
                ),
                patch(
                    "backend.api.routes_whatsapp.ingest_file",
                    return_value={
                        "status": "processed",
                        "chunks": [
                            {
                                "text": content.decode("utf-8"),
                                "metadata": {"source": filename},
                            }
                        ],
                    },
                ) as ingest_mock,
                patch(
                    "backend.api.routes_whatsapp.vector_store.add_chunks",
                    return_value=1,
                ) as index_mock,
                patch(
                    "backend.api.routes_whatsapp.send_whatsapp_message"
                ),
            ):

                from backend.api.routes_whatsapp import (
                    process_incoming_document,
                )

                first_result = process_incoming_document(
                    sender="15550000001",
                    media_id="media_user_one",
                    filename=filename,
                    user_id=98771,
                    message_id="wamid.user_one",
                )

                second_result = process_incoming_document(
                    sender="15550000002",
                    media_id="media_user_two",
                    filename=filename,
                    user_id=98772,
                    message_id="wamid.user_two",
                )

                assert first_result is True
                assert second_result is True

                # Both users must independently process identical content.
                assert ingest_mock.call_count == 2
                assert index_mock.call_count == 2

                db = test_session_local()

                try:
                    records = (
                        db.query(DocumentFingerprint)
                        .filter(
                            DocumentFingerprint.user_id.in_(
                                [98771, 98772]
                            )
                        )
                        .all()
                    )

                    assert len(records) == 2
                    assert {record.user_id for record in records} == {
                        98771,
                        98772,
                    }

                    assert all(
                        record.file_hash == hashlib.sha256(
                            content
                        ).hexdigest()
                        for record in records
                    )

                finally:
                    db.close()

                print("User 1 document indexed: PASSED")
                print("User 2 document indexed: PASSED")
                print("Cross-user isolation: PASSED")
                print("Separate fingerprints: PASSED")

    finally:
        test_engine.dispose()

if __name__ == "__main__":
    import pytest

    pytest.main([__file__, "-v"])
