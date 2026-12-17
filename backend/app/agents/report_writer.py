import csv
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.agents.visualization_agent import visualization_agent
from app.config import get_settings
from app.models.models import Dataset, Report
from app.services.dataset_service import load_dataframe, profile_dataframe
from app.services.llm_service import llm_service

settings = get_settings()


class ReportWriterAgent:
    """
    Specialized Report Writer Agent.
    Produces 8-section structured executive reports grounded in deterministic Pandas metrics,
    plus downloadable ReportLab PDF and CSV artifacts.
    """

    name = "Report Writer Agent"

    def _build_pdf(self, report_data: Dict[str, Any], pdf_path: Path) -> None:
        pdf_path.parent.mkdir(parents=True, exist_ok=True)
        doc = SimpleDocTemplate(
            str(pdf_path),
            pagesize=letter,
            rightMargin=0.7 * inch,
            leftMargin=0.7 * inch,
            topMargin=0.7 * inch,
            bottomMargin=0.7 * inch,
        )
        styles = getSampleStyleSheet()
        navy = colors.HexColor("#102A56")
        royal = colors.HexColor("#2563EB")
        slate = colors.HexColor("#44474F")

        title_style = ParagraphStyle(
            "DPTitle", parent=styles["Heading1"], fontSize=20, textColor=navy, spaceAfter=6
        )
        h2_style = ParagraphStyle(
            "DPH2", parent=styles["Heading2"], fontSize=13, textColor=royal, spaceBefore=12, spaceAfter=6
        )
        body_style = ParagraphStyle(
            "DPBody", parent=styles["BodyText"], fontSize=10, leading=14, textColor=slate
        )

        story = [
            Paragraph("DATAPILOT AI — EXECUTIVE ANALYTICAL REPORT", ParagraphStyle("Eyebrow", fontSize=8, textColor=royal, spaceAfter=4)),
            Paragraph(report_data["title"], title_style),
            Paragraph(
                f"Dataset: {report_data['dataset_name']} | Rows: {report_data['dataset_overview']['rows']:,} | "
                f"Columns: {report_data['dataset_overview']['columns']} | Quality Score: {report_data['dataset_overview']['quality_score']}%",
                body_style,
            ),
            Spacer(1, 12),
            Paragraph("1. Executive Summary", h2_style),
            Paragraph(report_data["executive_summary"], body_style),
            Paragraph("2. Key Performance Indicators", h2_style),
        ]

        kpi_rows = [["Metric", "Value", "Context"]]
        for k in report_data.get("kpis", []):
            kpi_rows.append([str(k.get("label", "")), str(k.get("value", "")), str(k.get("badge", ""))])

        kpi_table = Table(kpi_rows, colWidths=[2.6 * inch, 2.2 * inch, 1.8 * inch])
        kpi_table.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
                ("BACKGROUND", (0, 1), (-1, -1), colors.HexColor("#F8FAFC")),
                ("PADDING", (0, 0), (-1, -1), 6),
            ])
        )
        story.append(kpi_table)

        story.append(Paragraph("3. Key Findings", h2_style))
        for item in report_data.get("findings", []):
            story.append(Paragraph(f"• {item}", body_style))

        # Embed a clean ReportLab bar chart if numeric chart series exists
        charts = report_data.get("charts", [])
        if charts and charts[0].get("data"):
            ch = charts[0]
            x_key, y_key = ch["x_key"], ch["y_key"]
            pts = ch["data"][:8]
            numeric_vals = []
            labels = []
            for p in pts:
                try:
                    numeric_vals.append(float(p.get(y_key, 0)))
                    labels.append(str(p.get(x_key, ""))[:14])
                except (TypeError, ValueError):
                    pass
            if numeric_vals:
                story.append(Paragraph(f"4. Chart: {ch.get('title', 'Primary Visual')}", h2_style))
                drawing = Drawing(460, 165)
                bc = VerticalBarChart()
                bc.x = 45
                bc.y = 30
                bc.height = 115
                bc.width = 390
                bc.data = [numeric_vals]
                bc.categoryAxis.categoryNames = labels
                bc.categoryAxis.labels.fontSize = 7
                bc.categoryAxis.labels.angle = 15
                bc.valueAxis.valueMin = 0
                bc.bars[0].fillColor = royal
                drawing.add(bc)
                story.append(drawing)

        story.append(Paragraph("5. Business Recommendations", h2_style))
        for rec in report_data.get("recommendations", []):
            story.append(Paragraph(f"• {rec}", body_style))

        story.append(Paragraph("6. Conclusion", h2_style))
        story.append(Paragraph(report_data.get("conclusion", ""), body_style))

        doc.build(story)

    def _build_csv(self, report_data: Dict[str, Any], csv_path: Path) -> None:
        csv_path.parent.mkdir(parents=True, exist_ok=True)
        with open(csv_path, mode="w", newline="", encoding="utf-8") as fh:
            writer = csv.writer(fh)
            writer.writerow(["Section", "Metric / Item", "Value / Details"])
            writer.writerow(["Title", report_data["title"], ""])
            writer.writerow(["Executive Summary", "Summary", report_data["executive_summary"]])
            for k in report_data.get("kpis", []):
                writer.writerow(["KPI", k.get("label", ""), k.get("value", "")])
            for idx, f in enumerate(report_data.get("findings", []), start=1):
                writer.writerow(["Key Finding", f"Finding {idx}", f])
            for idx, r in enumerate(report_data.get("recommendations", []), start=1):
                writer.writerow(["Recommendation", f"Action {idx}", r])
            writer.writerow(["Conclusion", "Conclusion", report_data.get("conclusion", "")])

    def generate(
        self,
        db: Session,
        dataset: Dataset,
        title: Optional[str] = None,
        session_id: Optional[int] = None,
        is_demo: bool = False,
    ) -> Report:
        start = time.perf_counter()
        df = load_dataframe(dataset.file_path)
        prof = profile_dataframe(df)
        viz = visualization_agent.build_from_dataframe(df, dataset.name)

        numeric_cols = [str(c) for c in df.select_dtypes(include=[np.number]).columns]
        kpis: List[Dict[str, Any]] = [
            {"label": "Dataset Records", "value": f"{prof['row_count']:,}", "badge": f"{prof['column_count']} cols"},
            {"label": "Data Quality Score", "value": f"{prof['quality_score']}%", "badge": f"{prof['missing_count']} nulls"},
        ]
        for k in viz.get("kpis", [])[1:3]:
            kpis.append(k)

        findings: List[str] = []
        findings.extend(viz.get("patterns", []))
        for col in numeric_cols[:2]:
            s = df[col].dropna()
            if not s.empty:
                findings.append(
                    f"Column '{col}' spans from {float(s.min()):,.2f} to {float(s.max()):,.2f} with median {float(s.median()):,.2f}."
                )
        if prof["missing_count"] > 0 or prof["duplicate_count"] > 0:
            findings.append(
                f"Quality check identified {prof['missing_count']} missing cell(s) and {prof['duplicate_count']} duplicate row(s)."
            )
        if not findings:
            findings.append(f"Dataset '{dataset.name}' contains {prof['row_count']:,} clean records across {prof['column_count']} fields.")

        report_title = title or f"Executive Analytics Report — {dataset.name}"
        default_summary = (
            f"DataPilot AI analyzed {prof['row_count']:,} records across {prof['column_count']} columns in '{dataset.name}' "
            f"(quality score: {prof['quality_score']}%). " + " ".join(findings[:2])
        )
        default_recommendations = [
            "Prioritize top-performing segments identified in the primary breakdown chart for Q1 resource allocation.",
            "Resolve any remaining missing or duplicate entries via the Data Cleaner Agent to maintain >98% data reliability.",
            "Schedule recurring SQL KPI checks in SQL Query Studio to monitor metric drift over time.",
        ]
        default_conclusion = (
            f"Overall analytical health of '{dataset.name}' is strong ({prof['quality_score']}% quality). "
            "Executing the recommended actions above will turn these verified empirical patterns into measurable business impact."
        )

        llm_summary, mode = llm_service.invoke_text(
            "You are an executive business intelligence report writer. Write a crisp 3-sentence executive summary using ONLY the provided facts.",
            f"Title: {report_title}\nKPIs: {kpis}\nFindings: {findings}",
        )
        exec_summary = llm_summary if llm_summary else f"{default_summary} (Generated in Demo Mode)" if mode == "demo" and llm_service.get_status()["mode"] == "demo" else default_summary

        dataset_overview = {
            "rows": prof["row_count"],
            "columns": prof["column_count"],
            "quality_score": prof["quality_score"],
            "missing_count": prof["missing_count"],
            "duplicate_count": prof["duplicate_count"],
        }
        charts = [viz["primary_chart"]] + viz.get("secondary_charts", [])[:1]

        file_slug = uuid.uuid4().hex[:10]
        pdf_path = settings.REPORTS_DIR / f"report_{file_slug}.pdf"
        csv_path = settings.REPORTS_DIR / f"report_{file_slug}.csv"

        payload = {
            "title": report_title,
            "dataset_name": dataset.name,
            "executive_summary": exec_summary,
            "dataset_overview": dataset_overview,
            "kpis": kpis,
            "findings": findings,
            "charts": charts,
            "recommendations": default_recommendations,
            "conclusion": default_conclusion,
        }
        self._build_pdf(payload, pdf_path)
        self._build_csv(payload, csv_path)

        report = Report(
            workspace_id=dataset.workspace_id,
            dataset_id=dataset.id,
            session_id=session_id,
            title=report_title,
            status="Ready",
            executive_summary=exec_summary,
            dataset_overview_json=dataset_overview,
            kpis_json=kpis,
            findings_json=findings,
            charts_json=charts,
            recommendations_json=default_recommendations,
            conclusion=default_conclusion,
            pdf_path=str(pdf_path),
            csv_path=str(csv_path),
            is_demo=is_demo,
        )
        db.add(report)
        db.commit()
        db.refresh(report)
        _ = int((time.perf_counter() - start) * 1000)
        return report


report_writer_agent = ReportWriterAgent()
