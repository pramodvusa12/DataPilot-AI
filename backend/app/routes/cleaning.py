import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.agents.data_cleaner import data_cleaner_agent
from app.database import get_db
from app.models.models import AgentLog, AgentTask, Dataset
from app.schemas.schemas import CleaningRequest

router = APIRouter(prefix="/cleaning", tags=["Data Cleaning"])


@router.get("/inspect/{dataset_id}")
def inspect_dataset_quality(dataset_id: int, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    return data_cleaner_agent.inspect(ds)


@router.post("/apply")
def apply_cleaning_operation(payload: CleaningRequest, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == payload.dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    run_id = f"#DP-{uuid.uuid4().hex[:6].upper()}"
    task = AgentTask(
        workspace_id=ds.workspace_id,
        run_id=run_id,
        agent_name=data_cleaner_agent.name,
        task_description=f"Running {payload.operation} on '{ds.name}'",
        status="processing",
        progress=50,
    )
    db.add(task)
    db.flush()

    try:
        res = data_cleaner_agent.clean(
            db=db,
            dataset=ds,
            operation=payload.operation,
            fill_strategy=payload.fill_strategy,
        )
        task.status = "completed"
        task.progress = 100
        task.duration_ms = res["duration_ms"]
        task.output_summary = res["summary"]
        task.completed_at = datetime.now(timezone.utc)
        db.add(AgentLog(
            task_id=task.id,
            run_id=run_id,
            workspace_id=ds.workspace_id,
            agent_name=data_cleaner_agent.name,
            level="INFO",
            message=f"{res['summary']} Saved version '{res['cleaned_dataset'].name}'.",
        ))
        db.commit()
        return {
            "summary": res["summary"],
            "actions_taken": res["actions_taken"],
            "before_quality_score": res["before_quality_score"],
            "after_quality_score": res["after_quality_score"],
            "before_rows": res["before_rows"],
            "after_rows": res["after_rows"],
            "before_preview": res["before_preview"],
            "after_preview": res["after_preview"],
            "cleaned_dataset": {
                "id": res["cleaned_dataset"].id,
                "name": res["cleaned_dataset"].name,
                "version_number": res["cleaned_dataset"].version_number,
                "quality_score": res["cleaned_dataset"].quality_score,
            },
        }
    except Exception as exc:
        task.status = "failed"
        task.error_message = str(exc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"Cleaning failed: {exc}")
