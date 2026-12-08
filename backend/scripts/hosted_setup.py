"""Prepare Supabase for the hosted deployment; Vercel runs this in the API project's build.

The build runs it with `uv run --with-requirements setup-requirements.txt` (deploy/vercel/api): the build command runs before
Vercel installs the API's packages, and this needs only the database and settings ones.

1. Database schema. The Alembic history can't build a database from empty (the tests use
   ``create_all`` too), so an empty database gets ``create_all`` + ``alembic stamp head``; one that
   already has ``alembic_version`` gets ``alembic upgrade head``.
2. Row Level Security on every table in ``public``, with no policies. Supabase publishes that
   schema through its Data API to anyone holding the project's public (anon) key; with RLS on and
   no policy, that API sees nothing. The app connects as the database owner, which RLS doesn't
   restrict.
3. The private storage bucket.

Does nothing outside the hosted build (VERCEL unset), so it is safe to run locally.
Prints host names only, never a password or key.
"""
from __future__ import annotations

import sys
from pathlib import Path
from urllib.parse import urlsplit

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))


def migration_url(settings) -> str:
    """Session-mode URL for DDL: Supabase's pooler serves session mode on port 5432 of the same
    host as the transaction-mode URL (6543), over IPv4 (the direct db.<ref> host may be IPv6 only)."""
    from app.core.config import sync_url

    url = sync_url(settings.POSTGRES_URL)
    parts = urlsplit(url)
    if parts.hostname and parts.hostname.endswith("pooler.supabase.com") and parts.port == 6543:
        url = url.replace(f"{parts.hostname}:6543", f"{parts.hostname}:5432", 1)
    return url


def schema(url: str) -> None:
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine, inspect, pool, text

    import app.models  # noqa: F401  (every table on Base.metadata)
    from app.db.base import Base

    engine = create_engine(url, poolclass=pool.NullPool)
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "app" / "alembic"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    if "alembic_version" in inspect(engine).get_table_names():
        print("Database: upgrading to the latest schema")
        command.upgrade(cfg, "head")
    else:
        print("Database: empty, creating every table")
        Base.metadata.create_all(engine)
        command.stamp(cfg, "head")
    with engine.begin() as conn:
        tables = [r[0] for r in conn.execute(text("select tablename from pg_tables where schemaname = 'public'"))]
        for table in tables:
            conn.execute(text(f'alter table public."{table}" enable row level security'))
    print(f"Database: row level security on for {len(tables)} tables")
    engine.dispose()


def bucket(settings) -> None:
    """Create the private bucket (the same request as SupabaseStorage.ensure_bucket, without
    importing app.services, which needs the API's whole install)."""
    import httpx

    base = settings.SUPABASE_URL.rstrip("/") + "/storage/v1"
    key = settings.SUPABASE_SERVICE_ROLE_KEY
    headers = {"Authorization": f"Bearer {key}", "apikey": key}
    with httpx.Client(headers=headers, timeout=30) as c:
        if c.get(f"{base}/bucket/{settings.SUPABASE_BUCKET}").status_code == 200:
            return
        r = c.post(f"{base}/bucket", json={"id": settings.SUPABASE_BUCKET, "name": settings.SUPABASE_BUCKET, "public": False,
                                           "file_size_limit": settings.SUPABASE_MAX_UPLOAD_MB * 1024 * 1024})
        if r.status_code not in (200, 201) and "already exists" not in r.text.lower():
            raise RuntimeError(f"Could not create the storage bucket: {r.status_code} {r.text[:200]}")


def main() -> int:
    from app.core.config import settings

    if not settings.hosted:
        print("hosted_setup: not a hosted build (VERCEL unset), nothing to do")
        return 0
    if not settings.POSTGRES_URL:
        print("hosted_setup: POSTGRES_URL is missing: connect the Supabase integration to this project", file=sys.stderr)
        return 1
    url = migration_url(settings)
    print(f"Database host: {urlsplit(url).hostname}:{urlsplit(url).port}")
    schema(url)
    bucket(settings)
    print(f"Storage: bucket '{settings.SUPABASE_BUCKET}' ready (private)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
