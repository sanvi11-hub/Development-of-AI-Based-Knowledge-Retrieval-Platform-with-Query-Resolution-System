
import argparse
from pathlib import Path

from dotenv import load_dotenv

# Load environment variables before importing backend modules.
PROJECT_ROOT = Path(__file__).resolve().parent
load_dotenv(PROJECT_ROOT / ".env", override=False)

from backend.config import SAMPLE_DOCUMENTS_DIR
from backend.database.connection import SessionLocal
from backend.database.models import DocumentFingerprint
from backend.ingestion.ingestion_pipeline import ingest_file
from backend.retrieval.vector_store import vector_store


def recover_documents(apply: bool = False) -> None:
    db = SessionLocal()

    try:
        records = (
            db.query(DocumentFingerprint)
            .filter(DocumentFingerprint.status == "processing")
            .order_by(DocumentFingerprint.id)
            .all()
        )

        if not records:
            print("No documents with processing status were found.")
            return

        print(f"Found {len(records)} processing reservation(s).")
        print(f"Mode: {'APPLY' if apply else 'DRY RUN'}")

        for record in records:
            file_path = (
                SAMPLE_DOCUMENTS_DIR
                / str(record.user_id)
                / record.document_id
            )

            print(f"\nDocument: {record.original_filename}")
            print(f"User ID: {record.user_id}")

            if not file_path.is_file():
                print(f"SKIPPED: Original file not found: {file_path}")
                continue

            if not apply:
                print("DRY RUN: Original file exists. No changes made.")
                continue

            try:
                result = ingest_file(file_path)

                if result.get("status") != "processed":
                    print("FAILED: Document extraction did not complete.")
                    continue

                chunks = result.get("chunks", [])

                if not chunks:
                    print("FAILED: No chunks were generated.")
                    continue

                for chunk in chunks:
                    chunk["user_id"] = record.user_id

                vector_store.add_chunks(chunks)

                expected = {
                    (
                        int(chunk["user_id"]),
                        str(chunk["source"]),
                        str(chunk["chunk_id"]),
                    ): chunk["text"]
                    for chunk in chunks
                }

                available = {
                    vector_store._chunk_key(item): item["text"]
                    for item in vector_store.metadata
                }

                missing = [
                    key
                    for key, text in expected.items()
                    if available.get(key) != text
                ]

                if missing:
                    print(
                        "FAILED: Verification did not find "
                        f"{len(missing)} expected chunk(s)."
                    )
                    continue

                indexed_keys = {
                    vector_store._chunk_key(item)
                    for item in vector_store.indexed_metadata
                }

                indexed_count = sum(
                    key in indexed_keys for key in expected
                )
                pending_count = len(expected) - indexed_count

                record.status = "processed"
                db.commit()

                print("RECOVERED: Document verified successfully.")
                print(f"Chunks indexed: {indexed_count}")
                print(f"Chunks pending migration: {pending_count}")

            except Exception as exc:
                db.rollback()
                print(f"FAILED: {type(exc).__name__}: {exc}")
                print("Reservation remains available for review.")

    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Recover stale document-processing reservations."
    )

    parser.add_argument(
        "--apply",
        action="store_true",
        help="Actually recover documents. Default is dry-run.",
    )

    args = parser.parse_args()
    recover_documents(apply=args.apply)
