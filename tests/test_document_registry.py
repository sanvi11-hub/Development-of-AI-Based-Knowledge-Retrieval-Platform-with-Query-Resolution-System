from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.database.connection import Base
from backend.database.models import DocumentFingerprint
from backend.ingestion.document_registry import (
    calculate_file_hash,
    find_existing_document,
    register_document,
)


def test_same_user_duplicate_is_detected(tmp_path):
    engine = create_engine(
        f"sqlite:///{(tmp_path / 'registry.db').as_posix()}",
        connect_args={"check_same_thread": False},
    )

    Base.metadata.create_all(bind=engine)

    TestSession = sessionmaker(
        bind=engine,
        autoflush=False,
        expire_on_commit=False,
    )

    content = b"Identical document content"
    file_hash = calculate_file_hash(content)

    db = TestSession()

    try:
        registered = register_document(
            db=db,
            user_id=98765,
            file_hash=file_hash,
            document_id="first_document.txt",
            original_filename="first_document.txt",
        )

        existing = find_existing_document(
            db,
            user_id=98765,
            file_hash=file_hash,
        )

        assert existing is not None
        assert existing.document_id == registered.document_id
        assert existing.document_id == "first_document.txt"

    finally:
        db.close()
        engine.dispose()


def test_same_content_is_allowed_for_different_users(tmp_path):
    engine = create_engine(
        f"sqlite:///{(tmp_path / 'registry_users.db').as_posix()}",
        connect_args={"check_same_thread": False},
    )

    Base.metadata.create_all(bind=engine)

    TestSession = sessionmaker(
        bind=engine,
        autoflush=False,
        expire_on_commit=False,
    )

    file_hash = calculate_file_hash(b"Shared content")

    db = TestSession()

    try:
        register_document(
            db=db,
            user_id=1001,
            file_hash=file_hash,
            document_id="user1_file.txt",
            original_filename="file.txt",
        )

        register_document(
            db=db,
            user_id=1002,
            file_hash=file_hash,
            document_id="user2_file.txt",
            original_filename="file.txt",
        )

        assert db.query(DocumentFingerprint).count() == 2

    finally:
        db.close()
        engine.dispose()


def test_file_hash_is_stable():
    content = b"Stable content"

    assert calculate_file_hash(content) == calculate_file_hash(content)
    assert calculate_file_hash(content) != calculate_file_hash(b"Different content")