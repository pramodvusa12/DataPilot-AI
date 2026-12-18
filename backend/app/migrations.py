"""Idempotent database migration & schema verification script."""
import logging
from sqlalchemy import inspect, text

from app.database import engine, init_db

logger = logging.getLogger("datapilot.migrations")


def run_migrations() -> bool:
    ok = init_db()
    if not ok:
        return False

    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    required_tables = {
        "workspaces",
        "datasets",
        "dataset_columns",
        "dataset_file_chunks",
        "analysis_sessions",
        "agent_tasks",
        "agent_logs",
        "query_history",
        "reports",
        "dashboard_configurations",
    }
    missing = required_tables - existing_tables
    if missing:
        logger.error("Missing tables after migration: %s", missing)
        return False

    # Additive safe column checks (non-destructive)
    ds_cols = {c["name"] for c in inspector.get_columns("datasets")}
    with engine.connect() as conn:
        if "is_demo" not in ds_cols:
            conn.execute(text("ALTER TABLE datasets ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT FALSE"))
        if "storage_backend" not in ds_cols:
            conn.execute(text("ALTER TABLE datasets ADD COLUMN storage_backend VARCHAR(20) NOT NULL DEFAULT 'local'"))
        if "storage_key" not in ds_cols:
            conn.execute(text("ALTER TABLE datasets ADD COLUMN storage_key VARCHAR(600) NULL"))
        if "mime_type" not in ds_cols:
            conn.execute(text("ALTER TABLE datasets ADD COLUMN mime_type VARCHAR(120) NULL"))
        conn.commit()

    return True


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    success = run_migrations()
    print("Migrations succeeded:" if success else "Migrations failed.")
