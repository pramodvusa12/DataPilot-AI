from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.agents.orchestrator import orchestrator_agent
from app.database import get_db
from app.models.models import AnalysisSession, Dataset
from app.schemas.schemas import AnalysisRunRequest

router = APIRouter(prefix="/analysis", tags=["AI Data Analyst"])


@router.get("/sessions")
def list_analysis_sessions(workspace_id: int = 1, db: Session = Depends(get_db)):
    sessions = (
        db.query(AnalysisSession)
        .filter(AnalysisSession.workspace_id == workspace_id)
        .order_by(AnalysisSession.updated_at.desc())
        .limit(30)
        .all()
    )
    return [
        {
            "id": s.id,
            "workspace_id": s.workspace_id,
            "dataset_id": s.dataset_id,
            "title": s.title,
            "messages": s.messages_json or [],
            "summary": s.summary,
            "status": s.status,
            "created_at": s.created_at,
            "updated_at": s.updated_at,
        }
        for s in sessions
    ]


@router.post("/run")
def run_multi_agent_analysis(payload: AnalysisRunRequest, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == payload.dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Selected dataset not found.")

    return orchestrator_agent.run(
        db=db,
        workspace_id=payload.workspace_id,
        dataset=ds,
        prompt=payload.prompt,
        session_id=payload.session_id,
    )
