from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.agents.visualization_agent import visualization_agent
from app.database import get_db
from app.models.models import (
    AgentTask,
    AnalysisSession,
    DashboardConfiguration,
    Dataset,
    QueryHistory,
    Report,
    Workspace,
)
from app.schemas.schemas import SettingsUpdateRequest, WorkspaceCreate, WorkspaceOut
from app.services.dataset_service import load_dataframe
from app.services.llm_service import llm_service

router = APIRouter(tags=["Workspace & Dashboard"])


@router.get("/workspaces", response_model=List[WorkspaceOut])
def list_workspaces(db: Session = Depends(get_db)):
    return db.query(Workspace).order_by(Workspace.is_default.desc(), Workspace.id.asc()).all()


@router.post("/workspaces", response_model=WorkspaceOut)
def create_workspace(payload: WorkspaceCreate, db: Session = Depends(get_db)):
    existing = db.query(Workspace).filter(Workspace.name == payload.name.strip()).first()
    if existing:
        raise HTTPException(status_code=400, detail="A workspace with that name already exists.")
    ws = Workspace(name=payload.name.strip(), description=payload.description or "", is_default=False)
    db.add(ws)
    db.flush()
    db.add(DashboardConfiguration(
        workspace_id=ws.id,
        preferences_json={"default_chart_type": "bar", "sql_row_limit": 500, "auto_profile_uploads": True, "show_demo_datasets": True},
        notifications_json={"agent_completion_alerts": True, "data_quality_warnings": True, "report_ready_banners": True},
        theme_json={"mode": "light"},
        api_config_json={"llm_provider": "auto", "llm_model": ""},
    ))
    db.commit()
    db.refresh(ws)
    return ws


@router.get("/workspace/overview")
def get_workspace_overview(workspace_id: int = 1, db: Session = Depends(get_db)):
    datasets = db.query(Dataset).filter(Dataset.workspace_id == workspace_id).order_by(Dataset.created_at.desc()).all()
    actual_datasets = [d for d in datasets if not d.is_demo]
    demo_datasets = [d for d in datasets if d.is_demo]

    sessions = (
        db.query(AnalysisSession)
        .filter(AnalysisSession.workspace_id == workspace_id)
        .order_by(AnalysisSession.updated_at.desc())
        .limit(5)
        .all()
    )
    reports = (
        db.query(Report)
        .filter(Report.workspace_id == workspace_id)
        .order_by(Report.created_at.desc())
        .limit(5)
        .all()
    )
    reports_count = db.query(Report).filter(Report.workspace_id == workspace_id).count()
    queries_count = db.query(QueryHistory).filter(QueryHistory.workspace_id == workspace_id).count()
    sessions_count = db.query(AnalysisSession).filter(AnalysisSession.workspace_id == workspace_id).count()

    # Data quality overview aggregated across workspace datasets
    if datasets:
        avg_quality = sum(d.quality_score for d in datasets) / len(datasets)
        total_cells = sum(max(d.row_count * max(d.column_count, 1), 1) for d in datasets)
        total_missing = sum(d.missing_count for d in datasets)
        total_dups = sum(d.duplicate_count for d in datasets)
        total_invalid = sum(d.invalid_count for d in datasets)
        total_rows = max(sum(d.row_count for d in datasets), 1)
        completeness = max(0.0, 100.0 - (total_missing / total_cells) * 100.0)
        deduplication = max(0.0, 100.0 - (total_dups / total_rows) * 100.0)
        schema_validity = max(0.0, 100.0 - (total_invalid / total_cells) * 100.0)
        flagged_issues = total_missing + total_dups + total_invalid
    else:
        avg_quality = completeness = deduplication = schema_validity = 0.0
        flagged_issues = 0

    # Activity chart from primary actual dataset if present, else primary sample dataset
    chart_source_ds = actual_datasets[0] if actual_datasets else (demo_datasets[0] if demo_datasets else None)
    activity_chart = []
    if chart_source_ds:
        try:
            df = load_dataframe(chart_source_ds.file_path)
            viz = visualization_agent.build_from_dataframe(df, chart_source_ds.name)
            p_chart = viz.get("primary_chart", {})
            xk, yk = p_chart.get("x_key"), p_chart.get("y_key")
            for pt in (p_chart.get("data") or [])[:10]:
                activity_chart.append({
                    "label": str(pt.get(xk, "")),
                    "primary_value": float(pt.get(yk, 0) or 0),
                })
        except Exception:
            activity_chart = []

    # Agent performance from actual agent_tasks
    agent_names = [
        "Orchestrator Agent",
        "Data Cleaner Agent",
        "Query Writer Agent",
        "Visualization Agent",
        "Report Writer Agent",
    ]
    agent_performance = []
    for name in agent_names:
        tasks = (
            db.query(AgentTask)
            .filter(AgentTask.workspace_id == workspace_id, AgentTask.agent_name == name)
            .order_by(AgentTask.created_at.desc())
            .all()
        )
        completed = [t for t in tasks if t.status == "completed"]
        avg_ms = int(sum(t.duration_ms for t in completed) / len(completed)) if completed else 0
        success_rate = round((len(completed) / len(tasks)) * 100, 1) if tasks else 100.0
        agent_performance.append({
            "agent_name": name,
            "total_runs": len(tasks),
            "avg_duration_ms": avg_ms,
            "success_rate": success_rate,
            "last_task": tasks[0].task_description if tasks else "Standing by",
        })

    ds_name_map = {d.id: d.name for d in datasets}

    return {
        "kpis": {
            "total_datasets": len(datasets),
            "actual_datasets": len(actual_datasets),
            "demo_datasets": len(demo_datasets),
            "analyses_completed": sessions_count + queries_count,
            "ai_agents_active": "5 / 5",
            "reports_generated": reports_count,
        },
        "data_quality": {
            "overall_score": round(avg_quality, 1),
            "completeness": round(completeness, 1),
            "deduplication": round(deduplication, 1),
            "schema_validity": round(schema_validity, 1),
            "flagged_issues": int(flagged_issues),
        },
        "activity_chart": activity_chart,
        "activity_chart_source": "actual" if actual_datasets else "demo",
        "recent_datasets": [
            {
                "id": d.id,
                "name": d.name,
                "file_format": d.file_format,
                "row_count": d.row_count,
                "column_count": d.column_count,
                "quality_score": d.quality_score,
                "is_demo": d.is_demo,
            }
            for d in datasets[:6]
        ],
        "recent_projects": [
            {
                "id": s.id,
                "title": s.title,
                "summary": s.summary,
                "status": s.status,
            }
            for s in sessions
        ],
        "agent_performance": agent_performance,
        "recent_reports": [
            {
                "id": r.id,
                "title": r.title,
                "dataset_name": ds_name_map.get(r.dataset_id, "Workspace Dataset"),
                "status": r.status,
                "is_demo": r.is_demo,
                "created_at": r.created_at,
            }
            for r in reports
        ],
    }


