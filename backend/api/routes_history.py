from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from backend.database.connection import get_db
from backend.database.models import Conversation, ConversationMessage, User
from backend.orchestration.orchestrator import find_user_document
from backend.security.auth import get_current_user

router = APIRouter(tags=["history"])


class CreateConversationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(default="New Workspace", min_length=1, max_length=120)
    document_id: str | None = Field(default=None, max_length=255)


class UpdateConversationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=120)
    document_id: str | None = Field(default=None, max_length=255)
    clear_document: bool = False


def _serialize_conversation(
    conversation: Conversation,
    *,
    message_count: int = 0,
    last_message_preview: str | None = None,
) -> dict:
    return {
        "conversation_id": conversation.id,
        "title": conversation.title,
        "document_id": conversation.document_id,
        "message_count": message_count,
        "last_message_preview": last_message_preview,
        "created_at": (
            conversation.created_at.isoformat()
            if conversation.created_at
            else None
        ),
        "updated_at": (
            conversation.updated_at.isoformat()
            if conversation.updated_at
            else None
        ),
    }


def _get_owned_conversation_or_404(
    db: Session,
    conversation_id: str,
    user_id: int,
) -> Conversation:
    conversation = db.get(Conversation, conversation_id)
    if conversation is None or conversation.user_id != user_id:
        raise HTTPException(
            status_code=404,
            detail="Conversation not found.",
        )
    return conversation


