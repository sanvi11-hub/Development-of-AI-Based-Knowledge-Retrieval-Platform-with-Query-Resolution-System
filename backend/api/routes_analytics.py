from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.config import ALLOWED_DOCUMENT_EXTENSIONS, SAMPLE_DOCUMENTS_DIR
from backend.database.connection import get_db
from backend.database.models import Conversation, ConversationMessage, User
from backend.security.auth import get_current_user

router = APIRouter(tags=["analytics"])


@router.get("/analytics/summary")
def analytics_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    total_queries = int(
        db.scalar(
            select(func.count(ConversationMessage.id)).where(
                ConversationMessage.user_id == current_user.id,
                ConversationMessage.role == "user",
            )
        )
        or 0
    )

    conv_ids = set(
        db.scalars(
            select(Conversation.id).where(
                Conversation.user_id == current_user.id
            )
        ).all()
    )
    msg_conv_ids = set(
        db.scalars(
            select(ConversationMessage.conversation_id)
            .where(ConversationMessage.user_id == current_user.id)
            .distinct()
        ).all()
    )
    total_conversations = len(conv_ids | msg_conv_ids)

    user_directory = SAMPLE_DOCUMENTS_DIR / str(current_user.id)
    total_documents = 0
    csv_datasets = 0
    if user_directory.exists():
        for file_path in user_directory.iterdir():
            if not file_path.is_file():
                continue
            suffix = file_path.suffix.lower()
            if suffix in ALLOWED_DOCUMENT_EXTENSIONS:
                total_documents += 1
                if suffix == ".csv":
                    csv_datasets += 1

    return {
        "total_queries": total_queries,
        "total_conversations": total_conversations,
        "total_documents": total_documents,
        "csv_datasets": csv_datasets,
        "feedback_count": 0,
        "status": "active",
        "user_id": current_user.id,
    }
