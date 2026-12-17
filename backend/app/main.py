import logging
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.database import SessionLocal, check_db_health
from app.migrations import run_migrations
from app.routes import (
    agents,
    analysis,
    cleaning,
    datasets,
    reports,
    sql,
    visualization,
    workspace,
)
from app.services.llm_service import llm_service
from app.services.seed_service import ensure_default_workspace_and_samples

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("datapilot.main")
settings = get_settings()

# Sliding-window rate limiter store (IP -> timestamps)
_rate_buckets: dict[str, deque] = defaultdict(deque)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db_ok = run_migrations()
    if db_ok:
        db = SessionLocal()
        try:
            ensure_default_workspace_and_samples(db)
        finally:
            db.close()
    else:
        logger.warning("Database could not be initialized on startup. Verify MySQL credentials in backend/.env.")
    yield


app = FastAPI(
    title="DataPilot AI — Multi-Agent AI Data Analyst Platform",
    description="Authentication-free local enterprise analytics API powered by FastAPI, MySQL, Pandas, ReportLab, and LangChain.",
    version=settings.APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if request.url.path.startswith("/api/"):
        client_ip = request.client.host if request.client else "local"
        now = time.time()
        bucket = _rate_buckets[client_ip]
        while bucket and now - bucket[0] > 60.0:
            bucket.popleft()
        if len(bucket) >= settings.RATE_LIMIT_PER_MINUTE:
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please retry shortly."},
            )
        bucket.append(now)
    return await call_next(request)


@app.exception_handler(Exception)
async def safe_exception_handler(_request: Request, exc: Exception):
    logger.exception("Unhandled backend error: %s", exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error while processing your request."},
    )


@app.get("/api/health", tags=["System"])
def health_check():
    db_connected = check_db_health()
    llm_stat = llm_service.get_status()
    return {
        "status": "ok" if db_connected else "degraded",
        "database_connected": db_connected,
        "llm_mode": llm_stat["mode"],
        "llm_provider": llm_stat["llm_provider"],
        "version": settings.APP_VERSION,
    }


app.include_router(workspace.router, prefix="/api")
app.include_router(datasets.router, prefix="/api")
app.include_router(cleaning.router, prefix="/api")
app.include_router(sql.router, prefix="/api")
app.include_router(visualization.router, prefix="/api")
app.include_router(reports.router, prefix="/api")
app.include_router(agents.router, prefix="/api")
app.include_router(analysis.router, prefix="/api")
