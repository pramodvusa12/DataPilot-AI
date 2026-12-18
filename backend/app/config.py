
import os
from functools import lru_cache
from pathlib import Path
from typing import List

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    """Application settings loaded from environment variables."""

    APP_NAME: str = "DataPilot AI"
    APP_VERSION: str = "1.0.0"

    # Database is optional. No automatic MySQL localhost fallback.
    DATABASE_URL: str | None = (
        os.getenv("DATABASE_URL", "").strip() or None
    )

    # Storage paths & TiDB chunked LONGBLOB configuration
    STORAGE_DIR: Path = BASE_DIR / "storage"
    UPLOAD_DIR: Path = STORAGE_DIR / "uploads"
    CLEANED_DIR: Path = STORAGE_DIR / "cleaned"
    REPORTS_DIR: Path = STORAGE_DIR / "reports"
    SAMPLE_DIR: Path = STORAGE_DIR / "samples"
    DB_CHUNK_SIZE_BYTES: int = int(os.getenv("DB_CHUNK_SIZE_BYTES", str(4 * 1024 * 1024)))

    # Security and upload limits
    MAX_UPLOAD_MB: int = int(os.getenv("MAX_UPLOAD_MB", "100"))
    MAX_UPLOAD_BYTES: int = MAX_UPLOAD_MB * 1024 * 1024

    ALLOWED_EXTENSIONS = {".csv", ".xlsx", ".xls"}

    CORS_ORIGINS: List[str] = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173",
        ).split(",")
        if origin.strip()
    ]

    RATE_LIMIT_PER_MINUTE: int = int(
        os.getenv("RATE_LIMIT_PER_MINUTE", "120")
    )

    # LLM configuration
    LLM_PROVIDER: str = os.getenv("LLM_PROVIDER", "auto").lower()
    LLM_MODEL: str = os.getenv("LLM_MODEL", "")
    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "")
    GEMINI_API_KEY: str = os.getenv(
        "GEMINI_API_KEY",
        os.getenv("GOOGLE_API_KEY", ""),
    )

    def ensure_directories(self) -> None:
        for path in (
            self.STORAGE_DIR,
            self.UPLOAD_DIR,
            self.CLEANED_DIR,
            self.REPORTS_DIR,
            self.SAMPLE_DIR,
        ):
            path.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_directories()
    return settings
