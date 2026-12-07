
import hashlib
import json
import os
import threading
from pathlib import Path

import faiss
import numpy as np

from backend.embeddings.embedding_service import (
    BATCH_SIZE,
    EMBEDDING_DIMENSION,
    embed_query,
    embed_texts,
)

from backend.config import STORAGE_DIR


INDEX_PATH = STORAGE_DIR / "faiss.index"
METADATA_PATH = STORAGE_DIR / "chunk_metadata.json"
PENDING_METADATA_PATH = STORAGE_DIR / "pending_chunk_metadata.json"
MIGRATION_CHECKPOINT_PATH = STORAGE_DIR / "faiss_migration_checkpoint.npz"


class FaissVectorStore:
    """Persist document chunks and search by user ownership."""

    def __init__(self):
        STORAGE_DIR.mkdir(parents=True, exist_ok=True)

        self.indexed_metadata = []
        self.pending_metadata = []

        self.index = None
        self._save_lock = threading.RLock()

        self._load()

    @property
    def metadata(self):
        """Return indexed and pending chunks without duplicate versions."""

        pending_keys = {
            self._chunk_key(item)
            for item in self.pending_metadata
        }

        indexed = [
            item
            for item in self.indexed_metadata
            if self._chunk_key(item) not in pending_keys
        ]

        return [
            *indexed,
            *self.pending_metadata,
        ]

    @staticmethod
    def _chunk_key(item):
        return (
            int(item["user_id"]),
            str(item["source"]),
            str(item["chunk_id"]),
        )

    def _load(self):
        """Load the saved index and matching metadata."""

        if METADATA_PATH.exists():
            self.indexed_metadata = json.loads(
                METADATA_PATH.read_text(encoding="utf-8")
            )

        if PENDING_METADATA_PATH.exists():
            self.pending_metadata = json.loads(
                PENDING_METADATA_PATH.read_text(encoding="utf-8")
            )

        if INDEX_PATH.exists():
            self.index = faiss.read_index(str(INDEX_PATH))

            if self.index.ntotal != len(self.indexed_metadata):
                raise ValueError(
                    "FAISS index and indexed metadata counts do not match."
                )

        if self.index is None and self.indexed_metadata:
            raise ValueError(
                "Indexed metadata exists without a FAISS index."
            )

    @staticmethod
    def _write_json_atomic(path, data):
        """Write JSON using a temporary file and atomic replacement."""

        temporary_path = path.with_suffix(
            path.suffix + ".tmp"
        )

        temporary_path.write_text(
            json.dumps(
                data,
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )

        os.replace(temporary_path, path)

    def _save(
        self,
        index=None,
        indexed_metadata=None,
        pending_metadata=None,
    ):
        """
        Persist index and metadata with rollback on replacement errors.

        Each staged file is prepared before the active files are replaced.
        Existing file contents are retained in memory for rollback.
        """

        with self._save_lock:
            index = self.index if index is None else index

            indexed_metadata = (
                self.indexed_metadata
                if indexed_metadata is None
                else indexed_metadata
            )

            pending_metadata = (
                self.pending_metadata
                if pending_metadata is None
                else pending_metadata
            )

            targets = {}

            if index is not None:
                temporary_index_path = INDEX_PATH.with_suffix(
                    ".index.tmp"
                )

                faiss.write_index(
                    index,
                    str(temporary_index_path),
                )

                targets[INDEX_PATH] = temporary_index_path

            temporary_metadata_path = METADATA_PATH.with_suffix(
                ".json.tmp"
            )

            temporary_metadata_path.write_text(
                json.dumps(
                    indexed_metadata,
                    ensure_ascii=False,
                    indent=2,
                ),
                encoding="utf-8",
            )

            targets[METADATA_PATH] = temporary_metadata_path

            temporary_pending_path = PENDING_METADATA_PATH.with_suffix(
                ".json.tmp"
            )

            temporary_pending_path.write_text(
                json.dumps(
                    pending_metadata,
                    ensure_ascii=False,
                    indent=2,
                ),
                encoding="utf-8",
            )

            targets[PENDING_METADATA_PATH] = temporary_pending_path

            # Keep the previous contents so failed replacements can roll back.
            previous_contents = {
                path: path.read_bytes() if path.exists() else None
                for path in targets
            }

            try:
                for destination, temporary in targets.items():
                    os.replace(temporary, destination)

            except Exception:
                # Restore every destination to its previous state.
                for destination, previous in previous_contents.items():
                    try:
                        if previous is None:
                            destination.unlink(missing_ok=True)
                        else:
                            rollback_path = destination.with_suffix(
                                destination.suffix + ".rollback.tmp"
                            )

                            rollback_path.write_bytes(previous)

                            os.replace(
                                rollback_path,
                                destination,
                            )

                    except Exception as rollback_error:
                        print(
                            "CRITICAL: FAISS storage rollback failed "
                            f"for {destination}: {rollback_error}"
                        )

                raise

            finally:
                for temporary in targets.values():
                    temporary.unlink(missing_ok=True)
    

    @staticmethod
    def _validate_vectors(vectors, expected_rows):
        """Validate embedding shape and return contiguous float32 vectors."""

        vectors = np.asarray(
            vectors,
            dtype=np.float32,
        )

        if (
            vectors.ndim != 2
            or vectors.shape[0] != expected_rows
            or vectors.shape[1] == 0
        ):
            raise ValueError(
                "Invalid embeddings returned by the embedding service."
            )

        return np.ascontiguousarray(
            vectors,
            dtype=np.float32,
        )

    
    def add_chunks(self, chunks: list[dict]) -> int:
        """Add chunks safely while preserving FAISS alignment."""

        valid_chunks = []

        for chunk in chunks:
            if (
                not isinstance(chunk, dict)
                or chunk.get("user_id") is None
                or not isinstance(chunk.get("text"), str)
                or not chunk["text"].strip()
            ):
                continue

            valid_chunks.append({
                "user_id": int(chunk["user_id"]),
                "chunk_id": str(chunk["chunk_id"]),
                "source": str(chunk["source"]),
                "chunk_index": int(chunk["chunk_index"]),
                "text": chunk["text"],
            })

        if not valid_chunks:
            return 0

        indexed = {
            self._chunk_key(item): item
            for item in self.indexed_metadata
        }

        pending = {
            self._chunk_key(item): item
            for item in self.pending_metadata
        }

        new_chunks = []

        for chunk in valid_chunks:
            key = self._chunk_key(chunk)
            existing = pending.get(key) or indexed.get(key)

            if (
                existing is not None
                and existing["text"] == chunk["text"]
            ):
                continue

            pending[key] = chunk

            if key not in indexed:
                new_chunks.append(chunk)

        if (
            self.index is not None
            and self.index.d != EMBEDDING_DIMENSION
        ):
            self._save(
                pending_metadata=list(pending.values())
            )

            self.pending_metadata = list(pending.values())
            return len(valid_chunks)

        has_replacements = any(
            self._chunk_key(item) in indexed
            for item in pending.values()
        )

        if has_replacements:
            self._save(
                pending_metadata=list(pending.values())
            )

            self.pending_metadata = list(pending.values())
            return len(valid_chunks)

        if not new_chunks:
            self._save(
                pending_metadata=list(pending.values())
            )

            self.pending_metadata = list(pending.values())
            return len(valid_chunks)

        try:
            vectors = embed_texts(
                [item["text"] for item in new_chunks]
            )

            vectors = self._validate_vectors(
                vectors,
                len(new_chunks),
            )

            if (
                self.index is not None
                and self.index.d != vectors.shape[1]
            ):
                self._save(
                    pending_metadata=list(pending.values())
                )

                self.pending_metadata = list(pending.values())
                return len(valid_chunks)

            if self.index is None:
                new_index = faiss.IndexFlatIP(
                    vectors.shape[1]
                )
            else:
                new_index = faiss.clone_index(self.index)

            new_index.add(vectors)

            candidate_indexed = [
                *self.indexed_metadata,
                *new_chunks,
            ]

            for chunk in new_chunks:
                pending.pop(self._chunk_key(chunk), None)

            candidate_pending = list(pending.values())

            self._save(
                index=new_index,
                indexed_metadata=candidate_indexed,
                pending_metadata=candidate_pending,
            )

            self.index = new_index
            self.indexed_metadata = candidate_indexed
            self.pending_metadata = candidate_pending

        except Exception:
            self._save(
                pending_metadata=list(pending.values())
            )

            self.pending_metadata = list(pending.values())

        return len(valid_chunks)

    @staticmethod
    def _migration_fingerprint(chunks):
        """Fingerprint the dataset and embedding model."""

        digest = hashlib.sha256()

        provider_identity = (
            "cloudflare:"
            "@cf/baai/bge-base-en-v1.5:"
            "768"
        ).encode("utf-8")

        digest.update(
            len(provider_identity).to_bytes(8, "big")
        )

        digest.update(provider_identity)

        for item in chunks:
            payload = json.dumps(
                {
                    "user_id": item["user_id"],
                    "source": item["source"],
                    "chunk_id": item["chunk_id"],
                    "text": item["text"],
                },
                ensure_ascii=False,
                sort_keys=True,
            ).encode("utf-8")

            digest.update(
                len(payload).to_bytes(8, "big")
            )

            digest.update(payload)

        return digest.hexdigest()

    @staticmethod
    def _save_migration_checkpoint(vectors, fingerprint):
        """Save migration progress atomically."""

        temporary_path = MIGRATION_CHECKPOINT_PATH.with_suffix(
            ".npz.tmp"
        )

        with temporary_path.open("wb") as file:
            np.savez_compressed(
                file,
                vectors=vectors,
                fingerprint=np.array(fingerprint),
                dimension=np.array(EMBEDDING_DIMENSION),
                completed_chunks=np.array(len(vectors)),
            )

        os.replace(
            temporary_path,
            MIGRATION_CHECKPOINT_PATH,
        )

    @staticmethod
    def _load_migration_checkpoint(fingerprint):
        """Load and validate previously completed migration batches."""

        if not MIGRATION_CHECKPOINT_PATH.exists():
            return np.empty(
                (0, EMBEDDING_DIMENSION),
                dtype=np.float32,
            )

        with np.load(
            MIGRATION_CHECKPOINT_PATH,
            allow_pickle=False,
        ) as checkpoint:
            saved_fingerprint = str(
                checkpoint["fingerprint"].item()
            )

            saved_dimension = int(
                checkpoint["dimension"].item()
            )

            completed_chunks = int(
                checkpoint["completed_chunks"].item()
            )

            vectors = checkpoint["vectors"].copy()

        if saved_fingerprint != fingerprint:
            raise ValueError(
                "Migration checkpoint belongs to a different "
                "document collection or embedding model. "
                "Do not resume this migration."
            )

        if saved_dimension != EMBEDDING_DIMENSION:
            raise ValueError(
                "Migration checkpoint uses an incompatible "
                "embedding dimension."
            )

        if (
            vectors.ndim != 2
            or vectors.shape != (
                completed_chunks,
                EMBEDDING_DIMENSION,
            )
        ):
            raise ValueError(
                "Migration checkpoint is incomplete or corrupted."
            )

        return np.ascontiguousarray(
            vectors,
            dtype=np.float32,
        )

    def rebuild_index(self):
        """Migrate all chunks using resumable Cloudflare batches."""

        all_chunks = self.metadata

        if not all_chunks:
            return 0

        fingerprint = self._migration_fingerprint(all_chunks)

        completed_vectors = self._load_migration_checkpoint(
            fingerprint
        )

        completed_count = len(completed_vectors)

        if completed_count > len(all_chunks):
            raise ValueError(
                "Migration checkpoint contains more vectors "
                "than the current document collection."
            )

        if (
            completed_count < len(all_chunks)
            and completed_count % BATCH_SIZE != 0
        ):
            raise ValueError(
                "Migration checkpoint does not end at a "
                "valid batch boundary."
            )

        for start in range(
            completed_count,
            len(all_chunks),
            BATCH_SIZE,
        ):
            batch = all_chunks[start:start + BATCH_SIZE]

            batch_vectors = embed_texts(
                [item["text"] for item in batch]
            )

            batch_vectors = self._validate_vectors(
                batch_vectors,
                len(batch),
            )

            if batch_vectors.shape[1] != EMBEDDING_DIMENSION:
                raise ValueError(
                    "Embedding service returned an unexpected "
                    "dimension during migration."
                )

            completed_vectors = np.concatenate(
                [
                    completed_vectors,
                    batch_vectors,
                ],
                axis=0,
            )

            self._save_migration_checkpoint(
                completed_vectors,
                fingerprint,
            )

            print(
                f"Cloudflare migration progress: "
                f"{len(completed_vectors)}/{len(all_chunks)} chunks"
            )

        vectors = self._validate_vectors(
            completed_vectors,
            len(all_chunks),
        )

        new_index = faiss.IndexFlatIP(
            EMBEDDING_DIMENSION
        )

        new_index.add(vectors)

        if new_index.ntotal != len(all_chunks):
            raise RuntimeError(
                "Migration verification failed: FAISS vector "
                "count does not match metadata count."
            )

        # Persist the complete replacement before changing memory state.
        self._save(
            index=new_index,
            indexed_metadata=all_chunks,
            pending_metadata=[],
        )

        self.index = new_index
        self.indexed_metadata = all_chunks
        self.pending_metadata = []

        MIGRATION_CHECKPOINT_PATH.unlink(missing_ok=True)

        return len(all_chunks)

    def search(
        self,
        query: str,
        top_k: int = 5,
        user_id: int | None = None,
        source: str | None = None,
    ) -> list[dict]:
        """Search chunks belonging to a user and optionally one document."""

        if top_k < 1:
            raise ValueError("top_k must be at least 1.")

        if user_id is None:
            raise ValueError(
                "user_id is required for document retrieval."
            )

        if not query or not query.strip():
            return []

        if self.index is None or self.index.ntotal == 0:
            return []

        query_vector = embed_query(query)

        if (
            query_vector.ndim != 2
            or query_vector.shape[0] != 1
        ):
            raise ValueError(
                "Query embedding must contain exactly one vector."
            )

        if self.index.d != query_vector.shape[1]:
            raise RuntimeError(
                "FAISS index dimension does not match the current "
                "embedding model. A manual index rebuild is required."
            )

        scores, positions = self.index.search(
            np.ascontiguousarray(
                query_vector,
                dtype=np.float32,
            ),
            self.index.ntotal,
        )

        results = []

        for score, position in zip(
            scores[0],
            positions[0],
        ):
            if position < 0:
                continue

            metadata = self.indexed_metadata[int(position)]

            if metadata.get("user_id") != int(user_id):
                continue

            if (
                source is not None
                and metadata.get("source") != source
            ):
                continue

            results.append({
                **metadata,
                "score": float(score),
            })

            if len(results) >= top_k:
                break

        return results

    def remove_document(self, user_id: int, source: str) -> int:
        """Remove all indexed and pending chunks belonging to one user document."""

        target_user_id = int(user_id)
        removed_count = 0

        with self._save_lock:
            remaining_pending = [
                item
                for item in self.pending_metadata
                if not (
                    int(item.get("user_id", -1)) == target_user_id
                    and item.get("source") == source
                )
            ]
            removed_pending = len(self.pending_metadata) - len(remaining_pending)

            keep_indices = []
            remaining_indexed = []

            for position, item in enumerate(self.indexed_metadata):
                if (
                    int(item.get("user_id", -1)) == target_user_id
                    and item.get("source") == source
                ):
                    removed_count += 1
                else:
                    keep_indices.append(position)
                    remaining_indexed.append(item)

            removed_total = removed_count + removed_pending
            if removed_total == 0:
                return 0

            new_index = self.index
            if removed_count > 0 and self.index is not None:
                if remaining_indexed:
                    dimension = self.index.d
                    reconstructed = np.vstack([
                        self.index.reconstruct(position)
                        for position in keep_indices
                    ])
                    reconstructed = np.ascontiguousarray(
                        reconstructed,
                        dtype=np.float32,
                    )
                    new_index = faiss.IndexFlatIP(dimension)
                    new_index.add(reconstructed)
                else:
                    new_index = None

            self._save(
                index=new_index,
                indexed_metadata=remaining_indexed,
                pending_metadata=remaining_pending,
            )

            self.index = new_index
            self.indexed_metadata = remaining_indexed
            self.pending_metadata = remaining_pending

            if new_index is None and INDEX_PATH.exists():
                INDEX_PATH.unlink(missing_ok=True)

            return removed_total


# Shared vector store instance used by the application.
vector_store = FaissVectorStore()
