import logging
import os
from pathlib import Path
from typing import Optional

from fastapi import HTTPException

from app.config import get_settings

logger = logging.getLogger("datapilot.storage")


class StorageService:
    """
    Unified persistence layer for dataset files.
    - Local development: stores files under backend/storage/ with relative storage keys.
    - Production (Render): requires S3-compatible object storage (Cloudflare R2 or Amazon S3)
      and never silently falls back to ephemeral container disk when credentials are missing.
    """

    def __init__(self) -> None:
        self._s3_client = None

    @staticmethod
    def _is_s3_configured() -> bool:
        settings = get_settings()
        return bool(
            settings.S3_BUCKET
            and settings.S3_ACCESS_KEY_ID
            and settings.S3_SECRET_ACCESS_KEY
        )

    @staticmethod
    def _is_production_runtime() -> bool:
        settings = get_settings()
        return (
            settings.IS_PRODUCTION
            or os.getenv("RENDER", "").lower() == "true"
            or os.getenv("ENV", "").lower() == "production"
        )

    def resolve_write_backend(self, is_demo: bool = False) -> str:
        """
        Determine which storage backend to use for saving a dataset file.
        Demo samples can be regenerated on disk, whereas user uploads/cleaned files
        in production MUST use persistent object storage.
        """
        settings = get_settings()
        pref = (os.getenv("STORAGE_BACKEND", settings.STORAGE_BACKEND) or "auto").strip().lower()

        if pref == "local":
            if self._is_production_runtime() and not is_demo:
                raise HTTPException(
                    status_code=503,
                    detail=(
                        "Ephemeral local storage is disabled in production. "
                        "Configure S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY "
                        "(plus S3_ENDPOINT_URL for Cloudflare R2) to persist uploaded datasets."
                    ),
                )
            return "local"

        if pref == "s3":
            if not self._is_s3_configured():
                raise HTTPException(
                    status_code=503,
                    detail=(
                        "Persistent object storage (S3/R2) is selected but credentials are missing. "
                        "Set S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY in backend environment variables."
                    ),
                )
            return "s3"

        # auto mode
        if self._is_s3_configured():
            return "s3"

        if self._is_production_runtime() and not is_demo:
            raise HTTPException(
                status_code=503,
                detail=(
                    "Persistent object storage (Cloudflare R2 or Amazon S3) is not configured on Render. "
                    "Set S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, and S3_ENDPOINT_URL (for R2) "
                    "in Render environment variables so uploaded datasets persist across restarts."
                ),
            )

        return "local"

    def _get_s3_client(self):
        if self._s3_client is not None:
            return self._s3_client
        import boto3
        from botocore.config import Config

        settings = get_settings()
        kwargs = {
            "service_name": "s3",
            "aws_access_key_id": settings.S3_ACCESS_KEY_ID,
            "aws_secret_access_key": settings.S3_SECRET_ACCESS_KEY,
            "region_name": settings.S3_REGION or "auto",
            "config": Config(signature_version="s3v4"),
        }
        if settings.S3_ENDPOINT_URL:
            kwargs["endpoint_url"] = settings.S3_ENDPOINT_URL
        self._s3_client = boto3.client(**kwargs)
        return self._s3_client

    @staticmethod
    def resolve_local_path(storage_key_or_path: str) -> Path:
        settings = get_settings()
        storage_root = settings.STORAGE_DIR.resolve()
        raw = Path(storage_key_or_path)
        candidate = (storage_root / raw).resolve() if not raw.is_absolute() else raw.resolve()

        if not str(candidate).startswith(str(storage_root)):
            raise HTTPException(status_code=403, detail="Access outside workspace storage is forbidden.")
        return candidate

    def save_bytes(self, storage_key: str, data: bytes, backend: str, content_type: str = "application/octet-stream") -> str:
        """
        Save file bytes to the target backend and verify existence before returning.
        Returns the canonical file_path / storage reference.
        """
        clean_key = storage_key.lstrip("/").replace("\\", "/")
        if backend == "s3":
            settings = get_settings()
            client = self._get_s3_client()
            client.put_object(
                Bucket=settings.S3_BUCKET,
                Key=clean_key,
                Body=data,
                ContentType=content_type,
            )
            # Verify object exists in bucket before metadata commit
            client.head_object(Bucket=settings.S3_BUCKET, Key=clean_key)
            return f"s3://{settings.S3_BUCKET}/{clean_key}"

        dest_path = self.resolve_local_path(clean_key)
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        dest_path.write_bytes(data)
        if not dest_path.exists() or dest_path.stat().st_size != len(data):
            raise HTTPException(status_code=500, detail="Failed to verify saved dataset file on disk.")
        return str(dest_path)

    def read_bytes(
        self,
        storage_backend: str,
        storage_key: Optional[str],
        file_path: str,
        dataset_name: str = "dataset",
        is_demo: bool = False,
    ) -> bytes:
        if storage_backend == "s3":
            if not self._is_s3_configured():
                raise HTTPException(
                    status_code=503,
                    detail="S3/R2 object storage credentials are not configured to read this dataset.",
                )
            key = (storage_key or "").lstrip("/")
            if not key and file_path.startswith("s3://"):
                key = file_path.split("/", 3)[3] if len(file_path.split("/", 3)) == 4 else ""
            settings = get_settings()
            client = self._get_s3_client()
            try:
                resp = client.get_object(Bucket=settings.S3_BUCKET, Key=key)
                return resp["Body"].read()
            except Exception as exc:
                logger.warning("Missing S3 object %s: %s", key, exc)
                raise HTTPException(
                    status_code=404,
                    detail=f"Dataset file '{dataset_name}' was not found in persistent object storage. Please re-upload it.",
                )

        # Local backend lookup: try storage_key first, then file_path, then sample fallback if demo
        settings = get_settings()
        candidates = []
        if storage_key:
            candidates.append(self.resolve_local_path(storage_key))
        if file_path and not file_path.startswith("s3://"):
            candidates.append(self.resolve_local_path(file_path))
        if is_demo:
            candidates.append((settings.SAMPLE_DIR / Path(file_path).name).resolve())

        for path in candidates:
            if path.exists() and path.is_file():
                return path.read_bytes()

        raise HTTPException(
            status_code=404,
            detail=(
                f"Dataset file '{dataset_name}' is missing from server storage "
                "(likely cleared by an ephemeral container restart). Please re-upload this dataset."
            ),
        )

    def delete_object(self, storage_backend: str, storage_key: Optional[str], file_path: str) -> None:
        if storage_backend == "s3":
            if not self._is_s3_configured():
                return
            key = (storage_key or "").lstrip("/")
            if not key and file_path.startswith("s3://"):
                key = file_path.split("/", 3)[3] if len(file_path.split("/", 3)) == 4 else ""
            if key:
                try:
                    settings = get_settings()
                    self._get_s3_client().delete_object(Bucket=settings.S3_BUCKET, Key=key)
                except Exception as exc:
                    logger.warning("Failed to delete S3 object %s: %s", key, exc)
            return

        for ref in filter(None, [storage_key, file_path]):
            if ref.startswith("s3://"):
                continue
            try:
                p = self.resolve_local_path(ref)
                if p.exists():
                    p.unlink(missing_ok=True)
            except HTTPException:
                pass


storage_service = StorageService()
