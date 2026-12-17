from typing import List
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import Dataset, DatasetColumn
from app.schemas.schemas import DatasetDetailOut, DatasetOut
from app.services.dataset_service import (
    dataframe_preview,
    ensure_safe_storage_path,
    load_dataframe,
    save_uploaded_dataset,
)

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
    df = load_dataframe(ds.file_path)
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
    safe_path = ensure_safe_storage_path(ds.file_path)
    return FileResponse(path=safe_path, filename=ds.original_filename)


@router.delete("/{dataset_id}")
def delete_dataset(dataset_id: int, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    # Do not delete shared demo file on disk if other demo records might use it, only delete uploaded/cleaned files
    if not ds.is_demo:
        try:
            safe_path = ensure_safe_storage_path(ds.file_path)
            safe_path.unlink(missing_ok=True)
        except HTTPException:
            pass
    db.delete(ds)
    db.commit()
    return {"status": "deleted", "dataset_id": dataset_id}