@router.get("/conversations")
def list_conversations(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List conversations belonging to the authenticated user."""

    # Backfill any legacy message groups lacking a Conversation parent row.
    legacy_ids = db.scalars(
        select(ConversationMessage.conversation_id)
        .where(ConversationMessage.user_id == current_user.id)
        .distinct()
    ).all()

    if legacy_ids:
        existing_ids = set(
            db.scalars(
                select(Conversation.id).where(
                    Conversation.user_id == current_user.id,
                    Conversation.id.in_(legacy_ids),
                )
            ).all()
        )
        missing_ids = [cid for cid in legacy_ids if cid not in existing_ids]
        if missing_ids:
            now = datetime.now(timezone.utc)
            for cid in missing_ids:
                first_user_msg = db.scalar(
                    select(ConversationMessage)
                    .where(
                        ConversationMessage.conversation_id == cid,
                        ConversationMessage.user_id == current_user.id,
                        ConversationMessage.role == "user",
                    )
                    .order_by(ConversationMessage.id.asc())
                    .limit(1)
                )
                raw_title = (
                    first_user_msg.content.strip()
                    if first_user_msg
                    else "Saved Conversation"
                )
                title = (
                    f"{raw_title[:77]}..." if len(raw_title) > 80 else raw_title
                )
                db.add(
                    Conversation(
                        id=cid,
                        user_id=current_user.id,
                        title=title or "Saved Conversation",
                        created_at=first_user_msg.created_at if first_user_msg else now,
                        updated_at=first_user_msg.created_at if first_user_msg else now,
                    )
                )
            db.commit()

    conversations = list(
        db.scalars(
            select(Conversation)
            .where(Conversation.user_id == current_user.id)
            .order_by(Conversation.updated_at.desc())
        ).all()
    )

    count_rows = db.execute(
        select(
            ConversationMessage.conversation_id,
            func.count(ConversationMessage.id),
        )
        .where(ConversationMessage.user_id == current_user.id)
        .group_by(ConversationMessage.conversation_id)
    ).all()
    counts_by_id = {cid: int(count) for cid, count in count_rows}

    items = []
    for conv in conversations:
        latest_msg = db.scalar(
            select(ConversationMessage.content)
            .where(
                ConversationMessage.conversation_id == conv.id,
                ConversationMessage.user_id == current_user.id,
            )
            .order_by(ConversationMessage.id.desc())
            .limit(1)
        )
        preview = (
            f"{latest_msg[:110]}..."
            if latest_msg and len(latest_msg) > 110
            else latest_msg
        )
        items.append(
            _serialize_conversation(
                conv,
                message_count=counts_by_id.get(conv.id, 0),
                last_message_preview=preview,
            )
        )

    return {"conversations": items}


@router.post("/conversations", status_code=status.HTTP_201_CREATED)
def create_conversation(
    request: CreateConversationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a named workspace conversation for the authenticated user."""

    cleaned_title = request.title.strip()
    if not cleaned_title:
        raise HTTPException(
            status_code=422,
            detail="Conversation title cannot be blank.",
        )

    if request.document_id is not None:
        if find_user_document(current_user.id, request.document_id) is None:
            raise HTTPException(
                status_code=404,
                detail="Selected document was not found in your account.",
            )

    now = datetime.now(timezone.utc)
    conversation = Conversation(
        id=str(uuid.uuid4()),
        user_id=current_user.id,
        title=cleaned_title,
        document_id=request.document_id,
        created_at=now,
        updated_at=now,
    )
    db.add(conversation)
    db.commit()
    db.refresh(conversation)

    return _serialize_conversation(conversation, message_count=0)


@router.patch("/conversations/{conversation_id}")
def update_conversation(
    conversation_id: str,
    request: UpdateConversationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Rename a conversation or update its associated document scope."""

    conversation = _get_owned_conversation_or_404(
        db,
        conversation_id,
        current_user.id,
    )

    if request.title is not None:
        cleaned_title = request.title.strip()
        if not cleaned_title:
            raise HTTPException(
                status_code=422,
                detail="Conversation title cannot be blank.",
            )
        conversation.title = cleaned_title

    if request.clear_document:
        conversation.document_id = None
    elif request.document_id is not None:
        if find_user_document(current_user.id, request.document_id) is None:
            raise HTTPException(
                status_code=404,
                detail="Selected document was not found in your account.",
            )
        conversation.document_id = request.document_id

    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(conversation)

    msg_count = db.scalar(
        select(func.count(ConversationMessage.id)).where(
            ConversationMessage.conversation_id == conversation.id,
            ConversationMessage.user_id == current_user.id,
        )
    )

    return _serialize_conversation(
        conversation,
        message_count=int(msg_count or 0),
    )


@router.post("/conversations/{conversation_id}/clear")
def clear_conversation_messages(
    conversation_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete messages inside an owned conversation while preserving the workspace."""

    conversation = _get_owned_conversation_or_404(
        db,
        conversation_id,
        current_user.id,
    )

    db.execute(
        delete(ConversationMessage).where(
            ConversationMessage.conversation_id == conversation.id,
            ConversationMessage.user_id == current_user.id,
        )
    )
    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()

    return {
        "cleared": True,
        "conversation_id": conversation.id,
    }


@router.delete("/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete an owned conversation and its stored messages."""

    conversation = _get_owned_conversation_or_404(
        db,
        conversation_id,
        current_user.id,
    )

    db.execute(
        delete(ConversationMessage).where(
            ConversationMessage.conversation_id == conversation.id,
            ConversationMessage.user_id == current_user.id,
        )
    )
    db.delete(conversation)
    db.commit()

    return {
        "deleted": True,
        "conversation_id": conversation_id,
    }


@router.get("/history/{conversation_id}")
def get_history(
    conversation_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve stored messages for a conversation owned by the current user."""

    existing_conv = db.get(Conversation, conversation_id)
    if existing_conv is not None and existing_conv.user_id != current_user.id:
        raise HTTPException(
            status_code=404,
            detail="Conversation not found.",
        )

    foreign_msg = db.scalar(
        select(ConversationMessage.id).where(
            ConversationMessage.conversation_id == conversation_id,
            ConversationMessage.user_id != current_user.id,
        ).limit(1)
    )
    if foreign_msg is not None:
        raise HTTPException(
            status_code=404,
            detail="Conversation not found.",
        )

    rows = list(
        db.scalars(
            select(ConversationMessage)
            .where(
                ConversationMessage.conversation_id == conversation_id,
                ConversationMessage.user_id == current_user.id,
            )
            .order_by(ConversationMessage.id.asc())
        ).all()
    )

    return {
        "conversation_id": conversation_id,
        "title": existing_conv.title if existing_conv else None,
        "document_id": existing_conv.document_id if existing_conv else None,
        "messages": [
            {
                "id": str(row.id),
                "role": row.role,
                "content": row.content,
                "created_at": row.created_at.isoformat() if row.created_at else None,
            }
            for row in rows
        ],
        "user_id": current_user.id,
    }
