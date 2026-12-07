
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.database.models import Conversation, ConversationMessage


class MemoryAgent:
    """Store and retrieve conversation context for an authenticated user."""

    def ensure_conversation(
        self,
        conversation_id: str,
        user_id: int,
        db: Session,
        *,
        title_hint: str | None = None,
        document_id: str | None = None,
    ) -> Conversation:
        existing = db.get(Conversation, conversation_id)
        now = datetime.now(timezone.utc)

        if existing is not None:
            if existing.user_id != user_id:
                raise PermissionError(
                    "Conversation does not belong to the authenticated user."
                )
            existing.updated_at = now
            if document_id is not None:
                existing.document_id = document_id
            db.commit()
            db.refresh(existing)
            return existing

        cleaned_title = (title_hint or "").strip()
        if cleaned_title:
            title = (
                f"{cleaned_title[:77]}..."
                if len(cleaned_title) > 80
                else cleaned_title
            )
        else:
            title = "New Workspace"

        conversation = Conversation(
            id=conversation_id,
            user_id=user_id,
            title=title,
            document_id=document_id,
            created_at=now,
            updated_at=now,
        )
        db.add(conversation)
        db.commit()
        db.refresh(conversation)
        return conversation

    def get_context(
        self,
        conversation_id: str | None,
        user_id: int,
        db: Session,
        limit: int = 10,
    ) -> list[dict]:
        if not conversation_id:
            return []

        statement = (
            select(ConversationMessage)
            .where(
                ConversationMessage.conversation_id == conversation_id,
                ConversationMessage.user_id == user_id,
            )
            .order_by(ConversationMessage.id.desc())
            .limit(limit)
        )

        messages = list(db.scalars(statement).all())
        messages.reverse()

        return [
            {"role": message.role, "content": message.content}
            for message in messages
        ]

    def save_message(
        self,
        conversation_id: str,
        user_id: int,
        role: str,
        content: str,
        db: Session,
        *,
        document_id: str | None = None,
    ) -> None:
        if role not in {"user", "assistant"}:
            raise ValueError("Role must be 'user' or 'assistant'.")

        self.ensure_conversation(
            conversation_id=conversation_id,
            user_id=user_id,
            db=db,
            title_hint=content if role == "user" else None,
            document_id=document_id,
        )

        message = ConversationMessage(
            conversation_id=conversation_id,
            user_id=user_id,
            role=role,
            content=content,
        )

        db.add(message)
        db.commit()
