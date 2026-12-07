
from pathlib import Path
from types import SimpleNamespace

import recover_document_reservations as recovery


class FakeQuery:
    def __init__(self, records):
        self.records = records

    def filter(self, *args):
        return self

    def order_by(self, *args):
        return self

    def all(self):
        return self.records


class FakeDB:
    def __init__(self, records):
        self.records = records
        self.commits = 0
        self.rollbacks = 0
        self.closed = False

    def query(self, model):
        return FakeQuery(self.records)

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1

    def close(self):
        self.closed = True


class FakeVectorStore:
    def __init__(self):
        self.indexed_metadata = []
        self.pending_metadata = []

    @staticmethod
    def _chunk_key(item):
        return (
            int(item["user_id"]),
            str(item["source"]),
            str(item["chunk_id"]),
        )

    @property
    def metadata(self):
        return [
            *self.indexed_metadata,
            *self.pending_metadata,
        ]

    def add_chunks(self, chunks):
        self.pending_metadata.extend(chunks)
        return len(chunks)


def make_record():
    return SimpleNamespace(
        id=1,
        user_id=123,
        document_id="test_document.txt",
        original_filename="test_document.txt",
        status="processing",
    )


def prepare_test(monkeypatch, tmp_path, record):
    db = FakeDB([record])
    vector_store = FakeVectorStore()

    user_directory = tmp_path / str(record.user_id)
    user_directory.mkdir(parents=True)

    file_path = user_directory / record.document_id
    file_path.write_text(
        "Test document content",
        encoding="utf-8",
    )

    monkeypatch.setattr(
        recovery,
        "SAMPLE_DOCUMENTS_DIR",
        tmp_path,
    )

    monkeypatch.setattr(
        recovery,
        "SessionLocal",
        lambda: db,
    )

    monkeypatch.setattr(
        recovery,
        "vector_store",
        vector_store,
    )

    return db, vector_store, file_path


def test_dry_run_does_not_modify_document(
    monkeypatch,
    tmp_path,
):
    record = make_record()

    db, vector_store, file_path = prepare_test(
        monkeypatch,
        tmp_path,
        record,
    )

    ingest_called = False

    def fake_ingest(path):
        nonlocal ingest_called
        ingest_called = True
        raise AssertionError("Ingestion must not run in dry-run mode.")

    monkeypatch.setattr(
        recovery,
        "ingest_file",
        fake_ingest,
    )

    recovery.recover_documents(apply=False)

    assert record.status == "processing"
    assert db.commits == 0
    assert not ingest_called
    assert file_path.exists()
    assert vector_store.metadata == []
    assert db.closed


def test_missing_original_file_is_skipped(
    monkeypatch,
    tmp_path,
):
    record = make_record()

    db = FakeDB([record])
    vector_store = FakeVectorStore()

    monkeypatch.setattr(
        recovery,
        "SAMPLE_DOCUMENTS_DIR",
        tmp_path,
    )

    monkeypatch.setattr(
        recovery,
        "SessionLocal",
        lambda: db,
    )

    monkeypatch.setattr(
        recovery,
        "vector_store",
        vector_store,
    )

    recovery.recover_documents(apply=True)

    assert record.status == "processing"
    assert db.commits == 0
    assert vector_store.metadata == []
    assert db.closed


def test_successful_recovery_marks_document_processed(
    monkeypatch,
    tmp_path,
):
    record = make_record()

    db, vector_store, file_path = prepare_test(
        monkeypatch,
        tmp_path,
        record,
    )

    chunks = [
        {
            "chunk_id": "test_document_0000",
            "source": "test_document.txt",
            "chunk_index": 0,
            "text": "Test document content",
        }
    ]

    monkeypatch.setattr(
        recovery,
        "ingest_file",
        lambda path: {
            "status": "processed",
            "chunks": [chunk.copy() for chunk in chunks],
        },
    )

    recovery.recover_documents(apply=True)

    assert record.status == "processed"
    assert db.commits == 1
    assert vector_store.pending_metadata
    assert vector_store.pending_metadata[0]["user_id"] == 123
    assert file_path.exists()
    assert db.closed


def test_failed_verification_keeps_reservation_processing(
    monkeypatch,
    tmp_path,
):
    record = make_record()

    db, vector_store, file_path = prepare_test(
        monkeypatch,
        tmp_path,
        record,
    )

    # Simulate indexing that returns but saves no metadata.
    monkeypatch.setattr(
        vector_store,
        "add_chunks",
        lambda chunks: len(chunks),
    )

    monkeypatch.setattr(
        recovery,
        "ingest_file",
        lambda path: {
            "status": "processed",
            "chunks": [
                {
                    "chunk_id": "missing_chunk",
                    "source": "test_document.txt",
                    "chunk_index": 0,
                    "text": "Expected text",
                }
            ],
        },
    )

    recovery.recover_documents(apply=True)

    assert record.status == "processing"
    assert db.commits == 0
    assert vector_store.metadata == []
    assert file_path.exists()
    assert db.closed
