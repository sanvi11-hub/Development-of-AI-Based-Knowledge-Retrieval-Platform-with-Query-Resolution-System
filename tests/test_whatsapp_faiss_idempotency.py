
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import importlib

import numpy as np

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent
load_dotenv(PROJECT_ROOT / ".env", override=False)

vector_store_module = importlib.import_module(
    "backend.retrieval.vector_store"
)


def test_duplicate_document_indexing():

    with TemporaryDirectory() as temp_dir:

        isolated_storage = Path(temp_dir)

        with (
            patch.object(
                vector_store_module,
                "STORAGE_DIR",
                isolated_storage,
            ),
            patch.object(
                vector_store_module,
                "INDEX_PATH",
                isolated_storage / "faiss.index",
            ),
            patch.object(
                vector_store_module,
                "METADATA_PATH",
                isolated_storage / "chunk_metadata.json",
            ),
            patch.object(
                vector_store_module,
                "PENDING_METADATA_PATH",
                isolated_storage / "pending_chunk_metadata.json",
            ),
        ):

            test_store = vector_store_module.FaissVectorStore()

            chunks = [
                {
                    "user_id": 98765,
                    "chunk_id": "wa_test_0000",
                    "source": "wa_test_document.txt",
                    "chunk_index": 0,
                    "text": "Test document content for FAISS idempotency.",
                }
            ]

            with patch.object(
                vector_store_module,
                "embed_texts",
                return_value=np.array(
                    [[1.0, 0.0, 0.0]],
                    dtype=np.float32,
                ),
            )as mock_embed:

                first_count = test_store.add_chunks(chunks)

                first_metadata_count = len(test_store.metadata)

                second_count = test_store.add_chunks(chunks)

                second_metadata_count = len(test_store.metadata)

            assert first_count == 1
            assert second_count == 1
            
            assert first_metadata_count == 1
            assert second_metadata_count == 1

            assert test_store.index.ntotal == 1

            assert mock_embed.call_count == 1
            print("Duplicate upload does not trigger another embedding: PASSED")
            print("First indexing: PASSED")
            print("Repeated indexing: PASSED")
            print("No duplicate metadata entries: PASSED")
            print("FAISS index count remains unchanged: PASSED")

    print("\nALL FAISS IDEMPOTENCY TESTS PASSED.")


def test_legacy_index_queues_new_chunks_without_embedding():

    with TemporaryDirectory() as temp_dir:
        isolated_storage = Path(temp_dir)

        with (
            patch.object(vector_store_module, "STORAGE_DIR", isolated_storage),
            patch.object(
                vector_store_module,
                "INDEX_PATH",
                isolated_storage / "faiss.index",
            ),
            patch.object(
                vector_store_module,
                "METADATA_PATH",
                isolated_storage / "chunk_metadata.json",
            ),
            patch.object(
                vector_store_module,
                "PENDING_METADATA_PATH",
                isolated_storage / "pending_chunk_metadata.json",
            ),
        ):
            test_store = vector_store_module.FaissVectorStore()

            existing_chunk = {
                "user_id": 98765,
                "chunk_id": "existing_0000",
                "source": "existing.txt",
                "chunk_index": 0,
                "text": "Previously indexed document.",
            }

            test_store.index = vector_store_module.faiss.IndexFlatIP(384)
            test_store.index.add(
                np.zeros((1, 384), dtype=np.float32)
            )
            test_store.indexed_metadata = [existing_chunk]

            new_chunk = {
                "user_id": 98765,
                "chunk_id": "new_0000",
                "source": "new_document.txt",
                "chunk_index": 0,
                "text": "New document awaiting embedding.",
            }

            with patch.object(
                vector_store_module,
                "embed_texts",
            ) as mock_embed:
                result = test_store.add_chunks([new_chunk])

            assert result == 1
            mock_embed.assert_not_called()

            assert test_store.index.ntotal == 1
            assert len(test_store.indexed_metadata) == 1
            assert len(test_store.pending_metadata) == 1

            assert len(test_store.metadata) == 2

            print("Legacy index preserved: PASSED")
            print("New chunk queued: PASSED")
            print("No embedding request made: PASSED")
            print("Pending chunk available for retrieval: PASSED")

def test_pending_chunks_survive_reload():

    with TemporaryDirectory() as temp_dir:
        isolated_storage = Path(temp_dir)

        with (
            patch.object(vector_store_module, "STORAGE_DIR", isolated_storage),
            patch.object(
                vector_store_module,
                "INDEX_PATH",
                isolated_storage / "faiss.index",
            ),
            patch.object(
                vector_store_module,
                "METADATA_PATH",
                isolated_storage / "chunk_metadata.json",
            ),
            patch.object(
                vector_store_module,
                "PENDING_METADATA_PATH",
                isolated_storage / "pending_chunk_metadata.json",
            ),
        ):
            first_store = vector_store_module.FaissVectorStore()

            chunk = {
                "user_id": 98765,
                "chunk_id": "pending_0000",
                "source": "pending_document.txt",
                "chunk_index": 0,
                "text": "This document must survive a restart.",
            }

            with patch.object(
                vector_store_module,
                "embed_texts",
                side_effect=RuntimeError("Simulated embedding quota exhaustion."),
            ):
                first_store.add_chunks([chunk])

            reloaded_store = vector_store_module.FaissVectorStore()

            assert len(reloaded_store.pending_metadata) == 1
            assert reloaded_store.pending_metadata[0]["text"] == chunk["text"]
            assert len(reloaded_store.metadata) == 1

            print("Pending chunk persistence: PASSED")
            print("Pending chunk reload: PASSED")


