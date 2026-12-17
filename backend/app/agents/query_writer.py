import re
import sqlite3
import time
from typing import Any, Dict, List, Tuple

import numpy as np
import pandas as pd
import sqlparse
from fastapi import HTTPException

from app.models.models import Dataset
from app.services.dataset_service import load_dataframe, sanitize_table_name
from app.services.llm_service import llm_service

FORBIDDEN_SQL_KEYWORDS = re.compile(
    r"\b(DROP|DELETE|INSERT|UPDATE|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|EXEC|EXECUTE|GRANT|REVOKE|INTO\s+OUTFILE|LOAD_EXTENSION)\b",
    re.IGNORECASE,
)


class QueryWriterAgent:
    """
    Specialized Query Writer Agent.
    Translates natural-language questions to read-only SQL, validates safety,
    executes against an isolated in-memory SQLite projection of the dataset,
    and returns formatted results.
    """

    name = "Query Writer Agent"

    @staticmethod
    def validate_read_only_sql(sql: str) -> str:
        cleaned = (sql or "").strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="SQL query cannot be empty.")

        # Strip SQL comments before checking
        no_comments = sqlparse.format(cleaned, strip_comments=True).strip()
        statements = [s for s in sqlparse.parse(no_comments) if str(s).strip()]
        if len(statements) != 1:
            raise HTTPException(
                status_code=400,
                detail="Only a single read-only SELECT statement is allowed.",
            )

        stmt = statements[0]
        stmt_type = stmt.get_type()
        first_token = no_comments.lstrip("(").split(None, 1)[0].upper() if no_comments else ""
        if stmt_type != "SELECT" and first_token not in {"SELECT", "WITH"}:
            raise HTTPException(
                status_code=403,
                detail="Only read-only SELECT queries are permitted in SQL Query Studio.",
            )

        if FORBIDDEN_SQL_KEYWORDS.search(no_comments):
            raise HTTPException(
                status_code=403,
                detail="Blocked potentially unsafe SQL keyword. Only read-only SELECT queries are allowed.",
            )

        return no_comments.rstrip(";")

    @staticmethod
    def _find_best_column(columns: List[str], candidates: List[str]) -> str | None:
        lower_map = {c.lower(): c for c in columns}
        for cand in candidates:
            for col_l, col_orig in lower_map.items():
                if cand in col_l:
                    return col_orig
        return None

    def _heuristic_sql(self, prompt: str, df: pd.DataFrame, table_name: str) -> Tuple[str, str]:
        p = prompt.lower()
        cols = [str(c) for c in df.columns]
        numeric_cols = [str(c) for c in df.select_dtypes(include=[np.number]).columns]
        cat_cols = [c for c in cols if c not in numeric_cols]

        # Extract limit like "top 10" or "top 5"
        m = re.search(r"\btop\s+(\d+)\b", p)
        limit = int(m.group(1)) if m else 10
        limit = max(1, min(limit, 100))

        metric_col = (
            self._find_best_column(numeric_cols, ["revenue", "amount", "sales", "total", "price", "value", "spend", "profit"])
            or (numeric_cols[0] if numeric_cols else None)
        )
        group_col = None
        if "product" in p or "item" in p:
            group_col = self._find_best_column(cols, ["product", "item", "sku", "plan"])
        elif "region" in p or "country" in p or "geo" in p:
            group_col = self._find_best_column(cols, ["region", "country", "territory", "market"])
        elif "segment" in p or "customer" in p or "tier" in p:
            group_col = self._find_best_column(cols, ["segment", "tier", "customer", "category", "plan"])
        elif "month" in p or "date" in p or "trend" in p or "time" in p:
            group_col = self._find_best_column(cols, ["month", "date", "quarter", "period"])
        elif "category" in p or "channel" in p:
            group_col = self._find_best_column(cols, ["category", "channel", "department"])

        if not group_col and cat_cols:
            # Prefer a non-ID categorical column
            non_id = [c for c in cat_cols if not c.lower().endswith("_id") and c.lower() != "id"]
            group_col = non_id[0] if non_id else cat_cols[0]

        if "missing" in p or "null" in p:
            null_checks = " + ".join(
                [f"CASE WHEN \"{c}\" IS NULL OR TRIM(CAST(\"{c}\" AS TEXT)) = '' THEN 1 ELSE 0 END" for c in cols]
            )
            sql = (
                f"SELECT *, ({null_checks}) AS missing_fields\n"
                f"FROM {table_name}\n"
                f"WHERE ({null_checks}) > 0\n"
                f"LIMIT 50;"
            )
            return sql, "Identified rows containing NULL or empty values across dataset columns."

        if group_col and metric_col:
            order_dir = "ASC" if ("lowest" in p or "bottom" in p or "worst" in p) else "DESC"
            sql = (
                f"SELECT \"{group_col}\",\n"
                f"       COUNT(*) AS record_count,\n"
                f"       ROUND(SUM(\"{metric_col}\"), 2) AS total_{self._safe_alias(metric_col)},\n"
                f"       ROUND(AVG(\"{metric_col}\"), 2) AS avg_{self._safe_alias(metric_col)}\n"
                f"FROM {table_name}\n"
                f"GROUP BY \"{group_col}\"\n"
                f"ORDER BY total_{self._safe_alias(metric_col)} {order_dir}\n"
                f"LIMIT {limit};"
            )
            return sql, f"Aggregated {metric_col} grouped by {group_col}, ordered {order_dir} (top {limit})."

        sql = f"SELECT * FROM {table_name} LIMIT {limit};"
        return sql, f"Selected sample records from {table_name}."

    @staticmethod
    def _safe_alias(col: str) -> str:
        return re.sub(r"[^a-zA-Z0-9_]", "_", col).lower()

    def generate_sql(self, dataset: Dataset, prompt: str) -> Dict[str, Any]:
        df = load_dataframe(dataset.file_path)
        table_name = sanitize_table_name(dataset.name)
        schema_desc = "\n".join([f"- {col} ({str(df[col].dtype)})" for col in df.columns])

        sys_prompt = (
            "You are DataPilot's Query Writer Agent. Convert the user's analytical question into a single "
            "valid, read-only SQLite SELECT query for the table below. Output ONLY raw SQL with no markdown fences."
        )
        usr_prompt = (
            f"Table name: {table_name} (also aliased as `dataset`)\n"
            f"Columns:\n{schema_desc}\n\n"
            f"Question: {prompt}\n"
            f"Return a single SELECT statement with LIMIT <= 100."
        )
        llm_sql, mode = llm_service.invoke_text(sys_prompt, usr_prompt)

        if llm_sql:
            # Clean any accidental markdown code fences
            candidate = re.sub(r"^```(?:sql)?\s*|\s*```$", "", llm_sql.strip(), flags=re.IGNORECASE).strip()
            try:
                validated = self.validate_read_only_sql(candidate)
                return {
                    "sql": f"{validated};",
                    "mode": mode,
                    "explanation": f"Generated via LangChain LLM using schema of {table_name}.",
                    "table_name": table_name,
                }
            except HTTPException:
                pass

        sql, explanation = self._heuristic_sql(prompt, df, table_name)
        return {
            "sql": sql,
            "mode": "demo",
            "explanation": f"{explanation} (Demo Mode deterministic SQL synthesis)",
            "table_name": table_name,
        }

    def execute_sql(self, dataset: Dataset, sql: str, row_limit: int = 500) -> Dict[str, Any]:
        start = time.perf_counter()
        validated_sql = self.validate_read_only_sql(sql)
        df = load_dataframe(dataset.file_path)
        table_name = sanitize_table_name(dataset.name)

        # Execute in an isolated in-memory SQLite instance
        conn = sqlite3.connect(":memory:")
        try:
            df.to_sql(table_name, conn, index=False, if_exists="replace")
            # Also register `dataset` view so users can always query `FROM dataset`
            if table_name != "dataset":
                conn.execute(f'CREATE VIEW dataset AS SELECT * FROM "{table_name}"')

            cursor = conn.execute(validated_sql)
            col_names = [desc[0] for desc in (cursor.description or [])]
            fetched = cursor.fetchmany(row_limit)
            rows = []
            for tup in fetched:
                row_dict = {}
                for idx, val in enumerate(tup):
                    if isinstance(val, float):
                        row_dict[col_names[idx]] = round(val, 4)
                    else:
                        row_dict[col_names[idx]] = val
                rows.append(row_dict)
        except sqlite3.Error as exc:
            raise HTTPException(status_code=400, detail=f"SQL execution error: {exc}")
        finally:
            conn.close()

        duration_ms = int((time.perf_counter() - start) * 1000)
        return {
            "executed_sql": f"{validated_sql};",
            "columns": col_names,
            "rows": rows,
            "row_count": len(rows),
            "duration_ms": duration_ms,
        }


query_writer_agent = QueryWriterAgent()
