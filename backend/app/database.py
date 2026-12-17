import logging
from contextlib import contextmanager
from typing import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

logger = logging.getLogger("datapilot.database")

settings = get_settings()


class Base(DeclarativeBase):
    pass


def _create_mysql_database_if_missing(db_url: str) -> None:
    """Create the target MySQL database if it does not already exist."""
    url = make_url(db_url)
    if not url.drivername.startswith("mysql"):
        return
    db_name = url.database
    if not db_name:
        return
    server_url = url.set(database=None)
    temp_engine = create_engine(server_url, pool_pre_ping=True)
    try:
        with temp_engine.connect() as conn:
            conn.execute(
                text(
                    f"CREATE DATABASE IF NOT EXISTS `{db_name}` "
                    "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
                )
            )
            conn.commit()
    finally:
        temp_engine.dispose()


def build_engine(db_url: str | None = None):
    target_url = db_url or settings.DATABASE_URL
    if target_url.startswith("sqlite"):
        return create_engine(
            target_url,
            connect_args={"check_same_thread": False},
            pool_pre_ping=True,
        )
    return create_engine(
        target_url,
        pool_pre_ping=True,
        pool_recycle=3600,
        pool_size=10,
        max_overflow=20,
    )


engine = build_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def init_db() -> bool:
    """Initialize database schema idempotently without destroying existing records."""
    try:
        _create_mysql_database_if_missing(settings.DATABASE_URL)
        # Import models so Base.metadata knows all tables
        import app.models.models  # noqa: F401

        Base.metadata.create_all(bind=engine)
        return True
    except Exception as exc:
        logger.error("Database initialization failed: %s", exc)
        return False


def check_db_health() -> bool:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def db_session() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
