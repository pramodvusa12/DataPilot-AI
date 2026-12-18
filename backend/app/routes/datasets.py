import io
from typing import List
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import Dataset, DatasetColumn
from app.schemas.schemas import DatasetDetailOut, DatasetOut
from app.services.dataset_service import (
    dataframe_preview,
    get_dataset_bytes,
    load_dataframe,
    save_uploaded_dataset,
)
from app.services.storage_service import storage_service

router = APIRouter(prefix="/datasets", tags=["Datasets"])


@router.get("", response_model=List[DatasetOut])
def list_datasets(workspace_id: int = 1, db: Session = Depends(get_db)):
    return (
        db.query(Dataset)
        .filter(Dataset.workspace_id == workspace_id)
        .order_by(Dataset.is_demo.asc(), Dataset.created_at.desc())
        .all()
    )


@router.post("/upload", response_model=DatasetOut)
async def upload_dataset(
    workspace_id: int = Form(1),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    return await save_uploaded_dataset(db=db, workspace_id=workspace_id, file=file)


@router.get("/{dataset_id}", response_model=DatasetDetailOut)
def get_dataset(dataset_id: int, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    return ds


@router.get("/{dataset_id}/preview")
def preview_dataset(dataset_id: int, limit: int = 20, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    df = load_dataframe(ds)
    cols = db.query(DatasetColumn).filter(DatasetColumn.dataset_id == ds.id).all()
    return {
        "dataset_id": ds.id,
        "name": ds.name,
        "row_count": ds.row_count,
        "column_count": ds.column_count,
        "columns": [
            {
                "column_name": c.column_name,
                "data_type": c.data_type,
                "null_count": c.null_count,
                "unique_count": c.unique_count,
            }
            for c in cols
        ],
        "rows": dataframe_preview(df, limit=min(max(limit, 1), 100)),
    }


@router.get("/{dataset_id}/download")
def download_dataset(dataset_id: int, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    raw = get_dataset_bytes(ds)
    media_type = "text/csv" if ds.file_format == "csv" else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return StreamingResponse(
        io.BytesIO(raw),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{ds.original_filename}"'},
    )


@router.delete("/{dataset_id}")
def delete_dataset(dataset_id: int, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    if not ds.is_demo:
        storage_service.delete_object(
            getattr(ds, "storage_backend", "local") or "local",
            getattr(ds, "storage_key", None),
            ds.file_path,
        )
    db.delete(ds)
    db.commit()
    return {"status": "deleted", "dataset_id": dataset_id}
