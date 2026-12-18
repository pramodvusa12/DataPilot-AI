import logging
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.services.llm_service import llm_service

# --------------------------------------------------
# LOGGING
# --------------------------------------------------

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)

logger = logging.getLogger("datapilot.main")
settings = get_settings()

_rate_buckets: dict[str, deque] = defaultdict(deque)


# --------------------------------------------------
# DATABASE CONFIGURATION
# --------------------------------------------------

def is_database_configured() -> bool:
    database_url = getattr(settings, "DATABASE_URL", None)
    return bool(database_url and str(database_url).strip())


# --------------------------------------------------
# CORS CONFIGURATION
# --------------------------------------------------

configured_origins = getattr(settings, "CORS_ORIGINS", [])

cors_origins = {
    origin.strip().rstrip("/")
    for origin in configured_origins
    if origin and origin.strip() and origin.strip() != "*"
}

# Production Vercel frontend
cors_origins.add("https://data-pilot-ai-green.vercel.app")

# Local development frontends
cors_origins.add("http://localhost:5173")
cors_origins.add("http://127.0.0.1:5173")

logger.info("Allowed CORS origins: %s", sorted(cors_origins))


# --------------------------------------------------
# APPLICATION STARTUP
# --------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting DataPilot AI backend...")
    logger.info("Registered routes: %s", len(app.routes))

    if is_database_configured():
        try:
            from app.migrations import run_migrations

            db_ok = run_migrations()

            if db_ok:
                from app.database import SessionLocal
                from app.services.seed_service import (
                    ensure_default_workspace_and_samples,
                )

                db = SessionLocal()
                try:
                    ensure_default_workspace_and_samples(db)
                finally:
                    db.close()
            else:
                logger.warning("Database unavailable. Continuing startup.")

        except Exception:
            logger.exception("Database initialization failed.")
    else:
        logger.info("Running in database-free mode.")

    logger.info("DataPilot AI backend startup complete.")

    yield

    logger.info("DataPilot AI backend shutting down.")


# --------------------------------------------------
# FASTAPI APPLICATION
# --------------------------------------------------

app = FastAPI(
    title="DataPilot AI - Multi-Agent AI Data Analyst Platform",
    description="Authentication-free multi-agent AI Data Analyst API.",
    version=settings.APP_VERSION,
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)


# --------------------------------------------------
# MIDDLEWARE (Register rate-limiter before CORSMiddleware so CORS wraps ALL responses)
# --------------------------------------------------

@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if request.method != "OPTIONS" and request.url.path.startswith("/api/"):
        client_ip = request.client.host if request.client else "local"
        now = time.time()
        bucket = _rate_buckets[client_ip]

        while bucket and now - bucket[0] > 60:
            bucket.popleft()

        if len(bucket) >= settings.RATE_LIMIT_PER_MINUTE:
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Retry shortly."},
            )

        bucket.append(now)

    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(cors_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Authorization"],
)


# --------------------------------------------------
# GLOBAL EXCEPTION HANDLER
# --------------------------------------------------

@app.exception_handler(Exception)
async def safe_exception_handler(
    request: Request,
    exc: Exception,
):
    logger.exception(
        "Backend error on %s %s",
        request.method,
        request.url.path,
    )

    return JSONResponse(
        status_code=500,
        content={
            "detail": "Internal server error while processing your request."
        },
    )


# --------------------------------------------------
# ROOT ENDPOINT
# --------------------------------------------------

@app.get("/", tags=["System"])
async def root():
    return {
        "message": "DataPilot AI Backend is running",
        "status": "healthy",
        "service": "DataPilot AI",
        "version": settings.APP_VERSION,
        "docs": "/docs",
        "redoc": "/redoc",
        "health": "/api/health",
        "database_mode": (
            "configured" if is_database_configured()
            else "database-free"
        ),
    }


# --------------------------------------------------
# HEALTH CHECK
# --------------------------------------------------

@app.get("/api/health", tags=["System"])
async def health_check():
    database_configured = is_database_configured()
    database_connected = False

    if database_configured:
        try:
            from app.database import check_db_health
            database_connected = check_db_health()
        except Exception:
            logger.exception("Database health check failed.")

    try:
        llm_stat = llm_service.get_status()
    except Exception:
        logger.exception("LLM status check failed.")
        llm_stat = {
            "mode": "unavailable",
            "llm_provider": "unavailable",
        }

    return {
        "status": (
            "healthy"
            if not database_configured or database_connected
            else "degraded"
        ),
        "service": "DataPilot AI",
        "database_connected": database_connected,
        "database_mode": (
            "configured" if database_configured
            else "database-free"
        ),
        "llm_mode": llm_stat.get("mode", "unknown"),
        "llm_provider": llm_stat.get("llm_provider", "unknown"),
        "version": settings.APP_VERSION,
    }


# --------------------------------------------------
# API ROUTERS
# --------------------------------------------------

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

app.include_router(workspace.router, prefix="/api")
app.include_router(datasets.router, prefix="/api")
app.include_router(cleaning.router, prefix="/api")
app.include_router(sql.router, prefix="/api")
app.include_router(visualization.router, prefix="/api")
app.include_router(reports.router, prefix="/api")
app.include_router(agents.router, prefix="/api")
app.include_router(analysis.router, prefix="/api")

logger.info("DataPilot AI routes registered successfully.")
