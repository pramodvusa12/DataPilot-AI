from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class WorkspaceCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(default="", max_length=500)


class WorkspaceOut(BaseModel):
    id: int
    name: str
    description: Optional[str] = ""
    is_default: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DatasetColumnOut(BaseModel):
    id: int
    column_name: str
    data_type: str
    nullable: bool
    null_count: int
    unique_count: int
    sample_values_json: Optional[List[Any]] = None
    min_val: Optional[str] = None
    max_val: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class DatasetOut(BaseModel):
    id: int
    workspace_id: int
    name: str
    original_filename: str
    file_format: str
    storage_backend: str = "tidb"
    storage_key: Optional[str] = None
    mime_type: Optional[str] = None
    file_size_bytes: int
    row_count: int
    column_count: int
    quality_score: float
    missing_count: int
    duplicate_count: int
    invalid_count: int
    status: str
    is_cleaned_version: bool
    parent_dataset_id: Optional[int] = None
    version_number: int
    is_demo: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DatasetDetailOut(DatasetOut):
    columns: List[DatasetColumnOut] = []


class CleaningRequest(BaseModel):
    dataset_id: int
    operation: str = Field(
        ...,
        pattern="^(remove_duplicates|fill_missing|drop_missing|standardize_columns|fix_data_types|auto_clean)$",
    )
    fill_strategy: str = Field(default="auto", pattern="^(auto|mean|median|mode|zero)$")


class SqlGenerateRequest(BaseModel):
    workspace_id: int = 1
    dataset_id: int
    prompt: str = Field(..., min_length=2, max_length=1000)


class SqlExecuteRequest(BaseModel):
    workspace_id: int = 1
    dataset_id: int
    sql: str = Field(..., min_length=6, max_length=5000)
    natural_language_prompt: Optional[str] = None


class VisualizationRequest(BaseModel):
    workspace_id: int = 1
    dataset_id: int
    chart_type: str = "auto"
    x_axis: Optional[str] = None
    y_axis: Optional[str] = None
    aggregation: str = Field(default="sum", pattern="^(sum|mean|count|max)$")
    filter_column: Optional[str] = None
    filter_value: Optional[str] = None
    date_start: Optional[str] = None
    date_end: Optional[str] = None


class ReportGenerateRequest(BaseModel):
    workspace_id: int = 1
    dataset_id: int
    session_id: Optional[int] = None
    title: Optional[str] = Field(default=None, max_length=255)


class AnalysisRunRequest(BaseModel):
    workspace_id: int = 1
    dataset_id: int
    session_id: Optional[int] = None
    prompt: str = Field(..., min_length=2, max_length=2000)


class SettingsUpdateRequest(BaseModel):
    workspace_id: int = 1
    workspace_name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    workspace_description: Optional[str] = Field(default=None, max_length=500)
    preferences: Optional[Dict[str, Any]] = None
    notifications: Optional[Dict[str, Any]] = None
    theme: Optional[Dict[str, Any]] = None
    api_config: Optional[Dict[str, Any]] = None
