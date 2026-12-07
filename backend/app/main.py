from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.trustedhost import TrustedHostMiddleware

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.logging import setup_logging
from app.db.session import get_engine
from app.middleware.cors import setup_cors
from app.middleware.rate_limit import setup_rate_limiting


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    engine = get_engine()
    yield
    await engine.dispose()


app = FastAPI(
    title=settings.APP_NAME,
    description="Collaborative data science platform. Upload datasets, run automated analysis, train ML models, and make predictions — all in a team workspace with role-based access control.",
    version=settings.VERSION,
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
    lifespan=lifespan,
    contact={"name": "Graphifai Team", "url": "https://graphifai.dev"},
)

setup_cors(app)
setup_rate_limiting(app)

app.include_router(api_router, prefix=settings.API_V1_PREFIX)


@app.get("/health")
async def health_check():
    import sqlalchemy
    from app.db.session import get_db
    try:
        async for session in get_db():
            await session.execute(sqlalchemy.text("SELECT 1"))
            db_ok = True
            break
    except Exception:
        db_ok = False

    return {
        "status": "healthy" if db_ok else "degraded",
        "version": settings.VERSION,
        "environment": settings.ENVIRONMENT,
        "database": "connected" if db_ok else "disconnected",
        "llm_configured": bool(settings.LLM_API_KEY),
        "s3_configured": bool(settings.S3_ACCESS_KEY and settings.S3_SECRET_KEY),
    }
