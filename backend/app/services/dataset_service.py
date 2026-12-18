import io
import os
import re
import uuid
from pathlib import Path
from typing import Any, Dict, List, Union

import numpy as np
import pandas as pd
from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models.models import Dataset, DatasetColumn
from app.services.storage_service import storage_service

settings = get_settings()


def sanitize_filename(filename: str) -> str:
    base = Path(filename).name
    clean = re.sub(r"[^A-Za-z0-9._-]", "_", base)
    return clean or f"dataset_{uuid.uuid4().hex[:8]}.csv"


def sanitize_table_name(name: str) -> str:
    stem = Path(name).stem.lower()
    clean = re.sub(r"[^a-z0-9_]", "_", stem)
    if not clean or clean[0].isdigit():
        clean = f"tbl_{clean}"
    return clean[:60]


def ensure_safe_storage_path(file_path: str) -> Path:
    """Prevent arbitrary filesystem access by confining reads to backend/storage."""
    storage_root = settings.STORAGE_DIR.resolve()
    candidate = Path(file_path)

    # Support sample file relocation across environments (e.g., Windows -> Render Linux container)
    if not candidate.exists():
        sample_fallback = (settings.SAMPLE_DIR / candidate.name).resolve()
        if str(sample_fallback).startswith(str(storage_root)) and sample_fallback.exists():
            return sample_fallback

    resolved = candidate.resolve()
    if not str(resolved).startswith(str(storage_root)):
        raise HTTPException(status_code=403, detail="Access outside workspace storage is forbidden.")
    if not resolved.exists():
        raise HTTPException(status_code=404, detail="Dataset file not found on disk.")
    return resolved


def _parse_dataframe_bytes(content: bytes, ext: str) -> pd.DataFrame:
    ext = ext.lower()
    if ext == ".csv":
        return pd.read_csv(io.BytesIO(content))
    if ext in {".xlsx", ".xls"}:
        return pd.read_excel(io.BytesIO(content))
    raise HTTPException(status_code=400, detail=f"Unsupported dataset format: {ext}")


def get_dataset_bytes(dataset: Dataset) -> bytes:
    return storage_service.read_bytes(
        storage_backend=getattr(dataset, "storage_backend", "local") or "local",
        storage_key=getattr(dataset, "storage_key", None),
        file_path=dataset.file_path,
        dataset_name=dataset.name,
        is_demo=bool(dataset.is_demo),
    )


def load_dataframe(source: Union[Dataset, str]) -> pd.DataFrame:
    if isinstance(source, Dataset):
        raw = get_dataset_bytes(source)
        ext = f".{source.file_format.lower().lstrip('.')}"
        return _parse_dataframe_bytes(raw, ext)

    safe_path = ensure_safe_storage_path(source)
    ext = safe_path.suffix.lower()
    if ext == ".csv":
        return pd.read_csv(safe_path)
    if ext in {".xlsx", ".xls"}:
        return pd.read_excel(safe_path)
    raise HTTPException(status_code=400, detail=f"Unsupported dataset format: {ext}")


def _map_dtype(dtype: Any) -> str:
    s = str(dtype).lower()
    if "int" in s:
        return "INTEGER"
    if "float" in s:
        return "DECIMAL"
    if "bool" in s:
        return "BOOLEAN"
    if "datetime" in s or "date" in s:
        return "TIMESTAMP"
    return "STRING"


def _count_invalid_values(df: pd.DataFrame) -> int:
    invalid = 0
    currency_pattern = re.compile(r"^\s*[$€£]?-?\d[\d,]*(\.\d+)?\s*$")
    for col in df.columns:
        if pd.api.types.is_object_dtype(df[col]) or pd.api.types.is_string_dtype(df[col]):
            series = df[col].dropna().astype(str).str.strip()
            if series.empty:
                continue
            # Detect numeric-like strings with currency/commas mixed in text columns
            currency_hits = series.apply(lambda v: bool(currency_pattern.match(v)) and ("$" in v or "," in v or "€" in v))
            invalid += int(currency_hits.sum())
            # Detect leading/trailing whitespace issues
            ws_hits = df[col].dropna().astype(str).apply(lambda v: v != v.strip())
            invalid += int(ws_hits.sum())
    return invalid


def profile_dataframe(df: pd.DataFrame) -> Dict[str, Any]:
    row_count = int(len(df))
    col_count = int(len(df.columns))
    missing_count = int(df.isna().sum().sum())
    duplicate_count = int(df.duplicated().sum())
    invalid_count = _count_invalid_values(df)

    total_cells = max(row_count * max(col_count, 1), 1)
    penalty = (missing_count / total_cells) * 45.0 + (duplicate_count / max(row_count, 1)) * 30.0 + (invalid_count / total_cells) * 25.0
    quality_score = round(max(0.0, min(100.0, 100.0 - penalty)), 2)

    columns_meta: List[Dict[str, Any]] = []
    for col in df.columns:
        series = df[col]
        null_cnt = int(series.isna().sum())
        uniq_cnt = int(series.nunique(dropna=True))
        samples = [
            None if pd.isna(v) else (v.item() if hasattr(v, "item") else str(v))
            for v in series.dropna().head(5).tolist()
        ]
        min_v = None
        max_v = None
        if pd.api.types.is_numeric_dtype(series) and not series.dropna().empty:
            min_v = str(series.dropna().min())
            max_v = str(series.dropna().max())
        columns_meta.append({
            "column_name": str(col),
            "data_type": _map_dtype(series.dtype),
            "nullable": null_cnt > 0,
            "null_count": null_cnt,
            "unique_count": uniq_cnt,
            "sample_values_json": samples,
            "min_val": min_v,
            "max_val": max_v,
        })

    return {
        "row_count": row_count,
        "column_count": col_count,
        "missing_count": missing_count,
        "duplicate_count": duplicate_count,
        "invalid_count": invalid_count,
        "quality_score": quality_score,
        "columns": columns_meta,
    }


