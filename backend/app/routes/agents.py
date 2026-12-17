from typing import Optional
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import AgentLog, AgentTask, AnalysisSession

router = APIRouter(prefix="/agents", tags=["Agent Monitoring"])

ALL_AGENTS = [
    "Orchestrator Agent",
    "Data Cleaner Agent",
    "Query Writer Agent",
    "Visualization Agent",
    "Report Writer Agent",
]


@router.get("/monitoring")
def get_agent_monitoring(workspace_id: int = 1, db: Session = Depends(get_db)):
    tasks = (
        db.query(AgentTask)
        .filter(AgentTask.workspace_id == workspace_id)
        .order_by(AgentTask.created_at.desc())
        .limit(50)
        .all()
    )
    logs = (
        db.query(AgentLog)
        .filter(AgentLog.workspace_id == workspace_id)
        .order_by(AgentLog.created_at.desc())
        .limit(40)
        .all()
    )
    latest_session = (
        db.query(AnalysisSession)
        .filter(AnalysisSession.workspace_id == workspace_id)
        .order_by(AnalysisSession.updated_at.desc())
        .first()
    )

    agents_status = []
    for name in ALL_AGENTS:
        latest = next((t for t in tasks if t.agent_name == name), None)
        agents_status.append({
            "agent_name": name,
            "status": latest.status.capitalize() if latest else "Idle",
            "current_task": latest.task_description if latest else "Standing by for task assignment",
            "progress": latest.progress if latest else 0,
            "duration_ms": latest.duration_ms if latest else 0,
            "last_run_id": latest.run_id if latest else None,
        })

    passed = sum(1 for t in tasks if t.status == "completed")
    failed = sum(1 for t in tasks if t.status == "failed")

    return {
        "latest_prompt": latest_session.title if latest_session else None,
        "agents": agents_status,
        "summary": {"passed": passed, "failed": failed, "total": len(tasks)},
        "tasks": [
            {
                "id": t.id,
                "run_id": t.run_id,
                "agent_name": t.agent_name,
                "task_description": t.task_description,
                "status": t.status,
                "progress": t.progress,
                "duration_ms": t.duration_ms,
                "output_summary": t.output_summary,
                "error_message": t.error_message,
                "created_at": t.created_at,
            }
            for t in tasks
        ],
        "logs": [
            {
                "id": lg.id,
                "run_id": lg.run_id,
                "agent_name": lg.agent_name,
                "level": lg.level,
                "message": lg.message,
                "created_at": lg.created_at,
            }
            for lg in logs
        ],
    }


@router.get("/tasks")
def list_agent_tasks(
    workspace_id: int = 1,
    session_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    q = db.query(AgentTask).filter(AgentTask.workspace_id == workspace_id)
    if session_id is not None:
        q = q.filter(AgentTask.session_id == session_id)
    tasks = q.order_by(AgentTask.id.asc()).limit(50).all()
    return [
        {
            "id": t.id,
            "run_id": t.run_id,
            "agent_name": t.agent_name,
            "task_description": t.task_description,
            "status": t.status,
            "progress": t.progress,
            "duration_ms": t.duration_ms,
            "output_summary": t.output_summary,
            "error_message": t.error_message,
        }
        for t in tasks
    ]