@router.get("/workspace/settings")
def get_workspace_settings(workspace_id: int = 1, db: Session = Depends(get_db)):
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    cfg = db.query(DashboardConfiguration).filter(DashboardConfiguration.workspace_id == workspace_id).first()
    api_cfg = cfg.api_config_json if cfg else {}
    status = llm_service.get_status(
        preferred_provider=api_cfg.get("llm_provider"),
        preferred_model=api_cfg.get("llm_model"),
    )
    return {
        "workspace": {"id": ws.id, "name": ws.name, "description": ws.description},
        "preferences": cfg.preferences_json if cfg else {},
        "notifications": cfg.notifications_json if cfg else {},
        "theme": cfg.theme_json if cfg else {"mode": "light"},
        "api_status": status,
    }


@router.put("/workspace/settings")
def update_workspace_settings(payload: SettingsUpdateRequest, db: Session = Depends(get_db)):
    ws = db.query(Workspace).filter(Workspace.id == payload.workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    if payload.workspace_name:
        ws.name = payload.workspace_name.strip()
    if payload.workspace_description is not None:
        ws.description = payload.workspace_description

    cfg = db.query(DashboardConfiguration).filter(DashboardConfiguration.workspace_id == ws.id).first()
    if not cfg:
        cfg = DashboardConfiguration(workspace_id=ws.id)
        db.add(cfg)

    if payload.preferences is not None:
        cfg.preferences_json = payload.preferences
    if payload.notifications is not None:
        cfg.notifications_json = payload.notifications
    if payload.theme is not None:
        cfg.theme_json = payload.theme
    if payload.api_config is not None:
        # Never store secrets in DB; only store provider & model preferences
        cfg.api_config_json = {
            "llm_provider": payload.api_config.get("llm_provider", "auto"),
            "llm_model": payload.api_config.get("llm_model", ""),
        }

    db.commit()
    return {"status": "saved", "workspace_id": ws.id}
