from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.mysql import LONGBLOB
from sqlalchemy.orm import relationship

from app.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class Workspace(Base):
    __tablename__ = "workspaces"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(120), nullable=False, unique=True)
    description = Column(String(500), nullable=True, default="")
    is_default = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    datasets = relationship("Dataset", back_populates="workspace", cascade="all, delete-orphan")
    sessions = relationship("AnalysisSession", back_populates="workspace", cascade="all, delete-orphan")
    reports = relationship("Report", back_populates="workspace", cascade="all, delete-orphan")
    config = relationship(
        "DashboardConfiguration",
        back_populates="workspace",
        uselist=False,
        cascade="all, delete-orphan",
    )


class Dataset(Base):
    __tablename__ = "datasets"
    __table_args__ = (
        Index("ix_datasets_workspace_created", "workspace_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    original_filename = Column(String(255), nullable=False)
    file_path = Column(String(600), nullable=False)
    storage_backend = Column(String(20), nullable=False, default="tidb")
    storage_key = Column(String(600), nullable=True)
    mime_type = Column(String(120), nullable=True)
    file_format = Column(String(20), nullable=False)
    file_size_bytes = Column(Integer, nullable=False, default=0)
    row_count = Column(Integer, nullable=False, default=0)
    column_count = Column(Integer, nullable=False, default=0)
    quality_score = Column(Float, nullable=False, default=100.0)
    missing_count = Column(Integer, nullable=False, default=0)
    duplicate_count = Column(Integer, nullable=False, default=0)
    invalid_count = Column(Integer, nullable=False, default=0)
    status = Column(String(40), nullable=False, default="ready")
    is_cleaned_version = Column(Boolean, nullable=False, default=False)
    parent_dataset_id = Column(Integer, ForeignKey("datasets.id", ondelete="SET NULL"), nullable=True)
    version_number = Column(Integer, nullable=False, default=1)
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)

    workspace = relationship("Workspace", back_populates="datasets")
    columns = relationship("DatasetColumn", back_populates="dataset", cascade="all, delete-orphan")
    file_chunks = relationship("DatasetFileChunk", back_populates="dataset", cascade="all, delete-orphan")


class DatasetFileChunk(Base):
    __tablename__ = "dataset_file_chunks"
    __table_args__ = (
        UniqueConstraint("dataset_id", "chunk_index", name="uq_dataset_chunk_idx"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    dataset_id = Column(Integer, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    chunk_index = Column(Integer, nullable=False)
    chunk_size = Column(Integer, nullable=False)
    chunk_data = Column(LargeBinary().with_variant(LONGBLOB, "mysql"), nullable=False)

    dataset = relationship("Dataset", back_populates="file_chunks")


class DatasetColumn(Base):
    __tablename__ = "dataset_columns"
    __table_args__ = (
        UniqueConstraint("dataset_id", "column_name", name="uq_dataset_column_name"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    dataset_id = Column(Integer, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    column_name = Column(String(255), nullable=False)
    data_type = Column(String(60), nullable=False)
    nullable = Column(Boolean, nullable=False, default=True)
    null_count = Column(Integer, nullable=False, default=0)
    unique_count = Column(Integer, nullable=False, default=0)
    sample_values_json = Column(JSON, nullable=True)
    min_val = Column(String(120), nullable=True)
    max_val = Column(String(120), nullable=True)

    dataset = relationship("Dataset", back_populates="columns")


class AnalysisSession(Base):
    __tablename__ = "analysis_sessions"
    __table_args__ = (
        Index("ix_sessions_workspace_updated", "workspace_id", "updated_at"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    dataset_id = Column(Integer, ForeignKey("datasets.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(255), nullable=False)
    messages_json = Column(JSON, nullable=False, default=list)
    summary = Column(Text, nullable=True)
    status = Column(String(40), nullable=False, default="completed")
    created_at = Column(DateTime, nullable=False, default=utcnow)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    workspace = relationship("Workspace", back_populates="sessions")


class AgentTask(Base):
    __tablename__ = "agent_tasks"
    __table_args__ = (
        Index("ix_agent_tasks_run_id", "run_id"),
        Index("ix_agent_tasks_workspace_created", "workspace_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id = Column(Integer, ForeignKey("analysis_sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    run_id = Column(String(40), nullable=False)
    agent_name = Column(String(80), nullable=False, index=True)
    task_description = Column(String(500), nullable=False)
    status = Column(String(30), nullable=False, default="idle")
    progress = Column(Integer, nullable=False, default=0)
    duration_ms = Column(Integer, nullable=False, default=0)
    input_summary = Column(Text, nullable=True)
    output_summary = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)
    depends_on_task_id = Column(Integer, ForeignKey("agent_tasks.id", ondelete="SET NULL"), nullable=True)
    retry_count = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    completed_at = Column(DateTime, nullable=True)


class AgentLog(Base):
    __tablename__ = "agent_logs"
    __table_args__ = (
        Index("ix_agent_logs_workspace_created", "workspace_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    task_id = Column(Integer, ForeignKey("agent_tasks.id", ondelete="SET NULL"), nullable=True, index=True)
    run_id = Column(String(40), nullable=False, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    agent_name = Column(String(80), nullable=False)
    level = Column(String(20), nullable=False, default="INFO")
    message = Column(Text, nullable=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)


class QueryHistory(Base):
    __tablename__ = "query_history"
    __table_args__ = (
        Index("ix_query_history_workspace_created", "workspace_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    dataset_id = Column(Integer, ForeignKey("datasets.id", ondelete="SET NULL"), nullable=True, index=True)
    natural_language_prompt = Column(Text, nullable=True)
    generated_sql = Column(Text, nullable=True)
    executed_sql = Column(Text, nullable=False)
    execution_status = Column(String(30), nullable=False, default="succeeded")
    row_count = Column(Integer, nullable=False, default=0)
    duration_ms = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)
    result_preview_json = Column(JSON, nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)


class Report(Base):
    __tablename__ = "reports"
    __table_args__ = (
        Index("ix_reports_workspace_created", "workspace_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    dataset_id = Column(Integer, ForeignKey("datasets.id", ondelete="SET NULL"), nullable=True)
    session_id = Column(Integer, ForeignKey("analysis_sessions.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(255), nullable=False)
    status = Column(String(40), nullable=False, default="Ready")
    executive_summary = Column(Text, nullable=False)
    dataset_overview_json = Column(JSON, nullable=True)
    kpis_json = Column(JSON, nullable=True)
    findings_json = Column(JSON, nullable=True)
    charts_json = Column(JSON, nullable=True)
    recommendations_json = Column(JSON, nullable=True)
    conclusion = Column(Text, nullable=True)
    pdf_path = Column(String(600), nullable=True)
    csv_path = Column(String(600), nullable=True)
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)

    workspace = relationship("Workspace", back_populates="reports")


class DashboardConfiguration(Base):
    __tablename__ = "dashboard_configurations"

    id = Column(Integer, primary_key=True, autoincrement=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, unique=True)
    preferences_json = Column(JSON, nullable=False, default=dict)
    notifications_json = Column(JSON, nullable=False, default=dict)
    theme_json = Column(JSON, nullable=False, default=dict)
    api_config_json = Column(JSON, nullable=False, default=dict)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    workspace = relationship("Workspace", back_populates="config")
