import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.agents.visualization_agent import visualization_agent
from app.database import get_db
from app.models.models import AgentLog, AgentTask, Dataset
from app.schemas.schemas import VisualizationRequest

router = APIRouter(prefix="/visualizations", tags=["Visualizations"])


@router.post("/generate")
def generate_visualization(payload: VisualizationRequest, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == payload.dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    run_id = f"#DP-{uuid.uuid4().hex[:6].upper()}"
    res = visualization_agent.generate(
        dataset=ds,
        chart_type=payload.chart_type,
        x_axis=payload.x_axis,
        y_axis=payload.y_axis,
        aggregation=payload.aggregation,
        filter_column=payload.filter_column,
        filter_value=payload.filter_value,
        date_start=payload.date_start,
        date_end=payload.date_end,
    )

    task = AgentTask(
        workspace_id=ds.workspace_id,
        run_id=run_id,
        agent_name=visualization_agent.name,
        task_description=f"Generated {res['recommended_chart_type']} visualization for '{ds.name}'",
        status="completed",
        progress=100,
        duration_ms=res["duration_ms"],
        output_summary=res["trend_explanation"][:200],
        completed_at=datetime.now(timezone.utc),
    )
    db.add(task)
    db.flush()
    db.add(AgentLog(
        task_id=task.id,
        run_id=run_id,
        workspace_id=ds.workspace_id,
        agent_name=visualization_agent.name,
        level="INFO",
        message=f"Built {res['recommended_chart_type']} chart for '{ds.name}' in {res['duration_ms']}ms.",
    ))
    db.commit()
    return res
