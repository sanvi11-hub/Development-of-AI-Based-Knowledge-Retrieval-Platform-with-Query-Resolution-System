
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    UploadFile,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import (
    ALLOWED_DOCUMENT_EXTENSIONS,
    MAX_UPLOAD_SIZE_MB,
    SAMPLE_DOCUMENTS_DIR,
)
from backend.database.connection import get_db
from backend.database.models import DocumentFingerprint, User

from backend.ingestion.ingestion_pipeline import ingest_file
from backend.retrieval.vector_store import vector_store
from backend.security.auth import get_current_user
from backend.ingestion.document_registry import (
    calculate_file_hash,
    find_existing_document,
    mark_document_processed,
    release_document_reservation,
    reserve_document,
)

logger = logging.getLogger(__name__)
router = APIRouter(tags=["documents"])


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    original_filename = Path(file.filename or "").name
    suffix = Path(original_filename).suffix.lower()

    if not original_filename or suffix not in ALLOWED_DOCUMENT_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=(
                "Unsupported file type. Allowed: "
                f"{', '.join(sorted(ALLOWED_DOCUMENT_EXTENSIONS))}"
            ),
        )

    content = await file.read()
    max_bytes = MAX_UPLOAD_SIZE_MB * 1024 * 1024

    if len(content) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds {MAX_UPLOAD_SIZE_MB} MB limit.",
        )

    if not content:
        raise HTTPException(
            status_code=400,
            detail="Uploaded file is empty.",
        )

    file_hash = calculate_file_hash(content)

    user_directory = SAMPLE_DOCUMENTS_DIR / str(current_user.id)
    user_directory.mkdir(parents=True, exist_ok=True)

    stored_filename = f"{uuid.uuid4().hex}_{original_filename}"
    destination = user_directory / stored_filename

    destination.write_bytes(content)

    reservation = None
    reservation_created = False

    try:
        # Reserve the document before ingestion or FAISS indexing.
        reservation, reservation_created = reserve_document(
            db=db,
            user_id=current_user.id,
            file_hash=file_hash,
            document_id=stored_filename,
            original_filename=original_filename,
        )

        if not reservation_created:
            destination.unlink(missing_ok=True)

            if reservation.status == "processing":
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "An identical document is currently being "
                        "processed. Please try again shortly."
                    ),
                )

            return {
                "message": (
                    f"{original_filename} has already been uploaded. "
                    "Using the existing document."
                ),
                "uploaded_by": current_user.email,
                "document_id": reservation.document_id,
                "original_filename": reservation.original_filename,
                "stored_filename": reservation.document_id,
                "indexed_chunks": 0,
                "duplicate": True,
            }

        # Only the request that owns the reservation reaches this point.
        result = ingest_file(destination)

        if result.get("status") != "processed":
            raise ValueError(
                "No text could be extracted from the uploaded file."
            )

        chunks = [
            {
                **chunk,
                "user_id": current_user.id,
            }
            for chunk in result.get("chunks", [])
        ]

        if not chunks:
            raise ValueError("No document chunks were generated.")

        indexed_count = vector_store.add_chunks(chunks)

        if indexed_count <= 0:
            raise RuntimeError("No document chunks were indexed.")

        # Mark the reservation complete after successful indexing.
        mark_document_processed(db, reservation)

        return {
            "message": "File uploaded and processed",
            "uploaded_by": current_user.email,
            "document_id": stored_filename,
            "original_filename": original_filename,
            "stored_filename": stored_filename,
            **result,
            "indexed_chunks": indexed_count,
            "duplicate": False,
        }

    except HTTPException:
        raise

    except Exception as exc:
        if reservation_created and reservation is not None:
            try:
                release_document_reservation(db, reservation)
            except Exception:
                logger.exception(
                    "Could not release document reservation."
                )

        destination.unlink(missing_ok=True)

        raise HTTPException(
            status_code=500,
            detail=f"Document processing failed: {str(exc)}",
        )


