import re
import time
import uuid
from typing import Any, Dict, List

import pandas as pd
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models.models import Dataset
from app.services.dataset_service import (
    dataframe_preview,
    load_dataframe,
    persist_dataset_from_df,
    profile_dataframe,
)

settings = get_settings()


class DataCleanerAgent:
    """
    Specialized Data Cleaner Agent.
    Performs real Pandas inspection, missing/duplicate/invalid detection,
    column standardization, type coercion, and saves cleaned outputs as new versions.
    """

    name = "Data Cleaner Agent"

    def inspect(self, dataset: Dataset) -> Dict[str, Any]:
        df = load_dataframe(dataset.file_path)
        prof = profile_dataframe(df)

        issues: List[Dict[str, Any]] = []
        if prof["duplicate_count"] > 0:
            issues.append({
                "type": "duplicates",
                "severity": "high",
                "count": prof["duplicate_count"],
                "message": f"{prof['duplicate_count']} exact duplicate row(s) detected.",
            })

        for col in prof["columns"]:
            if col["null_count"] > 0:
                issues.append({
                    "type": "missing",
                    "severity": "medium" if col["null_count"] < max(prof["row_count"] * 0.2, 5) else "high",
                    "count": col["null_count"],
                    "column": col["column_name"],
                    "message": f"Column '{col['column_name']}' has {col['null_count']} missing value(s).",
                })

        if prof["invalid_count"] > 0:
            issues.append({
                "type": "invalid_format",
                "severity": "medium",
                "count": prof["invalid_count"],
                "message": f"{prof['invalid_count']} cell(s) have currency formatting or whitespace inconsistencies.",
            })

        non_snake = [
            c["column_name"]
            for c in prof["columns"]
            if c["column_name"] != self._to_snake_case(c["column_name"])
        ]
        if non_snake:
            issues.append({
                "type": "column_naming",
                "severity": "low",
                "count": len(non_snake),
                "message": f"{len(non_snake)} column header(s) can be standardized to SQL-safe snake_case.",
            })

        return {
            "dataset_id": dataset.id,
            "dataset_name": dataset.name,
            "total_rows": prof["row_count"],
            "total_columns": prof["column_count"],
            "missing_count": prof["missing_count"],
            "duplicate_count": prof["duplicate_count"],
            "invalid_count": prof["invalid_count"],
            "quality_score": prof["quality_score"],
            "issues": issues,
            "preview_columns": [str(c) for c in df.columns],
            "preview_rows": dataframe_preview(df, limit=10),
        }

    @staticmethod
    def _to_snake_case(col: str) -> str:
        s = re.sub(r"[\s\-]+", "_", str(col).strip())
        s = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", s)
        s = re.sub(r"[^a-zA-Z0-9_]", "", s).lower()
        return s or "column"

    def _standardize_columns(self, df: pd.DataFrame) -> tuple[pd.DataFrame, List[str]]:
        actions = []
        new_cols = []
        seen = {}
        for col in df.columns:
            base = self._to_snake_case(str(col))
            if base in seen:
                seen[base] += 1
                base = f"{base}_{seen[base]}"
            else:
                seen[base] = 0
            new_cols.append(base)
        if list(df.columns) != new_cols:
            actions.append("Standardized column headers to snake_case.")
        df = df.copy()
        df.columns = new_cols

        for col in df.select_dtypes(include=["object", "str"]).columns:
            df[col] = df[col].apply(lambda v: v.strip() if isinstance(v, str) else v)
        actions.append("Trimmed leading and trailing whitespace on text columns.")
        return df, actions

    def _fix_data_types(self, df: pd.DataFrame) -> tuple[pd.DataFrame, List[str]]:
        df = df.copy()
        actions = []
        currency_re = re.compile(r"^\s*[$€£]?\s*-?\d[\d,]*(\.\d+)?\s*$")
        for col in df.select_dtypes(include=["object", "str"]).columns:
            non_null = df[col].dropna().astype(str).str.strip()
            if non_null.empty:
                continue
            # Try numeric coercion if majority look like currency/numbers
            matches = non_null.apply(lambda v: bool(currency_re.match(v)))
            if matches.mean() >= 0.8:
                cleaned_num = (
                    df[col]
                    .astype(str)
                    .str.replace(r"[$€£,\s]", "", regex=True)
                )
                coerced = pd.to_numeric(cleaned_num, errors="coerce")
                if coerced.notna().sum() >= non_null.shape[0] * 0.8:
                    df[col] = coerced
                    actions.append(f"Converted '{col}' to numeric type.")
                    continue
            # Try datetime coercion if column name suggests date
            if any(tok in str(col).lower() for tok in ("date", "time", "created", "updated")):
                parsed = pd.to_datetime(df[col], errors="coerce", format="mixed")
                if parsed.notna().sum() >= non_null.shape[0] * 0.8:
                    df[col] = parsed.dt.strftime("%Y-%m-%d")
                    actions.append(f"Normalized '{col}' dates to ISO YYYY-MM-DD.")
        if not actions:
            actions.append("Verified existing column data types (no type coercion needed).")
        return df, actions

    def _fill_missing(self, df: pd.DataFrame, strategy: str = "auto") -> tuple[pd.DataFrame, List[str]]:
        df = df.copy()
        filled_cols = []
        for col in df.columns:
            nulls = int(df[col].isna().sum())
            if nulls == 0:
                continue
            if pd.api.types.is_numeric_dtype(df[col]):
                if strategy == "mean":
                    fill_val = float(df[col].mean()) if not df[col].dropna().empty else 0.0
                elif strategy == "zero":
                    fill_val = 0
                elif strategy == "mode" and not df[col].mode().empty:
                    fill_val = df[col].mode().iloc[0]
                else:
                    fill_val = float(df[col].median()) if not df[col].dropna().empty else 0.0
                df[col] = df[col].fillna(fill_val)
            else:
                if strategy == "zero":
                    fill_val = "Unknown"
                elif not df[col].mode().empty:
                    fill_val = df[col].mode().iloc[0]
                else:
                    fill_val = "Unknown"
                df[col] = df[col].fillna(fill_val)
            filled_cols.append(f"{col} ({nulls})")
        if filled_cols:
            return df, [f"Imputed missing values in: {', '.join(filled_cols)}."]
        return df, ["No missing values found to impute."]

    def clean(
        self,
        db: Session,
        dataset: Dataset,
        operation: str,
        fill_strategy: str = "auto",
    ) -> Dict[str, Any]:
        start = time.perf_counter()
        raw_df = load_dataframe(dataset.file_path)
        before_prof = profile_dataframe(raw_df)
        before_preview = {
            "columns": [str(c) for c in raw_df.columns],
            "rows": dataframe_preview(raw_df, limit=8),
        }

        df = raw_df.copy()
        actions_taken: List[str] = []

        if operation in ("remove_duplicates", "auto_clean"):
            dup_cnt = int(df.duplicated().sum())
            df = df.drop_duplicates().reset_index(drop=True)
            actions_taken.append(f"Removed {dup_cnt} duplicate row(s).")

        if operation in ("standardize_columns", "auto_clean"):
            df, acts = self._standardize_columns(df)
            actions_taken.extend(acts)

        if operation in ("fix_data_types", "auto_clean"):
            df, acts = self._fix_data_types(df)
            actions_taken.extend(acts)

        if operation in ("fill_missing", "auto_clean"):
            df, acts = self._fill_missing(df, strategy=fill_strategy)
            actions_taken.extend(acts)

        if operation == "drop_missing":
            before_rows = len(df)
            df = df.dropna().reset_index(drop=True)
            actions_taken.append(f"Dropped {before_rows - len(df)} row(s) containing missing values.")

        after_prof = profile_dataframe(df)
        after_preview = {
            "columns": [str(c) for c in df.columns],
            "rows": dataframe_preview(df, limit=8),
        }

        root_id = dataset.parent_dataset_id or dataset.id
        next_version = (dataset.version_number or 1) + 1
        base_stem = re.sub(r"_cleaned_v\d+$", "", dataset.name.rsplit(".", 1)[0])
        new_name = f"{base_stem}_cleaned_v{next_version}.csv"
        dest_path = settings.CLEANED_DIR / f"{uuid.uuid4().hex[:8]}_{new_name}"

        cleaned_ds = persist_dataset_from_df(
            db=db,
            workspace_id=dataset.workspace_id,
            df=df,
            name=new_name,
            original_filename=new_name,
            dest_path=dest_path,
            file_format="csv",
            is_cleaned_version=True,
            parent_dataset_id=root_id,
            version_number=next_version,
            is_demo=dataset.is_demo,
        )

        duration_ms = int((time.perf_counter() - start) * 1000)
        return {
            "summary": " ".join(actions_taken),
            "actions_taken": actions_taken,
            "before_quality_score": before_prof["quality_score"],
            "after_quality_score": after_prof["quality_score"],
            "before_rows": before_prof["row_count"],
            "after_rows": after_prof["row_count"],
            "before_preview": before_preview,
            "after_preview": after_preview,
            "cleaned_dataset": cleaned_ds,
            "duration_ms": duration_ms,
        }


data_cleaner_agent = DataCleanerAgent()
