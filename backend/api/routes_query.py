
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.schemas.queries import QueryRequest
from backend.orchestration.orchestrator import answer_query
from backend.database.connection import get_db
from backend.database.models import Conversation, ConversationMessage, User
from backend.security.auth import get_current_user

router = APIRouter(tags=["queries"])


@router.post("/query")
def query(
    request: QueryRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if request.conversation_id:
        existing_conv = db.get(Conversation, request.conversation_id)
        if existing_conv is not None and existing_conv.user_id != current_user.id:
            raise HTTPException(
                status_code=404,
                detail="Conversation not found.",
            )
        foreign_msg = db.scalar(
            select(ConversationMessage.id).where(
                ConversationMessage.conversation_id == request.conversation_id,
                ConversationMessage.user_id != current_user.id,
            ).limit(1)
        )
        if foreign_msg is not None:
            raise HTTPException(
                status_code=404,
                detail="Conversation not found.",
            )

    return answer_query(
        question=request.question,
        conversation_id=request.conversation_id,
        user_id=current_user.id,
        db=db,
        document_id=request.document_id,
    )
