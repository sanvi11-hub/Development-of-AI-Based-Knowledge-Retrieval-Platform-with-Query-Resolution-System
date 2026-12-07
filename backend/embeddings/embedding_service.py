import os
import time
import json
import random
import threading
import urllib.request
import urllib.error

import numpy as np
from dotenv import load_dotenv

load_dotenv()

MODEL_NAME = "@cf/baai/bge-base-en-v1.5"
EMBEDDING_DIMENSION = 768
BATCH_SIZE = 10

MAX_RETRIES = 5
INITIAL_RETRY_DELAY = 2
MAX_RETRY_DELAY = 60
REQUEST_TIMEOUT = 60

_client_lock = threading.Lock()


def get_embedding_config():
    """Return Cloudflare Workers AI configuration."""
    account_id = os.getenv("CLOUDFLARE_ACCOUNT_ID")
    api_token = os.getenv("CLOUDFLARE_API_TOKEN")

    if not account_id or not api_token:
        raise RuntimeError(
            "CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN "
            "is missing from environment."
        )

    return account_id, api_token


def _normalize(vectors) -> np.ndarray:
    """Convert vectors to normalized float32 arrays."""
    vectors = np.asarray(vectors, dtype=np.float32)

    if vectors.size == 0:
        return np.empty(
            (0, EMBEDDING_DIMENSION),
            dtype=np.float32,
        )

    norms = np.linalg.norm(vectors, axis=1, keepdims=True)

    return vectors / np.maximum(norms, 1e-12)


def _embed_batch(batch: list[str]) -> list[list[float]]:
    """Request embeddings from Cloudflare Workers AI."""
    account_id, api_token = get_embedding_config()

    endpoint = (
        "https://api.cloudflare.com/client/v4/accounts/"
        f"{account_id}/ai/run/{MODEL_NAME}"
    )

    payload = json.dumps({
        "text": batch,
    }).encode("utf-8")

    request = urllib.request.Request(
        endpoint,
        data=payload,
        headers={
            "Authorization": f"Bearer {api_token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )

    for attempt in range(MAX_RETRIES + 1):
        try:
            with urllib.request.urlopen(
                request,
                timeout=REQUEST_TIMEOUT,
            ) as response:
                result = json.loads(
                    response.read().decode("utf-8")
                )

            if not result.get("success"):
                raise RuntimeError(
                    f"Cloudflare embedding API failed: "
                    f"{result.get('errors', result)}"
                )

            vectors = result.get("result", {}).get("data")

            if not isinstance(vectors, list):
                raise RuntimeError(
                    "Cloudflare returned an invalid embedding response."
                )

            if len(vectors) != len(batch):
                raise RuntimeError(
                    "Cloudflare returned an unexpected number "
                    "of embeddings."
                )

            if any(
                not isinstance(vector, list)
                or len(vector) != EMBEDDING_DIMENSION
                for vector in vectors
            ):
                raise RuntimeError(
                    "Cloudflare returned embeddings with an "
                    "unexpected dimension."
                )

            return vectors

        except urllib.error.HTTPError as error:
            error_body = error.read().decode(
                "utf-8",
                errors="replace",
            )

            retryable = (
                error.code == 429
                or error.code >= 500
            )

            if not retryable:
                raise RuntimeError(
                    f"Cloudflare embedding API returned "
                    f"HTTP {error.code}: {error_body}"
                ) from error

            if attempt >= MAX_RETRIES:
                raise RuntimeError(
                    "Cloudflare embedding API remained unavailable "
                    f"after {MAX_RETRIES} retries: {error_body}"
                ) from error

        except (
            urllib.error.URLError,
            TimeoutError,
            ConnectionError,
        ) as error:
            if attempt >= MAX_RETRIES:
                raise RuntimeError(
                    "Cloudflare embedding API connection failed "
                    f"after {MAX_RETRIES} retries: {error}"
                ) from error

        delay = min(
            INITIAL_RETRY_DELAY * (2 ** attempt),
            MAX_RETRY_DELAY,
        )

        delay += random.uniform(0, 1)

        print(
            "Cloudflare embedding request failed. "
            f"Retrying in {delay:.1f} seconds "
            f"({attempt + 1}/{MAX_RETRIES})."
        )

        time.sleep(delay)


def embed_texts(texts: list[str]) -> np.ndarray:
    """Generate normalized document embeddings in batches."""
    if not texts:
        return np.empty(
            (0, EMBEDDING_DIMENSION),
            dtype=np.float32,
        )

    all_vectors = []

    for start in range(0, len(texts), BATCH_SIZE):
        batch = texts[start:start + BATCH_SIZE]
        all_vectors.extend(_embed_batch(batch))

    return _normalize(all_vectors)


def embed_query(query: str) -> np.ndarray:
    """Generate one normalized query embedding."""
    if not query or not query.strip():
        raise ValueError("Query must not be empty.")

    vectors = _embed_batch([query.strip()])

    return _normalize(vectors)


class EmbeddingService:
    """Class-based interface used by the existing application."""

    def embed_texts(self, texts: list[str]) -> np.ndarray:
        return embed_texts(texts)

    def embed_query(self, query: str) -> np.ndarray:
        return embed_query(query)