def test_pending_chunk_updated_without_duplicate():

    with TemporaryDirectory() as temp_dir:
        isolated_storage = Path(temp_dir)

        with (
            patch.object(vector_store_module, "STORAGE_DIR", isolated_storage),
            patch.object(
                vector_store_module,
                "INDEX_PATH",
                isolated_storage / "faiss.index",
            ),
            patch.object(
                vector_store_module,
                "METADATA_PATH",
                isolated_storage / "chunk_metadata.json",
            ),
            patch.object(
                vector_store_module,
                "PENDING_METADATA_PATH",
                isolated_storage / "pending_chunk_metadata.json",
            ),
        ):
            test_store = vector_store_module.FaissVectorStore()

            original = {
                "user_id": 98765,
                "chunk_id": "pending_0000",
                "source": "document.txt",
                "chunk_index": 0,
                "text": "Original document content.",
            }

            updated = {
                **original,
                "text": "Updated document content.",
            }

            test_store.add_chunks([original])
            test_store.add_chunks([updated])

            assert len(test_store.pending_metadata) == 1
            assert test_store.pending_metadata[0]["text"] == updated["text"]
            assert len(test_store.metadata) == 1

            print("Pending content replacement: PASSED")
            print("No duplicate metadata: PASSED")


def test_indexed_chunk_replacement_preserves_alignment():

    with TemporaryDirectory() as temp_dir:
        isolated_storage = Path(temp_dir)

        with (
            patch.object(vector_store_module, "STORAGE_DIR", isolated_storage),
            patch.object(
                vector_store_module,
                "INDEX_PATH",
                isolated_storage / "faiss.index",
            ),
            patch.object(
                vector_store_module,
                "METADATA_PATH",
                isolated_storage / "chunk_metadata.json",
            ),
            patch.object(
                vector_store_module,
                "PENDING_METADATA_PATH",
                isolated_storage / "pending_chunk_metadata.json",
            ),
        ):
            test_store = vector_store_module.FaissVectorStore()

            original = {
                "user_id": 98765,
                "chunk_id": "indexed_0000",
                "source": "document.txt",
                "chunk_index": 0,
                "text": "Original indexed content.",
            }

            test_store.index = vector_store_module.faiss.IndexFlatIP(3)
            test_store.index.add(
                np.array([[1.0, 0.0, 0.0]], dtype=np.float32)
            )
            test_store.indexed_metadata = [original]

            updated = {
                **original,
                "text": "Updated indexed content.",
            }

            test_store.add_chunks([updated])

            assert test_store.index.ntotal == 1
            assert len(test_store.indexed_metadata) == 1
            assert test_store.indexed_metadata[0]["text"] == original["text"]

            assert len(test_store.pending_metadata) == 1
            assert test_store.pending_metadata[0]["text"] == updated["text"]

            print("Original FAISS vector preserved: PASSED")
            print("Original metadata alignment preserved: PASSED")
            print("Replacement safely queued: PASSED")


def test_migration_resumes_from_saved_checkpoint():
    with TemporaryDirectory() as temp_dir:
        isolated_storage = Path(temp_dir)

        with (
            patch.object(
                vector_store_module,
                "STORAGE_DIR",
                isolated_storage,
            ),
            patch.object(
                vector_store_module,
                "INDEX_PATH",
                isolated_storage / "faiss.index",
            ),
            patch.object(
                vector_store_module,
                "METADATA_PATH",
                isolated_storage / "chunk_metadata.json",
            ),
            patch.object(
                vector_store_module,
                "PENDING_METADATA_PATH",
                isolated_storage / "pending_chunk_metadata.json",
            ),
            patch.object(
                vector_store_module,
                "MIGRATION_CHECKPOINT_PATH",
                isolated_storage / "faiss_migration_checkpoint.npz",
            ),
        ):
            store = vector_store_module.FaissVectorStore()

            chunks = [
                {
                    "user_id": 98765,
                    "chunk_id": f"migration_{i:04d}",
                    "source": "migration_test.txt",
                    "chunk_index": i,
                    "text": f"Migration test document chunk {i}.",
                }
                for i in range(12)
            ]

            store.pending_metadata = chunks
            store._save(pending_metadata=chunks)

            first_batch = np.ones(
                (10, vector_store_module.EMBEDDING_DIMENSION),
                dtype=np.float32,
            )

            final_batch = np.ones(
                (2, vector_store_module.EMBEDDING_DIMENSION),
                dtype=np.float32,
            )

            with patch.object(
                vector_store_module,
                "embed_texts",
                side_effect=[
                    first_batch,
                    RuntimeError("Simulated interruption."),
                ],
            ) as mock_embed:
                try:
                    store.rebuild_index()
                except RuntimeError:
                    pass

                assert mock_embed.call_count == 2

            assert (
                vector_store_module.MIGRATION_CHECKPOINT_PATH.exists()
            )

            with patch.object(
                vector_store_module,
                "embed_texts",
                return_value=final_batch,
            ) as mock_resume:
                migrated_count = store.rebuild_index()

                assert mock_resume.call_count == 1
                assert mock_resume.call_args.args[0] == [
                    item["text"] for item in chunks[10:]
                ]

            assert migrated_count == 12
            assert store.index.ntotal == 12
            assert store.index.d == vector_store_module.EMBEDDING_DIMENSION
            assert len(store.indexed_metadata) == 12
            assert len(store.pending_metadata) == 0
            assert not vector_store_module.MIGRATION_CHECKPOINT_PATH.exists()


if __name__ == "__main__":
    test_duplicate_document_indexing()
    test_legacy_index_queues_new_chunks_without_embedding()
    test_pending_chunks_survive_reload()
    test_pending_chunk_updated_without_duplicate()
    test_indexed_chunk_replacement_preserves_alignment()
    test_migration_resumes_from_saved_checkpoint()