def persist_dataset_from_df(
    db: Session,
    workspace_id: int,
    df: pd.DataFrame,
    name: str,
    original_filename: str,
    dest_path: Path,
    file_format: str,
    is_cleaned_version: bool = False,
    parent_dataset_id: int | None = None,
    version_number: int = 1,
    is_demo: bool = False,
) -> Dataset:
    buf = io.BytesIO()
    if file_format == "csv":
        df.to_csv(buf, index=False)
        content_type = "text/csv"
    else:
        df.to_excel(buf, index=False)
        content_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    raw_bytes = buf.getvalue()

    backend = storage_service.resolve_write_backend(is_demo=is_demo)
    folder = "samples" if is_demo and not is_cleaned_version else "cleaned"
    storage_key = f"{folder}/{dest_path.name}" if backend == "s3" or folder == "cleaned" else f"samples/{dest_path.name}"

    stored_ref = storage_service.save_bytes(
        storage_key=storage_key,
        data=raw_bytes,
        backend=backend,
        content_type=content_type,
    )

    prof = profile_dataframe(df)
    dataset = Dataset(
        workspace_id=workspace_id,
        name=name,
        original_filename=original_filename,
        file_path=stored_ref,
        storage_backend=backend,
        storage_key=storage_key,
        file_format=file_format,
        file_size_bytes=len(raw_bytes),
        row_count=prof["row_count"],
        column_count=prof["column_count"],
        quality_score=prof["quality_score"],
        missing_count=prof["missing_count"],
        duplicate_count=prof["duplicate_count"],
        invalid_count=prof["invalid_count"],
        status="clean" if (prof["missing_count"] == 0 and prof["duplicate_count"] == 0) else "ready",
        is_cleaned_version=is_cleaned_version,
        parent_dataset_id=parent_dataset_id,
        version_number=version_number,
        is_demo=is_demo,
    )
    try:
        db.add(dataset)
        db.flush()
        for col_meta in prof["columns"]:
            db.add(DatasetColumn(dataset_id=dataset.id, **col_meta))
        db.commit()
        db.refresh(dataset)
        return dataset
    except Exception:
        db.rollback()
        storage_service.delete_object(backend, storage_key, stored_ref)
        raise


async def save_uploaded_dataset(db: Session, workspace_id: int, file: UploadFile) -> Dataset:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing uploaded filename.")
    ext = Path(file.filename).suffix.lower()
    if ext not in settings.ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Invalid file format. Only .csv, .xlsx, and .xls files are permitted.",
        )

    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(content) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds maximum size limit of {settings.MAX_UPLOAD_MB} MB.",
        )

    try:
        df = _parse_dataframe_bytes(content, ext)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not parse spreadsheet: {exc}")

    if df.empty or len(df.columns) == 0:
        raise HTTPException(status_code=400, detail="Uploaded dataset contains no rows or columns.")

    backend = storage_service.resolve_write_backend(is_demo=False)
    safe_name = sanitize_filename(file.filename)
    unique_name = f"{uuid.uuid4().hex[:8]}_{safe_name}"
    storage_key = f"uploads/{unique_name}"
    content_type = file.content_type or ("text/csv" if ext == ".csv" else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

    stored_ref = storage_service.save_bytes(
        storage_key=storage_key,
        data=content,
        backend=backend,
        content_type=content_type,
    )

    prof = profile_dataframe(df)
    dataset = Dataset(
        workspace_id=workspace_id,
        name=safe_name,
        original_filename=safe_name,
        file_path=stored_ref,
        storage_backend=backend,
        storage_key=storage_key,
        file_format=ext.lstrip("."),
        file_size_bytes=len(content),
        row_count=prof["row_count"],
        column_count=prof["column_count"],
        quality_score=prof["quality_score"],
        missing_count=prof["missing_count"],
        duplicate_count=prof["duplicate_count"],
        invalid_count=prof["invalid_count"],
        status="ready",
        is_cleaned_version=False,
        version_number=1,
        is_demo=False,
    )
    try:
        db.add(dataset)
        db.flush()
        for col_meta in prof["columns"]:
            db.add(DatasetColumn(dataset_id=dataset.id, **col_meta))
        db.commit()
        db.refresh(dataset)
        return dataset
    except Exception:
        db.rollback()
        storage_service.delete_object(backend, storage_key, stored_ref)
        raise


def dataframe_preview(df: pd.DataFrame, limit: int = 20) -> List[Dict[str, Any]]:
    subset = df.head(limit).copy()
    records: List[Dict[str, Any]] = []
    for _, row in subset.iterrows():
        rec: Dict[str, Any] = {}
        for col in subset.columns:
            val = row[col]
            if pd.isna(val):
                rec[str(col)] = None
            elif isinstance(val, (np.integer, int)):
                rec[str(col)] = int(val)
            elif isinstance(val, (np.floating, float)):
                rec[str(col)] = round(float(val), 4)
            else:
                rec[str(col)] = str(val)
        records.append(rec)
    return records
