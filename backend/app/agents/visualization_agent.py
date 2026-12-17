import time
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

from app.models.models import Dataset
from app.services.dataset_service import load_dataframe
from app.services.llm_service import llm_service


class VisualizationAgent:
    """
    Specialized Visualization Agent.
    Analyzes DataFrame/SQL structures, recommends optimal chart types,
    aggregates series deterministically with Pandas/NumPy, and explains trends.
    """

    name = "Visualization Agent"

    @staticmethod
    def _pick_columns(df: pd.DataFrame, x_axis: Optional[str], y_axis: Optional[str]):
        cols = [str(c) for c in df.columns]
        numeric_cols = [str(c) for c in df.select_dtypes(include=[np.number]).columns]
        non_num_cols = [c for c in cols if c not in numeric_cols]

        y_col = y_axis if (y_axis and y_axis in cols) else None
        if not y_col:
            for kw in ("revenue", "amount", "sales", "total", "value", "spend", "profit", "count"):
                match = next((c for c in numeric_cols if kw in c.lower()), None)
                if match:
                    y_col = match
                    break
            if not y_col and numeric_cols:
                y_col = numeric_cols[0]

        x_col = x_axis if (x_axis and x_axis in cols) else None
        if not x_col:
            date_match = next(
                (c for c in cols if any(k in c.lower() for k in ("month", "date", "quarter", "period", "year"))),
                None,
            )
            if date_match:
                x_col = date_match
            else:
                non_id = [c for c in non_num_cols if not c.lower().endswith("_id") and c.lower() != "id"]
                x_col = non_id[0] if non_id else (cols[0] if cols else None)

        return x_col, y_col, numeric_cols, non_num_cols

    @staticmethod
    def _recommend_chart_type(df: pd.DataFrame, x_col: Optional[str], y_col: Optional[str], requested: str) -> str:
        if requested and requested != "auto":
            return requested
        if not x_col or not y_col:
            return "bar"
        x_lower = x_col.lower()
        if any(k in x_lower for k in ("date", "month", "quarter", "year", "time", "period")):
            return "area"
        if x_col in df.select_dtypes(include=[np.number]).columns and y_col in df.select_dtypes(include=[np.number]).columns:
            return "scatter"
        nunique = int(df[x_col].nunique(dropna=True)) if x_col in df.columns else 0
        if 2 <= nunique <= 5:
            return "pie"
        return "bar"

    def _aggregate_series(
        self,
        df: pd.DataFrame,
        x_col: str,
        y_col: Optional[str],
        aggregation: str,
        chart_type: str,
    ) -> List[Dict[str, Any]]:
        if chart_type == "scatter" and y_col:
            sub = df[[x_col, y_col]].dropna().head(120)
            return [
                {
                    x_col: float(r[x_col]) if pd.api.types.is_numeric_dtype(df[x_col]) else str(r[x_col]),
                    y_col: round(float(r[y_col]), 2),
                }
                for _, r in sub.iterrows()
            ]

        if chart_type == "histogram" and y_col and pd.api.types.is_numeric_dtype(df[y_col]):
            vals = df[y_col].dropna().astype(float)
            if vals.empty:
                return []
            counts, edges = np.histogram(vals, bins=min(8, max(3, int(vals.nunique()))))
            return [
                {
                    "bin": f"{round(float(edges[i]), 1)}-{round(float(edges[i + 1]), 1)}",
                    "frequency": int(counts[i]),
                }
                for i in range(len(counts))
            ]

        if not y_col or aggregation == "count" or not pd.api.types.is_numeric_dtype(df[y_col]):
            grouped = df.groupby(x_col, dropna=False).size().reset_index(name="count")
            grouped = grouped.sort_values("count", ascending=False).head(12)
            return [
                {x_col: "Unknown" if pd.isna(r[x_col]) else str(r[x_col]), "count": int(r["count"])}
                for _, r in grouped.iterrows()
            ]

        agg_fn = {"sum": "sum", "mean": "mean", "max": "max"}.get(aggregation, "sum")
        grouped = df.groupby(x_col, dropna=False)[y_col].agg(agg_fn).reset_index()
        # Preserve chronological order if date/month-like
        if any(k in x_col.lower() for k in ("date", "month", "quarter", "period")):
            grouped = grouped.sort_values(x_col, ascending=True).head(24)
        else:
            grouped = grouped.sort_values(y_col, ascending=False).head(12)

        return [
            {
                x_col: "Unknown" if pd.isna(r[x_col]) else str(r[x_col]),
                y_col: round(float(r[y_col]), 2),
            }
            for _, r in grouped.iterrows()
        ]

    def build_from_dataframe(
        self,
        df: pd.DataFrame,
        dataset_name: str,
        chart_type: str = "auto",
        x_axis: Optional[str] = None,
        y_axis: Optional[str] = None,
        aggregation: str = "sum",
        filter_column: Optional[str] = None,
        filter_value: Optional[str] = None,
        date_start: Optional[str] = None,
        date_end: Optional[str] = None,
    ) -> Dict[str, Any]:
        work_df = df.copy()

        # Apply optional filters
        if filter_column and filter_value and filter_column in work_df.columns:
            mask = work_df[filter_column].astype(str).str.contains(filter_value, case=False, na=False)
            work_df = work_df[mask]

        if (date_start or date_end):
            date_col = next(
                (c for c in work_df.columns if any(k in str(c).lower() for k in ("date", "created", "order_date"))),
                None,
            )
            if date_col:
                parsed = pd.to_datetime(work_df[date_col], errors="coerce")
                if date_start:
                    work_df = work_df[parsed >= pd.to_datetime(date_start)]
                if date_end:
                    work_df = work_df[parsed <= pd.to_datetime(date_end)]

        if work_df.empty:
            return {
                "recommended_chart_type": "bar",
                "primary_chart": {"title": "No Matching Data", "chart_type": "bar", "x_key": "label", "y_key": "value", "data": []},
                "secondary_charts": [],
                "kpis": [],
                "patterns": ["No rows matched the current filter criteria."],
                "trend_explanation": "Adjust filters or date range to inspect data patterns.",
            }

        x_col, y_col, numeric_cols, non_num_cols = self._pick_columns(work_df, x_axis, y_axis)
        rec_type = self._recommend_chart_type(work_df, x_col, y_col, chart_type)

        if rec_type == "histogram" and y_col and pd.api.types.is_numeric_dtype(work_df[y_col]):
            primary_data = self._aggregate_series(work_df, x_col, y_col, aggregation, "histogram")
            p_x, p_y = "bin", "frequency"
        else:
            primary_data = self._aggregate_series(work_df, x_col, y_col, aggregation, rec_type)
            p_x = x_col
            p_y = "count" if (not y_col or aggregation == "count" or not pd.api.types.is_numeric_dtype(work_df[y_col])) else y_col

        primary_chart = {
            "title": f"{p_y} by {p_x} ({dataset_name})",
            "chart_type": "bar" if rec_type == "histogram" else rec_type,
            "x_key": p_x,
            "y_key": p_y,
            "data": primary_data,
        }

        # Build secondary complementary charts
        secondary_charts: List[Dict[str, Any]] = []
        for cat in non_num_cols[:3]:
            if cat == x_col or cat.lower().endswith("_id") or cat.lower() == "id":
                continue
            if 2 <= work_df[cat].nunique(dropna=True) <= 15:
                sec_data = self._aggregate_series(work_df, cat, y_col, "sum", "pie")
                sec_y = y_col if (y_col and pd.api.types.is_numeric_dtype(work_df[y_col])) else "count"
                secondary_charts.append({
                    "title": f"{sec_y} Breakdown by {cat}",
                    "chart_type": "pie" if len(sec_data) <= 6 else "bar",
                    "x_key": cat,
                    "y_key": sec_y,
                    "data": sec_data,
                })
                if len(secondary_charts) >= 2:
                    break

        if len(numeric_cols) >= 2:
            nx, ny = numeric_cols[0], numeric_cols[1]
            secondary_charts.append({
                "title": f"{nx} vs {ny} Correlation",
                "chart_type": "scatter",
                "x_key": nx,
                "y_key": ny,
                "data": self._aggregate_series(work_df, nx, ny, "sum", "scatter"),
            })

        # Deterministic KPIs & pattern insights
        kpis = [
            {"label": "Filtered Rows", "value": f"{len(work_df):,}", "badge": "Active"},
        ]
        patterns: List[str] = []
        if y_col and pd.api.types.is_numeric_dtype(work_df[y_col]) and not work_df[y_col].dropna().empty:
            total_val = float(work_df[y_col].sum())
            avg_val = float(work_df[y_col].mean())
            kpis.append({"label": f"Total {y_col}", "value": f"{total_val:,.2f}", "badge": "Sum"})
            kpis.append({"label": f"Average {y_col}", "value": f"{avg_val:,.2f}", "badge": "Mean"})

            if primary_data and p_y in primary_data[0]:
                top_item = max(primary_data, key=lambda d: float(d.get(p_y, 0)))
                patterns.append(
                    f"Highest {p_y} is '{top_item[p_x]}' at {float(top_item[p_y]):,.2f}."
                )
                if len(primary_data) >= 2 and rec_type in {"line", "area"}:
                    first_v = float(primary_data[0].get(p_y, 0))
                    last_v = float(primary_data[-1].get(p_y, 0))
                    if first_v != 0:
                        pct = ((last_v - first_v) / abs(first_v)) * 100.0
                        direction = "up" if pct >= 0 else "down"
                        patterns.append(
                            f"Overall trajectory across {len(primary_data)} periods is {direction} {abs(pct):.1f}%."
                        )

        trend_explanation = " ".join(patterns) if patterns else f"Displayed {len(primary_data)} aggregated data points for {dataset_name}."
        llm_expl, _ = llm_service.invoke_text(
            "You are a concise data visualization analyst. Explain the trend in 2 factual sentences using only the provided numbers.",
            f"Chart: {primary_chart['title']}. Data summary: {primary_data[:6]}. Patterns: {patterns}",
        )
        if llm_expl:
            trend_explanation = llm_expl

        return {
            "recommended_chart_type": rec_type,
            "primary_chart": primary_chart,
            "secondary_charts": secondary_charts,
            "kpis": kpis,
            "patterns": patterns,
            "trend_explanation": trend_explanation,
        }

    def generate(
        self,
        dataset: Dataset,
        chart_type: str = "auto",
        x_axis: Optional[str] = None,
        y_axis: Optional[str] = None,
        aggregation: str = "sum",
        filter_column: Optional[str] = None,
        filter_value: Optional[str] = None,
        date_start: Optional[str] = None,
        date_end: Optional[str] = None,
    ) -> Dict[str, Any]:
        start = time.perf_counter()
        df = load_dataframe(dataset.file_path)
        result = self.build_from_dataframe(
            df=df,
            dataset_name=dataset.name,
            chart_type=chart_type,
            x_axis=x_axis,
            y_axis=y_axis,
            aggregation=aggregation,
            filter_column=filter_column,
            filter_value=filter_value,
            date_start=date_start,
            date_end=date_end,
        )
        result["duration_ms"] = int((time.perf_counter() - start) * 1000)
        return result


visualization_agent = VisualizationAgent()
