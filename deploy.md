# Deployment Guide

## Overview

Graphifai can be deployed to multiple cloud platforms. This guide covers a free hosted test deployment on Vercel + Supabase, then Railway, Render, and Fly.io.

**Recommended:** Railway (zero-config deploys, built-in PostgreSQL/Redis, generous free tier).

---

## Hosted test deployment: Vercel + Supabase (free plans)

For a small group of testers. Nothing runs while nobody uses it: every part scales to zero.
Local development and Docker are unchanged; the app switches by itself when `VERCEL=1` (Vercel
sets it in every build and function).

| Part | Local / Docker | Hosted |
|------|----------------|--------|
| Web | `pnpm dev` | Vercel project `graphifai-web` (from `frontend/`) |
| API | uvicorn | Vercel project `graphifai-api` (Python function, `app/main.py`) |
| Jobs | Celery + Redis | Vercel Queue topic `graphifai-jobs` → `app/vercel_worker.py` (queue-triggered function) |
| Database | Postgres 18 | Supabase Postgres (transaction pooler, no client pool, no statement cache) |
| Files | MinIO | Supabase Storage, private bucket `graphifai` (REST, service-role key) |
| Schedules, watchdog | Celery Beat | off (nothing may run while idle) |
| MLflow | on | off (`app/services/tracking.py` records nothing) |
| Pretrained networks | on | off (torch isn't installed) |

**Limits of the free plans.** A function stops at 300 s, so each job runs in a child process with
`JOB_TIME_LIMIT` (270 s) and is marked failed if it overruns. Training budgets are lowered to
`HOSTED_TRAIN_BUDGET` (120 s), competition runs to `HOSTED_COMPETITION_BUDGET` (150 s) and 5 folds;
`GET /api/v1/platform` tells the pages. Jobs run one at a time (an instance has one CPU). A
request may carry 4.5 MB, so the browser uploads files straight to Supabase Storage with a signed
URL (`POST …/datasets/upload-url`, then the upload endpoints take `upload_key`), up to 50 MB a file.
Vercel Hobby includes about 4 hours of CPU a month; one training or competition run uses 2–5
minutes, so plan on roughly 60–80 jobs a month across every tester. Supabase pauses a free
project after a week without use (open the dashboard to resume it).

**Sign-up is by invitation**: only emails listed in `ALLOWED_SIGNUP_EMAILS` (comma-separated, an
`@domain` entry allows a whole domain) or invited to a workspace can register. `*` lets anyone sign up.

### Set up once

1. Create two Vercel projects, `graphifai-api` and `graphifai-web` (`deploy/vercel/deploy.sh`
   creates and links them on the first run).
2. Add Supabase to `graphifai-api` from the Vercel Marketplace (Storage → Supabase), in a US-East
   region next to the functions (`iad1`). It injects `POSTGRES_URL`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY` and others; the API uses only those three.
3. Set the API's own variables (Production), without pasting secrets anywhere else:
   ```bash
   cd deploy/vercel/.build/api   # after a first `deploy.sh api`, or any folder linked to graphifai-api
   openssl rand -hex 32 | vercel env add JWT_SECRET production
   vercel env add FRONTEND_URL production            # https://graphifai-web.vercel.app
   vercel env add ALLOWED_SIGNUP_EMAILS production   # you@example.com,friend@example.org
   ```
   `JWT_SECRET` signs logins and seals saved API keys: the API refuses to start without one, and
   changing it later signs everyone out and makes saved AI / Kaggle keys unreadable.
   Optional: `LLM_API_KEY` (AI summaries and chat; without it a mock is used).
4. Set the web project's API address: `vercel env add NEXT_PUBLIC_API_URL production` in
   `frontend/` → `https://graphifai-api.vercel.app/api/v1`.

### Deploy

```bash
deploy/vercel/deploy.sh api
deploy/vercel/deploy.sh web
```

After a successful deploy the script removes every older deployment of that project (the live one
stays). Vercel keeps each deployment's functions, and the API stores its ~330 MB bundle twice (web
function + queue worker), which Hobby counts against its 10 GB Functions Storage. Set
`KEEP_OLD_DEPLOYMENTS=1` to keep them (for example to roll back from the dashboard).

The API build runs `scripts/hosted_setup.py`: it creates every table on an empty database
(`create_all` + `alembic stamp head`; later builds run `alembic upgrade head`), turns on Row Level
Security for every table in `public` with no policies (so Supabase's public Data API sees
nothing; the app connects as the table owner), and creates the private storage bucket.
`deploy/vercel/api/pyproject.toml` lists the API's packages (pinned to the local versions, without
torch, MLflow and test tools); keep it in step with `backend/requirements.txt`.

