import logging
import os
from contextlib import contextmanager
from typing import Any, Dict, Generator, Tuple

import certifi
from fastapi import HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

logger = logging.getLogger("datapilot.database")

settings = get_settings()


class Base(DeclarativeBase):
    pass


def get_database_url() -> str | None:
    """Return a configured database URL, or None for database-free mode."""
    url = getattr(settings, "DATABASE_URL", None)
    if not url or not str(url).strip():
        return None
    return str(url).strip()


def _prepare_mysql_url_and_connect_args(db_url: str) -> Tuple[URL, Dict[str, Any]]:
    """
    Normalize MySQL / TiDB Cloud connection URLs and SSL settings for PyMySQL.
    TiDB Cloud requires TLS; PyMySQL expects SSL options inside connect_args['ssl']
    rather than raw URL query flags like ssl_ca / ssl_mode / ssl_verify_cert.
    """
    url = make_url(db_url)
    query = dict(url.query)

    ssl_ca = query.pop("ssl_ca", None) or os.getenv("DB_SSL_CA", "").strip() or None
    ssl_mode = (query.pop("ssl_mode", None) or "").upper()
    ssl_verify_cert = query.pop("ssl_verify_cert", None)
    ssl_flag = query.pop("ssl", None)

    clean_url = url.set(query=query)
    connect_args: Dict[str, Any] = {"connect_timeout": 15}

    is_tidb = bool(url.host and "tidbcloud.com" in url.host.lower())
    wants_ssl = (
        is_tidb
        or bool(ssl_ca)
        or ssl_mode in {"REQUIRED", "VERIFY_CA", "VERIFY_IDENTITY"}
        or str(ssl_verify_cert).lower() in {"1", "true", "yes"}
        or str(ssl_flag).lower() in {"1", "true", "yes"}
    )

    if wants_ssl:
        ca_path = ssl_ca if (ssl_ca and os.path.exists(ssl_ca)) else certifi.where()
        connect_args["ssl"] = {"ca": ca_path}

    return clean_url, connect_args


def _create_mysql_database_if_missing(db_url: str) -> None:
    """Create the target MySQL database if it does not exist (best-effort for managed DBs)."""
    clean_url, connect_args = _prepare_mysql_url_and_connect_args(db_url)

    if not clean_url.drivername.startswith("mysql"):
        return

    db_name = clean_url.database
    if not db_name:
        return

    server_url = clean_url.set(database=None)
    temp_engine = create_engine(
        server_url,
        connect_args=connect_args,
        pool_pre_ping=True,
    )

    try:
        with temp_engine.connect() as conn:
            conn.execute(
                text(
                    f"CREATE DATABASE IF NOT EXISTS `{db_name}` "
                    "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
                )
            )
            conn.commit()
    except Exception as exc:
        # Managed TiDB Cloud databases may already exist and restrict CREATE DATABASE
        logger.warning("Skipping CREATE DATABASE IF NOT EXISTS (%s): %s", db_name, exc)
    finally:
        temp_engine.dispose()


def build_engine(db_url: str | None = None):
    """Create a SQLAlchemy engine only when a database URL is configured."""
    target_url = db_url or get_database_url()

    if not target_url:
        logger.warning("No database URL configured. Database is disabled.")
        return None

    if target_url.startswith("sqlite"):
        return create_engine(
            target_url,
            connect_args={"check_same_thread": False},
            pool_pre_ping=True,
        )

    clean_url, connect_args = _prepare_mysql_url_and_connect_args(target_url)
    return create_engine(
        clean_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        pool_recycle=280,
        pool_size=10,
        max_overflow=20,
    )


# Do not connect to a database during module import.
engine = build_engine()

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)


def init_db() -> bool:
    """Initialize database schema when a database is configured."""
    db_url = get_database_url()
    if engine is None or not db_url:
        logger.info("Database initialization skipped: database-free mode.")
        return False

    try:
        if db_url.startswith("mysql"):
            _create_mysql_database_if_missing(db_url)

        import app.models.models  # noqa: F401

        Base.metadata.create_all(bind=engine)
        logger.info("Database tables initialized successfully.")
        return True
    except Exception:
        logger.exception("Database initialization failed.")
        return False


def check_db_health() -> bool:
    """Check database connectivity."""
    if engine is None:
        return False

    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:
        logger.exception("Database health check failed.")
        return False


def get_db() -> Generator[Session, None, None]:
    """FastAPI database dependency."""
    if engine is None:
        raise HTTPException(
            status_code=503,
            detail="Database is not configured. Set DATABASE_URL to enable persistence.",
        )

    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def db_session() -> Generator[Session, None, None]:
    """Database session context manager."""
    if engine is None:
        raise RuntimeError(
            "Database is disabled. Configure DATABASE_URL to use database features."
        )

    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
