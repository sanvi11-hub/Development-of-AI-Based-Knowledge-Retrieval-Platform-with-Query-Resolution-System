
import os

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from backend.config import STORAGE_DIR

DEFAULT_DB = STORAGE_DIR / "app.db"

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{DEFAULT_DB.as_posix()}",
)

# Use the installed psycopg2 driver for PostgreSQL.
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace(
        "postgres://",
        "postgresql+psycopg2://",
        1,
    )
elif DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace(
        "postgresql://",
        "postgresql+psycopg2://",
        1,
    )

if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(
        DATABASE_URL,
        connect_args={"check_same_thread": False},
    )
else:
    engine = create_engine(
        DATABASE_URL,
        pool_pre_ping=True,
    )

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    DEFAULT_DB.parent.mkdir(parents=True, exist_ok=True)

    from sqlalchemy import inspect

    from backend.database import models

    # Create missing tables, including email_otps.
    Base.metadata.create_all(bind=engine)

    inspector = inspect(engine)
    table_names = inspector.get_table_names()

    # --------------------------------------------------
    # Migration 1: Existing users table
    # --------------------------------------------------
    if "users" in table_names:
        user_columns = {
            column["name"]
            for column in inspector.get_columns("users")
        }

        # Detect whether this is the first verification migration.
        email_verified_was_missing = (
            "email_verified" not in user_columns
        )

        user_migrations = {
            "phone_number": "VARCHAR(20)",
            "email_verified": "BOOLEAN NOT NULL DEFAULT FALSE",
            "phone_verified": "BOOLEAN NOT NULL DEFAULT FALSE",
            "preferred_verification": (
                "VARCHAR(10) NOT NULL DEFAULT 'email'"
            ),
            "token_version": "INTEGER NOT NULL DEFAULT 0",
        }

        missing_user_columns = {
            name: definition
            for name, definition in user_migrations.items()
            if name not in user_columns
        }

        if missing_user_columns:
            with engine.begin() as connection:
                for column_name, definition in missing_user_columns.items():
                    connection.exec_driver_sql(
                        f"ALTER TABLE users ADD COLUMN "
                        f"{column_name} {definition}"
                    )

        # Preserve access for accounts that existed before
        # email verification was introduced.
        # This executes only once.
        if email_verified_was_missing:
            with engine.begin() as connection:
                connection.exec_driver_sql(
                    "UPDATE users SET email_verified = TRUE"
                )

        # Ensure mobile numbers cannot be duplicated.
        with engine.begin() as connection:
            connection.exec_driver_sql(
                """
                CREATE UNIQUE INDEX IF NOT EXISTS
                ix_users_phone_number
                ON users (phone_number)
                """
            )
    
    # --------------------------------------------------
    # Migration 2: Email and SMS OTP support
    # --------------------------------------------------
    inspector = inspect(engine)
    table_names = inspector.get_table_names()

    if "email_otps" in table_names:
        otp_columns = {
            column["name"]
            for column in inspector.get_columns("email_otps")
        }

        verified_at_type = (
            "TIMESTAMP WITH TIME ZONE"
            if engine.dialect.name == "postgresql"
            else "DATETIME"
        )

        otp_migrations = {
            "channel": "VARCHAR(10) NOT NULL DEFAULT 'email'",
            "destination": "VARCHAR(255) NOT NULL DEFAULT ''",
            "purpose": "VARCHAR(32) NOT NULL DEFAULT 'password_reset'",
            "verified_at": verified_at_type,
        }

        with engine.begin() as connection:
            for column_name, definition in otp_migrations.items():
                if column_name not in otp_columns:
                    connection.exec_driver_sql(
                        f"ALTER TABLE email_otps ADD COLUMN "
                        f"{column_name} {definition}"
                    )

            connection.exec_driver_sql(
                """
                CREATE INDEX IF NOT EXISTS
                ix_email_otps_purpose
                ON email_otps (purpose)
                """
            )

    # --------------------------------------------------
    # Migration 3: WhatsApp retry scheduling
    # --------------------------------------------------
    inspector = inspect(engine)
    table_names = inspector.get_table_names()

    if "whatsapp_processed_messages" in table_names:
        columns = {
            column["name"]
            for column in inspector.get_columns(
                "whatsapp_processed_messages"
            )
        }

        if "next_retry_at" not in columns:
            with engine.begin() as connection:
                if engine.dialect.name == "sqlite":
                    connection.exec_driver_sql(
                        """
                        ALTER TABLE whatsapp_processed_messages
                        ADD COLUMN next_retry_at DATETIME
                        """
                    )

                elif engine.dialect.name == "postgresql":
                    connection.exec_driver_sql(
                        """
                        ALTER TABLE whatsapp_processed_messages
                        ADD COLUMN next_retry_at TIMESTAMP WITH TIME ZONE
                        """
                    )

                else:
                    raise RuntimeError(
                        "Unsupported database dialect for "
                        "WhatsApp retry migration."
                    )


    # --------------------------------------------------
    # Migration 4: Document fingerprint recovery status
    # --------------------------------------------------
    inspector = inspect(engine)
    table_names = inspector.get_table_names()

    if "document_fingerprints" in table_names:
        columns = {
            column["name"]
            for column in inspector.get_columns(
                "document_fingerprints"
            )
        }

        if "status" not in columns:
            with engine.begin() as connection:
                connection.exec_driver_sql(
                    """
                    ALTER TABLE document_fingerprints
                    ADD COLUMN status
                    VARCHAR(20) NOT NULL DEFAULT 'processed'
                    """
                )


        # Ensure the retry scheduling index exists.
        with engine.begin() as connection:
            connection.exec_driver_sql(
                """
                CREATE INDEX IF NOT EXISTS
                ix_whatsapp_processed_messages_next_retry_at
                ON whatsapp_processed_messages (next_retry_at)
                """
            )

    # --------------------------------------------------
    # Migration 5: Profile avatar & notification preferences
    # --------------------------------------------------
    inspector = inspect(engine)
    table_names = inspector.get_table_names()

    if "users" in table_names:
        user_columns = {
            column["name"]
            for column in inspector.get_columns("users")
        }

        profile_migrations = {
            "avatar_filename": "VARCHAR(255)",
            "notify_product_updates": "BOOLEAN NOT NULL DEFAULT FALSE",
            "notify_document_processing": "BOOLEAN NOT NULL DEFAULT TRUE",
            "notify_query_alerts": "BOOLEAN NOT NULL DEFAULT TRUE",
            "notify_security_alerts": "BOOLEAN NOT NULL DEFAULT TRUE",
        }

        missing_profile_columns = {
            name: definition
            for name, definition in profile_migrations.items()
            if name not in user_columns
        }

        if missing_profile_columns:
            with engine.begin() as connection:
                for column_name, definition in missing_profile_columns.items():
                    connection.exec_driver_sql(
                        f"ALTER TABLE users ADD COLUMN "
                        f"{column_name} {definition}"
                    )
