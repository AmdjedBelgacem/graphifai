from __future__ import annotations

from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ──
    APP_NAME: str = "Graphifai"
    VERSION: str = "1.3.0"
    ENVIRONMENT: str = Field(default="development")
    DEBUG: bool = Field(default=False)
    LOG_LEVEL: str = Field(default="INFO")
    LOG_FORMAT: str = Field(default="text")
    SENTRY_DSN: str = Field(default="")
    BASE_DIR: Path = Path(__file__).resolve().parent.parent.parent

    @field_validator("DEBUG", mode="before")
    @classmethod
    def parse_debug(cls, v: str | bool) -> bool:
        if isinstance(v, str):
            return v.lower() in ("true", "1", "yes")
        return v

    # ── Database ──
    DATABASE_URL: str = Field(
        default="postgresql+asyncpg://graphifai:changeme@localhost:5432/graphifai"
    )
    DATABASE_URL_SYNC: str = Field(
        default="postgresql://graphifai:changeme@localhost:5432/graphifai"
    )
    DB_PASSWORD: str = Field(default="changeme")
    DB_POOL_SIZE: int = Field(default=20)
    DB_MAX_OVERFLOW: int = Field(default=10)
    DB_ECHO: bool = Field(default=False)

    # ── Auth ──
    JWT_SECRET: str = Field(default="super-secret-key-change-in-production")
    JWT_ALGORITHM: str = Field(default="HS256")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=15)
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=7)
    PASSWORD_BCRYPT_ROUNDS: int = Field(default=12)

    # ── Redis ──
    REDIS_URL: str = Field(default="redis://:redispass@localhost:6379/0")
    REDIS_PASSWORD: str = Field(default="redispass")

    # ── Celery ──
    CELERY_BROKER_URL: str = Field(default="redis://:redispass@localhost:6379/1")
    CELERY_RESULT_BACKEND: str = Field(default="redis://:redispass@localhost:6379/2")
    CELERY_WORKER_CONCURRENCY: int = Field(default=4)
    TRAINING_PROGRESS_TIMEOUT: int = Field(default=3600, description="SSE streaming timeout in seconds")

    # ── Object Storage ──
    S3_ENDPOINT: str = Field(default="http://localhost:9000")
    S3_ACCESS_KEY: str = Field(default="minioadmin")
    S3_SECRET_KEY: str = Field(default="minioadmin")
    S3_BUCKET: str = Field(default="graphifai")
    S3_REGION: str = Field(default="us-east-1")
    S3_SECURE: bool = Field(default=False)
    MAX_UPLOAD_SIZE: int = Field(default=500 * 1024 * 1024)  # 500MB

    # ── LLM (global defaults — users can override per-account) ──
    LLM_API_KEY: str = Field(default="")
    LLM_BASE_URL: str = Field(default="https://integrate.api.nvidia.com/v1")
    LLM_MODEL: str = Field(default="nvidia/nemotron-3.5-bolt-e4b")
    LLM_MAX_TOKENS: int = Field(default=4096)
    LLM_TEMPERATURE: float = Field(default=0.3)

    # ── Email / SMTP ──
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = "noreply@graphifai.com"
    SMTP_USE_TLS: bool = True
    EMAIL_ENABLED: bool = False
    # Public URL of the Next.js app; email links (verify, reset) point here.
    FRONTEND_URL: str = Field(default="http://localhost:3000")

    # ── Langfuse (LLM observability) ──
    LANGFUSE_PUBLIC_KEY: str = Field(default="")
    LANGFUSE_SECRET_KEY: str = Field(default="")
    LANGFUSE_HOST: str = Field(default="https://cloud.langfuse.com")

    # ── MLflow ──
    MLFLOW_TRACKING_URI: str = Field(default="http://localhost:5000")
    MLFLOW_S3_ENDPOINT_URL: str = Field(default="http://localhost:9000")
    MLFLOW_DATA_DIR: str = Field(default=".")

    # ── CORS ──
    API_V1_PREFIX: str = "/api/v1"
    CORS_ORIGINS: list[str] = Field(default=["http://localhost:3000", "http://localhost:3200", "http://localhost:8000"])

    # ── Rate Limiting ──
    RATE_LIMIT_ENABLED: bool = Field(default=True)
    RATE_LIMIT_DEFAULT: str = Field(default="100/minute")

    # ── File Validation ──
    ALLOWED_EXTENSIONS: set[str] = Field(
        default={".csv", ".parquet", ".xlsx", ".xls", ".json", ".md", ".txt"}
    )
    ALLOWED_MIMETYPES: set[str] = Field(
        default={
            "text/csv",
            "application/x-parquet",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.ms-excel",
            "application/json",
            "text/markdown",
            "text/plain",
        }
    )

    # ── Hosted test deployment (Vercel + Supabase) ──────────────────────────────────────────────
    # Everything above is the local Docker setup and stays the default. On Vercel (which sets
    # VERCEL=1 in every function and build) the app switches by itself: jobs go to a Vercel Queue
    # instead of Celery, files to Supabase Storage instead of MinIO, the database is Supabase's
    # Postgres, and each job must finish inside one function call (see JOB_TIME_LIMIT).
    VERCEL: bool = Field(default=False)
    POSTGRES_URL: str = Field(default="")  # injected by the Supabase integration (pooled)
    POSTGRES_URL_NON_POOLING: str = Field(default="")
    SUPABASE_URL: str = Field(default="")
    SUPABASE_SERVICE_ROLE_KEY: str = Field(default="")
    SUPABASE_BUCKET: str = Field(default="graphifai")
    SUPABASE_MAX_UPLOAD_MB: int = Field(default=50)  # the free plan's per-file limit
    JOB_TIME_LIMIT: int = Field(default=270)  # seconds; Vercel Hobby stops a function at 300
    # Comma-separated emails (or @domain) allowed to sign up on the hosted deployment; people
    # invited to a workspace may always register. Empty = only invitations.
    ALLOWED_SIGNUP_EMAILS: str = Field(default="")

    @field_validator("VERCEL", mode="before")
    @classmethod
    def parse_vercel(cls, v: str | bool) -> bool:
        if isinstance(v, str):
            return v.strip().lower() in ("1", "true", "yes")
        return bool(v)

    @property
    def hosted(self) -> bool:
        """True on the Vercel + Supabase deployment."""
        return self.VERCEL

    @property
    def job_time_limit(self) -> int | None:
        """Seconds a whole background job may take, or None (local Celery: its own limits)."""
        return self.JOB_TIME_LIMIT if self.hosted else None

    # What a job may ask for on the hosted deployment: the search budget plus loading, cross-
    # validation, the final fit and saving must stay inside JOB_TIME_LIMIT. Larger requests are
    # lowered to these (not refused), and GET /platform tells the pages.
    HOSTED_TRAIN_BUDGET: int = Field(default=120)
    HOSTED_COMPETITION_BUDGET: int = Field(default=150)
    HOSTED_COMPETITION_FOLDS: int = Field(default=5)

    def capped_train_budget(self, seconds: int) -> int:
        return min(seconds, self.HOSTED_TRAIN_BUDGET) if self.hosted else seconds

    def capped_competition(self, time_budget: int, folds: int) -> tuple[int, int]:
        if not self.hosted:
            return time_budget, folds
        return min(time_budget, self.HOSTED_COMPETITION_BUDGET), min(folds, self.HOSTED_COMPETITION_FOLDS)

    def model_post_init(self, __context) -> None:
        if not self.hosted:
            return
        web = self.FRONTEND_URL.rstrip("/")
        if web and web not in self.CORS_ORIGINS:
            self.CORS_ORIGINS = [*self.CORS_ORIGINS, web]  # the web project calls the API from its own origin
        if self.POSTGRES_URL:
            self.DATABASE_URL = asyncpg_url(self.POSTGRES_URL)
            self.DATABASE_URL_SYNC = sync_url(self.POSTGRES_URL_NON_POOLING or self.POSTGRES_URL)
        if self.JWT_SECRET in ("", "super-secret-key-change-in-production") or len(self.JWT_SECRET) < 32:
            raise RuntimeError("JWT_SECRET must be set to a random value of at least 32 characters on the hosted "
                               "deployment (it signs logins and seals saved API keys).")


def _split_url(url: str):
    from urllib.parse import parse_qsl, urlsplit

    parts = urlsplit(url)
    return parts, dict(parse_qsl(parts.query))


def asyncpg_url(url: str) -> str:
    """A Postgres URL as given by Supabase (postgres://…?sslmode=require&supa=…) rebuilt for
    SQLAlchemy + asyncpg: asyncpg rejects libpq-only query options, so only ssl is kept."""
    from urllib.parse import urlencode, urlunsplit

    parts, query = _split_url(url)
    ssl = query.get("sslmode", "require")
    keep = {"ssl": "require" if ssl in ("require", "verify-ca", "verify-full", "prefer") else ssl}
    return urlunsplit(("postgresql+asyncpg", parts.netloc, parts.path, urlencode(keep), ""))


def sync_url(url: str) -> str:
    """The same URL for psycopg2 (Alembic): every libpq option it understands is kept."""
    from urllib.parse import urlencode, urlunsplit

    parts, query = _split_url(url)
    keep = {k: v for k, v in query.items() if k in ("sslmode", "connect_timeout", "application_name")}
    keep.setdefault("sslmode", "require")
    return urlunsplit(("postgresql", parts.netloc, parts.path, urlencode(keep), ""))


settings = Settings()
