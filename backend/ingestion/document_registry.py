
import hashlib

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.database.models import DocumentFingerprint


def calculate_file_hash(content: bytes) -> str:
    """Calculate SHA-256 hash of the original file bytes."""
    return hashlib.sha256(content).hexdigest()


def find_existing_document(
    db: Session,
    user_id: int,
    file_hash: str,
) -> DocumentFingerprint | None:
    """Find an existing document for this user and content hash."""
    return db.scalar(
        select(DocumentFingerprint).where(
            DocumentFingerprint.user_id == user_id,
            DocumentFingerprint.file_hash == file_hash,
        )
    )


def reserve_document(
    db: Session,
    user_id: int,
    file_hash: str,
    document_id: str,
    original_filename: str,
) -> tuple[DocumentFingerprint, bool]:
    """
    Reserve a document before indexing.

    Returns:
        (record, True): this request created the reservation.
        (record, False): a reservation or document already exists.
    """
    record = DocumentFingerprint(
        user_id=user_id,
        file_hash=file_hash,
        document_id=document_id,
        original_filename=original_filename,
        status="processing",
    )

    try:
        db.add(record)
        db.commit()
        db.refresh(record)
        return record, True

    except IntegrityError:
        db.rollback()

        existing = find_existing_document(
            db,
            user_id,
            file_hash,
        )

        if existing is not None:
            return existing, False

        raise


def mark_document_processed(
    db: Session,
    record: DocumentFingerprint,
) -> None:
    """Mark a successfully indexed document as processed."""
    record.status = "processed"
    db.commit()
    db.refresh(record)


def release_document_reservation(
    db: Session,
    record: DocumentFingerprint,
) -> None:
    """Release a reservation when document processing fails."""
    try:
        db.delete(record)
        db.commit()
    except Exception:
        db.rollback()
        raise

def register_document(
    db: Session,
    user_id: int,
    file_hash: str,
    document_id: str,
    original_filename: str,
) -> DocumentFingerprint:
    """Compatibility helper for routes not yet migrated to reservations."""
    record, created = reserve_document(
        db=db,
        user_id=user_id,
        file_hash=file_hash,
        document_id=document_id,
        original_filename=original_filename,
    )

    if created:
        mark_document_processed(db, record)

    return record