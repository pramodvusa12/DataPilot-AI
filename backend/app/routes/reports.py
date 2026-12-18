from pathlib import Path
import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.agents.report_writer import report_writer_agent
from app.config import get_settings
from app.database import get_db
from app.models.models import AgentLog, AgentTask, Dataset, Report
from app.schemas.schemas import ReportGenerateRequest
from app.services.dataset_service import ensure_safe_storage_path

settings = get_settings()
router = APIRouter(prefix="/reports", tags=["Reports"])


def _serialize_report(r: Report, dataset_name: str | None = None) -> dict:
    return {
        "id": r.id,
        "workspace_id": r.workspace_id,
        "dataset_id": r.dataset_id,
        "dataset_name": dataset_name,
        "session_id": r.session_id,
        "title": r.title,
        "status": r.status,
        "executive_summary": r.executive_summary,
        "dataset_overview": r.dataset_overview_json,
        "kpis": r.kpis_json or [],
        "findings": r.findings_json or [],
        "charts": r.charts_json or [],
        "recommendations": r.recommendations_json or [],
        "conclusion": r.conclusion,
        "is_demo": r.is_demo,
        "created_at": r.created_at,
    }


@router.get("")
def list_reports(workspace_id: int = 1, db: Session = Depends(get_db)):
    reports = (
        db.query(Report)
        .filter(Report.workspace_id == workspace_id)
        .order_by(Report.created_at.desc())
        .all()
    )
    ds_map = {
        d.id: d.name
        for d in db.query(Dataset).filter(Dataset.workspace_id == workspace_id).all()
    }
    return [_serialize_report(r, ds_map.get(r.dataset_id)) for r in reports]


@router.post("/generate")
def generate_report(payload: ReportGenerateRequest, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == payload.dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    run_id = f"#DP-{uuid.uuid4().hex[:6].upper()}"
    task = AgentTask(
        workspace_id=ds.workspace_id,
        session_id=payload.session_id,
        run_id=run_id,
        agent_name=report_writer_agent.name,
        task_description=f"Compiling executive PDF & CSV report for '{ds.name}'",
        status="processing",
        progress=50,
    )
    db.add(task)
    db.flush()

    report = report_writer_agent.generate(
        db=db,
        dataset=ds,
        title=payload.title,
        session_id=payload.session_id,
        is_demo=ds.is_demo,
    )
    task.status = "completed"
    task.progress = 100
    task.duration_ms = 240
    task.output_summary = f"Compiled Report #{report.id} ({report.title})"
    task.completed_at = datetime.now(timezone.utc)
    db.add(AgentLog(
        task_id=task.id,
        run_id=run_id,
        workspace_id=ds.workspace_id,
        agent_name=report_writer_agent.name,
        level="INFO",
        message=f"Generated Report #{report.id} (PDF & CSV) for '{ds.name}'.",
    ))
    db.commit()
    return _serialize_report(report, ds.name)


def _ensure_report_file(rep: Report, kind: str, db: Session) -> Path:
    """Return existing PDF/CSV report path, or regenerate from persisted DB report fields if ephemeral storage was cleared."""
    raw_path = rep.pdf_path if kind == "pdf" else rep.csv_path
    if raw_path:
        p = Path(raw_path)
        if p.exists():
            return ensure_safe_storage_path(str(p))

    ds = db.query(Dataset).filter(Dataset.id == rep.dataset_id).first() if rep.dataset_id else None
    settings.REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    new_path = settings.REPORTS_DIR / f"report_{rep.id}.{kind}"
    payload = {
        "title": rep.title,
        "dataset_name": ds.name if ds else "Workspace Dataset",
        "executive_summary": rep.executive_summary,
        "dataset_overview": rep.dataset_overview_json or {"rows": 0, "columns": 0, "quality_score": 100.0},
        "kpis": rep.kpis_json or [],
        "findings": rep.findings_json or [],
        "charts": rep.charts_json or [],
        "recommendations": rep.recommendations_json or [],
        "conclusion": rep.conclusion or "",
    }
    if kind == "pdf":
        report_writer_agent._build_pdf(payload, new_path)
        rep.pdf_path = str(new_path)
    else:
        report_writer_agent._build_csv(payload, new_path)
        rep.csv_path = str(new_path)
    db.commit()
    return ensure_safe_storage_path(str(new_path))


@router.get("/{report_id}/download/pdf")
def download_report_pdf(report_id: int, db: Session = Depends(get_db)):
    rep = db.query(Report).filter(Report.id == report_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Report PDF not found.")
    safe_path = _ensure_report_file(rep, "pdf", db)
    return FileResponse(path=safe_path, media_type="application/pdf", filename=f"datapilot_report_{rep.id}.pdf")


@router.get("/{report_id}/download/csv")
def download_report_csv(report_id: int, db: Session = Depends(get_db)):
    rep = db.query(Report).filter(Report.id == report_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Report CSV not found.")
    safe_path = _ensure_report_file(rep, "csv", db)
    return FileResponse(path=safe_path, media_type="text/csv", filename=f"datapilot_report_{rep.id}.csv")


@router.delete("/{report_id}")
def delete_report(report_id: int, db: Session = Depends(get_db)):
    rep = db.query(Report).filter(Report.id == report_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Report not found.")
    for p in (rep.pdf_path, rep.csv_path):
        if p:
            try:
                ensure_safe_storage_path(p).unlink(missing_ok=True)
            except HTTPException:
                pass
    db.delete(rep)
    db.commit()
    return {"status": "deleted", "report_id": report_id}