---

## Option 1: Railway (Recommended)

[Railway](https://railway.app) offers the simplest deployment experience with managed PostgreSQL, Redis, and automatic HTTPS.

### Prerequisites
1. A [Railway account](https://railway.app/login) (GitHub OAuth)
2. Your repo pushed to GitHub

### Steps

```bash
# 1. Install Railway CLI
brew install railwayapp/tap/railway  # macOS
# Or: npm i -g @railway/cli

# 2. Login
railway login

# 3. Initialize from project root
railway init

# 4. Provision PostgreSQL 18
railway add postgres

# 5. Provision Redis 8
railway add redis

# 6. Provision MinIO (or use Railway's volume for local storage)
railway add volume

# 7. Deploy
railway up --detach
```

### Environment Variables (set via Dashboard or `railway env`)

| Variable | Value |
|----------|-------|
| `DATABASE_URL` | Auto-provided by Railway Postgres plugin |
| `REDIS_URL` | Auto-provided by Railway Redis plugin |
| `MINIO_ENDPOINT` | Play.min.io (or use Railway volume) |
| `MINIO_ACCESS_KEY` | Your MinIO access key |
| `MINIO_SECRET_KEY` | Your MinIO secret key |
| `MINIO_BUCKET` | `graphifier` |
| `MLFLOW_TRACKING_URI` | `postgresql://...` (reuse same DB or separate) |
| `CORS_ORIGINS` | `https://<frontend>.railway.app` |
| `SECRET_KEY` | Generate via `openssl rand -hex 32` |
| `RATE_LIMIT_ENABLED` | `true` |

### Railway Configuration (`railway.json`)

```json
{
  "build": {
    "builder": "NIXPACKS",
    "buildCommand": "cd backend && pip install -r requirements.txt"
  },
  "deploy": {
    "startCommand": "cd backend && uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 4",
    "healthcheckPath": "/health",
    "healthcheckTimeout": 30,
    "restartPolicyType": "ON_FAILURE"
  }
}
```

### Celery Worker (separate service)

Create a second Railway service for the Celery worker:

```json
{
  "deploy": {
    "startCommand": "cd backend && celery -A app.tasks.celery_app worker -l info -c 2"
  }
}
```

**Note:** Mount the same `MLFLOW_DATA_DIR` volume across both services if using SQLite MLflow backend.

### Celery Beat (pipeline schedules)

Scheduled retraining, batch predictions and drift checks need **one** Celery Beat process next to the worker
(never two: each would queue the same check, though `run_due_schedules` claims each run so it still executes once):

```
celery -A app.tasks.celery_app beat -l info
```

---

## Option 2: Render

[Render](https://render.com) provides Web Services and Cron Jobs with a free tier.

### Web Service

1. Create a **Web Service** → Connect your GitHub repo
2. Set:
   - **Name:** `graphifier-api`
   - **Root Directory:** `backend`
   - **Runtime:** `Python 3`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 4`
   - **Plan:** Starter (free tier with 512 MB RAM)

3. Add **Environment Variables** (see table above)

4. Add **Health Check**:
   - Path: `/health`
   - Enable in render dashboard under "Health Check" settings

### PostgreSQL

Use Render's managed PostgreSQL:
- Plan: Starter (1 GB RAM, free)
- Connect to your Web Service via `DATABASE_URL` env var

### Redis

Use Redis Cloud (free 30 MB tier) or Render's Redis:
- Copy the connection URL to `REDIS_URL` env var

### Celery Worker (Background Worker)

Create a **Cron Job** or a second **Web Service** with:
- **Start Command:** `celery -A app.tasks.celery_app worker -l info -c 2`

A second Background Worker runs the schedules: `celery -A app.tasks.celery_app beat -l info` (one instance).

### Custom Domain

Add your domain in Render Dashboard → Settings → Custom Domain.

---

## Option 3: Fly.io

[Fly.io](https://fly.io) offers global deployment with near-zero cold starts and wireguard networking.

### Prerequisites

```bash
flyctl auth login
```

### Setup

```bash
# From backend directory
cd backend

# Launch app
flyctl launch --name graphifier-api \
  --image python:3.12-slim \
  --region ord

# Attach PostgreSQL
flyctl postgres create --name graphifier-db
flyctl postgres attach graphifier-db

# Attach Redis
flyctl redis create --name graphifier-redis
```

### fly.toml

```toml
app = "graphifier-api"
primary_region = "ord"

[build]
  image = "python:3.12-slim"

[http_service]
  internal_port = 8000
  force_https = true
  auto_stop_machines = false
  auto_start_machines = true
  min_machines_running = 1
  processes = ["app"]

[[statics]]
  guest_path = "/app/static"
  url_prefix = "/static"

[[services]]
  protocol = "tcp"
  internal_port = 8000
  processes = ["app"]
  [[services.ports]]
    port = 80
    handlers = ["http"]
    force_https = true
  [[services.ports]]
    port = 443
    handlers = ["tls", "http"]

[mounts]
  source = "mlflow_data"
  destination = "/data/mlflow"
```

### Deploy

```bash
flyctl deploy
```

### Celery Worker

```bash
flyctl launch --name graphifier-worker --image python:3.12-slim
```

Set the start command in the dashboard:
```
celery -A app.tasks.celery_app worker -l info -c 2
```

Run one more machine (or process group) with `celery -A app.tasks.celery_app beat -l info` for the pipeline schedules.

---

## S3 Migration

### Why migrate from MinIO to S3?

- **Production reliability** — S3 offers 99.999999999% durability vs MinIO's best-effort on a single node
- **Performance** — S3 has global edge caching via CloudFront
- **Compliance** — S3 supports encryption, object lock, and audit logging
- **Cost** — S3 Infrequent Access tier is cheaper than EBS-backed MinIO volumes

### Migration Steps

#### 1. Create S3 Bucket

```bash
aws s3 mb s3://graphifier-<env>-<region> --region us-east-1
aws s3api put-bucket-versioning \
  --bucket graphifier-<env>-<region> \
  --versioning-configuration Status=Enabled
```

#### 2. Sync Existing Data

```bash
# From local MinIO to S3
aws s3 sync /path/to/minio/data s3://graphifier-prod-us-east-1/ \
  --exclude "*.tmp" \
  --storage-class STANDARD_IA
```

#### 3. Update Environment Variables

| Variable | Before (MinIO) | After (S3) |
|----------|----------------|------------|
| `STORAGE_BACKEND` | `minio` | `s3` |
| `S3_ENDPOINT` | — | `https://s3.us-east-1.amazonaws.com` |
| `S3_ACCESS_KEY` | `MINIO_ACCESS_KEY` | `AWS_ACCESS_KEY_ID` |
| `S3_SECRET_KEY` | `MINIO_SECRET_KEY` | `AWS_SECRET_ACCESS_KEY` |
| `S3_BUCKET` | Same | Same |
| `S3_REGION` | — | `us-east-1` |
| `MLFLOW_TRACKING_URI` | `sqlite:///data/mlflow/mlflow.db` | Same (SQLite OK for single instance) |

#### 4. Code Changes (if not already supported)

```python
# backend/app/services/storage.py
from app.core.config import settings

if settings.STORAGE_BACKEND == "s3":
    import boto3
    client = boto3.client(
        "s3",
        endpoint_url=settings.S3_ENDPOINT,
        aws_access_key_id=settings.S3_ACCESS_KEY,
        aws_secret_access_key=settings.S3_SECRET_KEY,
        region_name=settings.S3_REGION,
    )
    client.upload_fileobj(...)  # S3 upload
else:
    from minio import Minio
    client = Minio(...)
    client.put_object(...)  # MinIO upload
```

#### 5. Cut Over

1. Deploy the code changes with `STORAGE_BACKEND=s3`
2. Verify a few model predictions serve correctly
3. Sync remaining data: `aws s3 sync /data/minio s3://graphifier-prod-us-east-1/`
4. Keep MinIO running for 48 hours as rollback option
5. Decommission MinIO after confirmation

### Zero-Downtime Cutover Strategy

For production environments, use a two-phase approach:

**Phase 1: Dual-write** (deploy code that writes to both MinIO and S3)
```
Week 1: Deploy dual-write. Validate S3 reads. Fix any issues.
```

**Phase 2: Read from S3** (switch reads to S3)
```
Week 2: Switch reads to S3. Keep MinIO as fallback.
```

**Phase 3: Decommission**
```
Week 3: Remove MinIO config. Delete old data after verification.
```

---

## Production Secrets Guide

Managing secrets securely is critical for production. Never hardcode or commit secrets.

### Required Secrets

| Secret | How to Generate | Rotation |
|--------|----------------|----------|
| `JWT_SECRET` | `openssl rand -hex 64` | Every 90 days |
| `DATABASE_URL` | Provided by PostgreSQL provider | When rotating credentials |
| `REDIS_URL` | Provided by Redis provider | When rotating credentials |
| `S3_ACCESS_KEY` | IAM user access key | Every 90 days |
| `S3_SECRET_KEY` | IAM user secret key | Every 90 days |

### Optional Secrets

| Secret | Source | Notes |
|--------|--------|-------|
| `LLM_API_KEY` | OpenAI / xAI dashboard | For AI-powered summaries |
| `SENTRY_DSN` | Sentry project settings | For error tracking |
| `SLACK_WEBHOOK` | Slack app webhook | For deployment alerts |

### Secret Management by Platform

**Railway:**
```bash
railway env set JWT_SECRET=$(openssl rand -hex 64)
railway env set SENTRY_DSN=https://key@sentry.io/project
# All env vars are encrypted at rest in Railway
```

**Render:**
- Set in Dashboard → Environment Variables (encrypted at rest)
- Use "Secret Files" for certificates

**Fly.io:**
```bash
flyctl secrets set JWT_SECRET=$(openssl rand -hex 64)
flyctl secrets set SENTRY_DSN=https://key@sentry.io/project
# Secrets are encrypted and only exposed to the app process
```

### Best Practices

- Rotate secrets regularly (automate with a cron job)
- Use short-lived tokens where possible
- Never log secrets (the app filters them automatically)
- Use platform-specific secret stores (Railway Secrets, Render Secret Files, Fly.io Secrets)

## Structured JSON Logging

In production, the app outputs structured JSON logs for integration with log management systems (Datadog, Grafana Loki, Logz.io, etc.).

### Configuration

Set the following environment variables:

```bash
LOG_LEVEL=info
LOG_FORMAT=json        # "text" for human-readable (default), "json" for structured
```

### JSON Log Format

```json
{
  "timestamp": "2026-06-24T10:30:00.123Z",
  "level": "INFO",
  "logger": "graphifai",
  "module": "app.tasks.training",
  "line": 42,
  "message": "AutoGluon training started",
  "model_id": "abc-123",
  "time_budget": 300,
  "n_features": 15,
  "n_samples": 50000
}
```

### Log Filtering

Sensitive fields (passwords, tokens, API keys) are automatically redacted.

### Shipping Logs

**Railway:** Logs are automatically available in the dashboard. Use `railway logs --tail` or configure a log drain:
```bash
railway log-drain create https://your-logging-endpoint
```

**Render:** Use the Logs tab. Configure a syslog endpoint in Dashboard → Settings.

**Fly.io:** Use a log shipper:
```bash
flyctl logshipper create --token YOUR_AUTH0_TOKEN
# Or: fly logs --tail | vector --config vector.toml
```

## Sentry Error Tracking

Sentry provides real-time error tracking, performance monitoring, and release tracking.

### Setup

```bash
# 1. Add SENTRY_DSN to your environment
railway env set SENTRY_DSN=https://your-dsn@sentry.io/project-id

# 2. Sentry SDK is already in requirements.txt; enable via env var
# The app auto-initializes the SDK when SENTRY_DSN is set
```

### What Sentry Captures

- **Unhandled exceptions** — Stack traces with local variables
- **Performance traces** — API endpoint latency breakdowns
- **Celery task failures** — With full trace context
- **Database query performance** — Slow queries logged
- **HTTP request errors** — 4xx/5xx responses

### Verify Setup

```bash
# Trigger a test error
curl -X POST http://your-app.com/api/v1/error-test

# Check Sentry dashboard within 30 seconds
```

### Sentry Configuration

The backend auto-configures:
```python
# backend/app/core/logging.py (auto-detected)
import sentry_sdk
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.celery import CeleryIntegration
from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration

sentry_sdk.init(
    dsn=settings.SENTRY_DSN,  # Optional — only if env var is set
    environment=settings.ENVIRONMENT,
    traces_sample_rate=0.2,  # 20% of requests for performance tracing
    profiles_sample_rate=0.2,
    integrations=[
        FastApiIntegration(),
        CeleryIntegration(),
        SqlalchemyIntegration(),
    ],
)
```

---

## Common Tasks

### Database Migrations

```bash
cd backend
alembic upgrade head
```

### Collect Static Files

```bash
cd frontend
pnpm build
# Serve `frontend/out/` from your CDN or a static service
```

### Health Check

All deployments expose `/health` which reports:
```json
{
  "status": "healthy",
  "database": "ok",
  "llm": "ok",
  "s3": "ok"
}
```

### Monitoring

- **Railway:** Built-in metrics dashboard + Grafana (add-on)
- **Render:** Built-in logs, metrics, and alerts
- **Fly.io:** `flyctl logs`, Grafana via Grafana Cloud
- **General:** Export metrics via `/metrics` endpoint for Prometheus
