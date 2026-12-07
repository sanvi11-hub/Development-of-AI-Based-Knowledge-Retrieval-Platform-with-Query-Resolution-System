
import logging
import os
import re

from backend.retrieval.vector_store import vector_store


logger = logging.getLogger(__name__)


class RetrievalAgent:
    STOPWORDS = {
        "a", "an", "the", "is", "are", "was", "were",
        "what", "which", "who", "when", "where", "why",
        "how", "do", "does", "did", "can", "could",
        "would", "should", "will", "to", "of", "in",
        "on", "at", "for", "from", "by", "with",
        "and", "or", "me", "my", "i", "you", "your",
        "this", "that", "these", "those", "about",
        "please", "tell", "show", "explain", "give",
    }

    def __init__(self):
        try:
            self.min_score = float(
                os.getenv("RETRIEVAL_MIN_SCORE", "0.30")
            )
        except ValueError:
            self.min_score = 0.30

    @staticmethod
    def _tokenize(text: str) -> set[str]:
        tokens = re.findall(
            r"\b[a-zA-Z0-9]+\b",
            text.lower(),
        )

        normalized = set()

        for token in tokens:
            if len(token) <= 1:
                continue

            # Basic plural normalization.
            if token.endswith("ies") and len(token) > 4:
                token = token[:-3] + "y"
            elif token.endswith("s") and not token.endswith("ss"):
                token = token[:-1]

            normalized.add(token)

        return normalized

    def _lexical_search(
        self,
        question: str,
        user_id: int,
        document_id: str | None = None,
        top_k: int = 3,
    ) -> list[dict]:
        """Search existing document metadata without embeddings."""

        query_tokens = (
            self._tokenize(question) - self.STOPWORDS
        )

        if not query_tokens:
            return []

        ranked_results = []

        for item in vector_store.metadata:
            # Preserve strict user isolation.
            if item.get("user_id") != int(user_id):
                continue

            # Preserve selected-document filtering.
            if (
                document_id is not None
                and item.get("source") != document_id
            ):
                continue

            document_text = item.get("text", "")

            document_tokens = self._tokenize(
                document_text
            )

            if not document_tokens:
                continue

            matched_tokens = (
                query_tokens & document_tokens
            )

            if not matched_tokens:
                continue

            coverage = (
                len(matched_tokens) / len(query_tokens)
            )

            normalized_question = " ".join(
                question.lower().split()
            )

            normalized_document = " ".join(
                document_text.lower().split()
            )

            phrase_bonus = (
                0.10
                if normalized_question in normalized_document
                else 0.0
            )

            score = min(
                1.0,
                coverage * 0.90 + phrase_bonus,
            )

            if score < self.min_score:
                continue

            ranked_results.append({
                "source": item["source"],
                "chunk_id": item["chunk_id"],
                "text": document_text,
                "score": float(score),
            })

        ranked_results.sort(
            key=lambda item: item["score"],
            reverse=True,
        )

        return ranked_results[:top_k]

    def retrieve(
        self,
        question: str,
        user_id: int,
        document_id: str | None = None,
    ) -> list[dict]:
        """Retrieve documents using semantic or lexical search."""

        if not question or not question.strip():
            return []

        if user_id is None:
            raise ValueError(
                "A valid user_id is required for retrieval."
            )

        search_options = {
            "top_k": 3,
            "user_id": user_id,
        }

        if document_id is not None:
            search_options["source"] = document_id

        try:
            results = vector_store.search(
                question,
                **search_options,
            )

            relevant_results = []

            for result in results:
                score = float(result.get("score", 0.0))

                if score < self.min_score:
                    continue

                relevant_results.append({
                    "source": result["source"],
                    "chunk_id": result["chunk_id"],
                    "text": result["text"],
                    "score": score,
                })

            return relevant_results

        except Exception:
            logger.exception(
                "Semantic retrieval failed. "
                "Activating lexical retrieval fallback."
            )

            return self._lexical_search(
                question=question,
                user_id=user_id,
                document_id=document_id,
                top_k=3,
            )