def _resolve_owned_document(user_id: int, document_id: str) -> Path:
    """Resolve and verify an uploaded document inside the current user's directory."""

    user_directory = (SAMPLE_DOCUMENTS_DIR / str(user_id)).resolve()
    if not document_id or Path(document_id).name != document_id:
        raise HTTPException(status_code=404, detail="Document not found.")

    candidate = (user_directory / document_id).resolve()
    try:
        candidate.relative_to(user_directory)
    except ValueError:
        raise HTTPException(status_code=404, detail="Document not found.")

    if (
        not candidate.is_file()
        or candidate.suffix.lower() not in ALLOWED_DOCUMENT_EXTENSIONS
    ):
        raise HTTPException(status_code=404, detail="Document not found.")

    return candidate


def _build_document_record(
    *,
    file_path: Path,
    user_id: int,
    fingerprints_by_doc_id: dict[str, DocumentFingerprint],
    chunk_counts: dict[str, int],
) -> dict:
    stored_filename = file_path.name
    _, separator, original_filename = stored_filename.partition("_")
    if not separator or not original_filename:
        original_filename = stored_filename

    stat = file_path.stat()
    fingerprint = fingerprints_by_doc_id.get(stored_filename)
    created_at = (
        fingerprint.created_at.isoformat()
        if fingerprint and fingerprint.created_at
        else datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat()
    )

    return {
        "document_id": stored_filename,
        "original_filename": original_filename,
        "file_type": file_path.suffix.lower(),
        "size_bytes": stat.st_size,
        "status": fingerprint.status if fingerprint else "indexed",
        "indexed_chunks": chunk_counts.get(stored_filename, 0),
        "created_at": created_at,
    }


@router.get("/documents")
def list_uploaded_documents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List documents uploaded by the authenticated user."""

    user_directory = SAMPLE_DOCUMENTS_DIR / str(current_user.id)

    if not user_directory.exists():
        return {"documents": []}

    fingerprints = db.scalars(
        select(DocumentFingerprint).where(
            DocumentFingerprint.user_id == current_user.id
        )
    ).all()
    fingerprints_by_doc_id = {fp.document_id: fp for fp in fingerprints}

    chunk_counts: dict[str, int] = {}
    for item in vector_store.metadata:
        if item.get("user_id") == current_user.id:
            source = str(item.get("source", ""))
            chunk_counts[source] = chunk_counts.get(source, 0) + 1

    documents = []

    for file_path in user_directory.iterdir():
        if not file_path.is_file():
            continue

        if file_path.suffix.lower() not in ALLOWED_DOCUMENT_EXTENSIONS:
            continue

        documents.append(
            _build_document_record(
                file_path=file_path,
                user_id=current_user.id,
                fingerprints_by_doc_id=fingerprints_by_doc_id,
                chunk_counts=chunk_counts,
            )
        )

    documents.sort(
        key=lambda item: item["original_filename"].lower()
    )

    return {"documents": documents}


@router.get("/documents/{document_id}")
def get_document_details(
    document_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve metadata details for a single document owned by the current user."""

    file_path = _resolve_owned_document(current_user.id, document_id)

    fingerprint = db.scalar(
        select(DocumentFingerprint).where(
            DocumentFingerprint.user_id == current_user.id,
            DocumentFingerprint.document_id == document_id,
        )
    )
    chunk_count = sum(
        1
        for item in vector_store.metadata
        if item.get("user_id") == current_user.id
        and item.get("source") == document_id
    )

    return _build_document_record(
        file_path=file_path,
        user_id=current_user.id,
        fingerprints_by_doc_id={document_id: fingerprint} if fingerprint else {},
        chunk_counts={document_id: chunk_count},
    )


@router.delete("/documents/{document_id}")
def delete_uploaded_document(
    document_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a user's uploaded document, vector chunks, and duplicate fingerprint."""

    file_path = _resolve_owned_document(current_user.id, document_id)

    removed_chunks = vector_store.remove_document(
        user_id=current_user.id,
        source=document_id,
    )

    fingerprints = db.scalars(
        select(DocumentFingerprint).where(
            DocumentFingerprint.user_id == current_user.id,
            DocumentFingerprint.document_id == document_id,
        )
    ).all()
    for fp in fingerprints:
        db.delete(fp)
    db.commit()

    file_path.unlink(missing_ok=True)

    return {
        "deleted": True,
        "document_id": document_id,
        "removed_chunks": removed_chunks,
    }
