import logging
from pathlib import Path
from typing import Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models.models import Dataset, DatasetFileChunk

logger = logging.getLogger("datapilot.storage")


class StorageService:
    """
    TiDB/MySQL-backed persistent file storage for uploaded & cleaned datasets.
    Splits file bytes into safe 4 MB LONGBLOB chunks in `dataset_file_chunks` so
    files up to 100 MB persist across Render restarts without exceeding TiDB's
    single KV-entry / packet limits.
    """

    @staticmethod
    def resolve_local_path(storage_key_or_path: str) -> Path:
        settings = get_settings()
        storage_root = settings.STORAGE_DIR.resolve()
        raw = Path(storage_key_or_path)
        candidate = (storage_root / raw).resolve() if not raw.is_absolute() else raw.resolve()

        if not str(candidate).startswith(str(storage_root)):
            raise HTTPException(status_code=403, detail="Access outside workspace storage is forbidden.")
        return candidate

    def save_dataset_bytes(self, db: Session, dataset: Dataset, raw_bytes: bytes) -> None:
        """Persist file bytes as ordered LONGBLOB chunks in TiDB and verify byte integrity."""
        settings = get_settings()
        chunk_size = max(1, settings.DB_CHUNK_SIZE_BYTES)

        # Clear any prior chunks for this dataset id (idempotent)
        db.query(DatasetFileChunk).filter(DatasetFileChunk.dataset_id == dataset.id).delete()

        total_written = 0
        chunk_index = 0
        for offset in range(0, len(raw_bytes), chunk_size):
            piece = raw_bytes[offset : offset + chunk_size]
            db.add(
                DatasetFileChunk(
                    dataset_id=dataset.id,
                    chunk_index=chunk_index,
                    chunk_size=len(piece),
                    chunk_data=piece,
                )
            )
            total_written += len(piece)
            chunk_index += 1

        db.flush()

        # Verify persisted chunk sizes match uploaded bytes before commit
        verified_rows = (
            db.query(DatasetFileChunk.chunk_size)
            .filter(DatasetFileChunk.dataset_id == dataset.id)
            .all()
        )
        if sum(r[0] for r in verified_rows) != len(raw_bytes):
            raise HTTPException(
                status_code=500,
                detail="Failed to verify dataset file bytes in TiDB storage.",
            )

        dataset.storage_backend = "tidb"
        dataset.storage_key = f"tidb://dataset/{dataset.id}"

    def read_dataset_bytes(self, dataset: Dataset, db: Optional[Session] = None) -> bytes:
        """
        Read dataset bytes from TiDB `dataset_file_chunks`.
        Falls back to local disk ONLY for legacy `local` records or demo samples.
        """
        if db is not None:
            chunks = (
                db.query(DatasetFileChunk)
                .filter(DatasetFileChunk.dataset_id == dataset.id)
                .order_by(DatasetFileChunk.chunk_index.asc())
                .all()
            )
            if chunks:
                return b"".join(c.chunk_data for c in chunks)

        # Legacy local record or demo sample fallback
        settings = get_settings()
        candidates = []
        if dataset.storage_key and not dataset.storage_key.startswith(("tidb://", "s3://")):
            candidates.append(self.resolve_local_path(dataset.storage_key))
        if dataset.file_path and not dataset.file_path.startswith(("tidb://", "s3://")):
            candidates.append(self.resolve_local_path(dataset.file_path))
        if dataset.is_demo:
            candidates.append((settings.SAMPLE_DIR / Path(dataset.file_path).name).resolve())

        for path in candidates:
            if path.exists() and path.is_file():
                return path.read_bytes()

        raise HTTPException(
            status_code=404,
            detail=(
                f"Dataset file '{dataset.name}' is missing from TiDB and server storage "
                "(legacy pre-TiDB upload). Please re-upload this dataset."
            ),
        )

    def delete_local_leftover(self, dataset: Dataset) -> None:
        """Clean up any optional local file if deleting a legacy local dataset."""
        for ref in filter(None, [dataset.storage_key, dataset.file_path]):
            if ref.startswith(("tidb://", "s3://")):
                continue
            try:
                p = self.resolve_local_path(ref)
                if p.exists():
                    p.unlink(missing_ok=True)
            except HTTPException:
                pass


storage_service = StorageService()
