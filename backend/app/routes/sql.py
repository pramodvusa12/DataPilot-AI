import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.agents.query_writer import query_writer_agent
from app.database import get_db
from app.models.models import AgentLog, AgentTask, Dataset, QueryHistory
from app.schemas.schemas import SqlExecuteRequest, SqlGenerateRequest

router = APIRouter(prefix="/sql", tags=["SQL Query Studio"])


@router.post("/generate")
def generate_sql_from_nl(payload: SqlGenerateRequest, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == payload.dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    run_id = f"#DP-{uuid.uuid4().hex[:6].upper()}"
    res = query_writer_agent.generate_sql(ds, payload.prompt)

    task = AgentTask(
        workspace_id=ds.workspace_id,
        run_id=run_id,
        agent_name=query_writer_agent.name,
        task_description=f"Generated SQL for: {payload.prompt[:120]}",
        status="completed",
        progress=100,
        duration_ms=45,
        output_summary=res["explanation"],
        completed_at=datetime.now(timezone.utc),
    )
    db.add(task)
    db.flush()
    db.add(AgentLog(
        task_id=task.id,
        run_id=run_id,
        workspace_id=ds.workspace_id,
        agent_name=query_writer_agent.name,
        level="INFO",
        message=f"Synthesized SQL for '{ds.name}' ({res['mode']} mode).",
    ))
    db.commit()
    return res


@router.post("/execute")
def execute_read_only_sql(payload: SqlExecuteRequest, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == payload.dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    run_id = f"#DP-{uuid.uuid4().hex[:6].upper()}"
    try:
        res = query_writer_agent.execute_sql(ds, payload.sql)
        qh = QueryHistory(
            workspace_id=ds.workspace_id,
            dataset_id=ds.id,
            natural_language_prompt=payload.natural_language_prompt,
            generated_sql=payload.sql,
            executed_sql=res["executed_sql"],
            execution_status="succeeded",
            row_count=res["row_count"],
            duration_ms=res["duration_ms"],
            result_preview_json=res["rows"][:10],
        )
        db.add(qh)
        task = AgentTask(
            workspace_id=ds.workspace_id,
            run_id=run_id,
            agent_name=query_writer_agent.name,
            task_description="Executed read-only SQL query",
            status="completed",
            progress=100,
            duration_ms=res["duration_ms"],
            output_summary=f"Returned {res['row_count']} row(s) in {res['duration_ms']}ms",
            completed_at=datetime.now(timezone.utc),
        )
        db.add(task)
        db.flush()
        db.add(AgentLog(
            task_id=task.id,
            run_id=run_id,
            workspace_id=ds.workspace_id,
            agent_name=query_writer_agent.name,
            level="INFO",
            message=f"Executed SELECT returning {res['row_count']} row(s) in {res['duration_ms']}ms.",
        ))
        db.commit()
        return res
    except HTTPException as exc:
        qh = QueryHistory(
            workspace_id=ds.workspace_id,
            dataset_id=ds.id,
            natural_language_prompt=payload.natural_language_prompt,
            generated_sql=payload.sql,
            executed_sql=payload.sql,
            execution_status="failed",
            row_count=0,
            duration_ms=0,
            error_message=str(exc.detail),
        )
        db.add(qh)
        db.commit()
        raise


@router.get("/history")
def list_sql_history(workspace_id: int = 1, db: Session = Depends(get_db)):
    rows = (
        db.query(QueryHistory)
        .filter(QueryHistory.workspace_id == workspace_id)
        .order_by(QueryHistory.created_at.desc())
        .limit(30)
        .all()
    )
    return [
        {
            "id": r.id,
            "dataset_id": r.dataset_id,
            "natural_language_prompt": r.natural_language_prompt,
            "generated_sql": r.generated_sql,
            "executed_sql": r.executed_sql,
            "execution_status": r.execution_status,
            "row_count": r.row_count,
            "duration_ms": r.duration_ms,
            "error_message": r.error_message,
            "created_at": r.created_at,
        }
        for r in rows
    ]
