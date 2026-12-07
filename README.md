# Graphifai

<div align="center">

# Graphifai

> **v1.2 — Production Ready & Open Source** — AutoML (FLAML), Deep SHAP explanations, Model Serving API, and deployment guides for Railway/Render/Fly.io.

[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![Python](https://img.shields.io/badge/python-3.12-blue?style=flat-square&logo=python&logoColor=white)](https://python.org)
[![Node](https://img.shields.io/badge/node-22-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Next.js](https://img.shields.io/badge/next.js-16-000000?style=flat-square&logo=next.js)](https://nextjs.org)
[![FastAPI](https://img.shields.io/badge/fastapi-latest-009688?style=flat-square&logo=fastapi)](https://fastapi.tiangolo.com)
[![Docker](https://img.shields.io/badge/docker-ready-2496ED?style=flat-square&logo=docker&logoColor=white)](https://docker.com)
[![CI](https://img.shields.io/github/actions/workflow/status/your-org/graphifai/ci.yml?branch=main&style=flat-square&logo=githubactions)](.github/workflows/ci.yml)
[![Code Coverage](https://img.shields.io/codecov/c/github/your-org/graphifai?style=flat-square)](https://codecov.io/gh/your-org/graphifai)
[![Status](https://img.shields.io/badge/status-v1.2-brightgreen?style=flat-square)](https://github.com/your-org/graphifai/releases)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-ff69b4?style=flat-square)](CONTRIBUTING.md)

**Star us on GitHub** ⭐ — it helps others discover the project!

</div>

---

[![Star History Chart](https://api.star-history.com/svg?repos=your-org/graphifai&type=Date)](https://star-history.com/#your-org/graphifai&Date)

---

## Quick Start

```bash
git clone https://github.com/your-org/graphifai.git
cd graphifai
bash scripts/start.sh --seed
```

Open **http://localhost:3000** and log in:

| Field | Value |
|-------|-------|
| Email | `demo@graphifai.com` |
| Password | `demo1234` |

> **Manual Docker approach:** `cp .env.example .env && docker compose up --build -d`

### What's running

| Service | Port | Purpose |
|---------|------|---------|
| Frontend | 3000 | Next.js 16 UI |
| API | 8000 | FastAPI backend |
| PostgreSQL | 5432 | Database |
| Redis | 6379 | Celery task queue |
| MinIO | 9002 | S3-compatible object storage |

### Manual setup (without Docker)

```bash
# Infrastructure
docker compose up -d postgres redis minio

# Backend
cd backend
pip install -r requirements.txt
alembic upgrade head
python3 -m uvicorn app.main:app --reload                          # Terminal 1
python3 -m celery -A app.tasks.celery_app worker -l info -c 2     # Terminal 2

# Frontend
cd frontend
pnpm install && pnpm dev                                           # Terminal 3
```

## Demo Flow

1. **Upload** — Drop a CSV/Parquet/Excel file onto the Data Upload page
2. **Analyze** — Auto-profiling runs: column types, missing values, distributions, AI summary
3. **Train** — Pick a target column, choose AutoML (FLAML) or a specific algorithm (Random Forest, XGBoost, LightGBM, etc.), set time budget, click Train
4. **Explain** — Deep SHAP: waterfall, summary, and dependence plots on the Model Detail page
5. **Predict** — Single-row inference with confidence scores, or upload a CSV for batch predictions
6. **Deploy** — Deploy model to get a serving endpoint + API keys for external integrations
7. **Collaborate** — Invite team members, assign roles (Owner, Admin, Modeler, Analyst, Viewer)

## Screenshots

### Dashboard Overview
Workspace stats, recent activity, quick actions, and infrastructure health at a glance.

### Data Explorer
Dataset list with status badges, upload page with drag-and-drop zone, ingestion settings, and workspace storage breakdown.

### Dataset Detail
Column profiles (numeric/categorical/datetime), Intelligent Summary (LLM-powered or mock), metadata context, and data preview table with tabs.

### Model Training
Step-by-step training wizard: target selection, feature configuration, algorithm choice with expert tips.

### Model Detail
Metric ring cards (accuracy, F1, precision, recall), environment health bars, diverging feature importance chart, model configuration, and versions tab.

### Deep SHAP Explanations
Waterfall plot showing feature contributions (rose = increases, sky = decreases), summary/beeswarm plot with color-coded dots, and dependence scatter plot for feature interaction analysis.

### What-If Analyzer
Interactive sliders and toggles for feature values. Real-time prediction updates with SHAP contribution breakdown, baseline comparison, and analyzer insights.

### Prediction Dashboard
Batch cards with status badges, spark bar charts, confidence rings, batch history table with filter tabs, distribution charts, and CSV export. Per-prediction SHAP explanations available in the SHAP Explanation tab.

### Model Serving API
API key management (create, list, revoke), serving endpoint display with copy-to-clipboard, cURL examples, and health check endpoint for deployed models.

### Team Management
Member table with role badges, seat utilization ring, security hardening card, pending invites, and invite form.

### Dark Mode
Full theme support with system preference detection and manual toggle.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 16, React 19, pnpm, TypeScript, Tailwind CSS v4, TanStack Query, Recharts, Zustand |
| Backend | FastAPI, Python 3.12, SQLAlchemy 2.x async, Celery, Pydantic v2 |
| Database | PostgreSQL 18 |
| Cache/Queue | Redis 8 |
| Storage | MinIO / AWS S3 / Backblaze B2 |
| ML | scikit-learn, XGBoost, LightGBM, FLAML, MLflow, SHAP |

## Architecture

```
Browser ──► Next.js 16 ──► FastAPI ──► PostgreSQL 18
                              │
                         Celery Worker ──► MinIO / S3
                              │
                           Redis 8 (Queue)
```

## Project Structure

```
graphifai/
├── backend/
│   ├── app/
│   │   ├── api/v1/          # Route handlers (auth, workspaces, datasets, models, predictions)
│   │   ├── core/            # Config, security, logging
│   │   ├── db/              # Database session
│   │   ├── middleware/       # CORS, rate limiting, audit
│   │   ├── models/          # SQLAlchemy ORM models
│   │   ├── schemas/         # Pydantic request/response schemas
│   │   ├── services/        # Business logic (LLM, profiling, training, storage)
│   │   └── tasks/           # Celery background tasks
│   ├── tests/               # 33 Pytest tests
│   └── alembic/             # Database migrations
├── frontend/
│   └── src/
│       ├── app/             # Next.js App Router (27 routes)
│       ├── components/
│       │   ├── dashboard/   # 37 domain components
│       │   ├── shared/      # Sidebar, ErrorBoundary, ThemeToggle
│       │   └── ui/          # shadcn/ui primitives
│       ├── hooks/           # useAuth, usePermissions, useWorkspace
│       ├── lib/             # API client, utils, Zod validations
│       └── stores/          # Zustand auth + workspace stores
├── scripts/
│   ├── seed.py              # Demo data seeder
│   └── e2e_test.sh          # 18-step E2E test
├── docker-compose.yml       # Development stack
├── docker-compose.prod.yml  # Production stack (Traefik + TLS)
├── deploy.md                # Deployment guide
└── .env.example             # Environment variables template
```

## Features

| Feature | Description |
|---------|-------------|
| **Data Management** | Upload CSV, Parquet, Excel, JSON (up to 500MB). Auto-profiling + cleaning reports. |
| **Dataset Download** | Download original files in their original format. |
| **AI Summary** | LLM-powered dataset analysis (xAI Grok, OpenAI). Falls back to mock summary if no API key. |
| **Model Training** | AutoML (FLAML), Random Forest, XGBoost, LightGBM, Gradient Boosting, Logistic/Linear Regression. |
| **MLflow Tracking** | Metrics logging, feature importance, experiment tracking (SQLite backend). |
| **Real-time Predictions** | Single-row inference with confidence scores and SHAP explanations. |
| **Batch Predictions** | Upload CSV for bulk inference. Processed asynchronously via Celery. |
| **Deep SHAP** | Waterfall, summary/beeswarm, and dependence plots for model interpretability. |
| **What-If Analyzer** | Interactive sliders/toggles for feature values. Auto-updates prediction + SHAP on change. |
| **Model Serving** | Deploy models as REST endpoints with API key auth and rate limiting. |
| **API Key Management** | Create, list, revoke API keys per workspace/model. |
| **Model Comparison** | Side-by-side metrics for up to 2 models with grouped bar charts. |
| **Team Management** | 5 RBAC roles (Owner > Admin > Modeler > Analyst > Viewer). Seat utilization tracking. |
| **Prediction Dashboard** | Sortable/filterable results, distribution charts, CSV/JSON export. |
| **Dark Mode** | Full theme support with system preference detection. |

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DATABASE_URL` | Yes | — | PostgreSQL connection string |
| `JWT_SECRET` | Yes | — | JWT signing secret (`openssl rand -hex 32`) |
| `REDIS_URL` | Yes | `redis://localhost:6379/0` | Redis connection string |
| `S3_ENDPOINT` | Yes | — | MinIO/S3 endpoint URL |
| `S3_ACCESS_KEY` | Yes | — | MinIO/S3 access key |
| `S3_SECRET_KEY` | Yes | — | MinIO/S3 secret key |
| `S3_BUCKET` | Yes | `graphifai` | S3 bucket name |
| `LLM_API_KEY` | No | — | OpenAI/xAI API key for AI summaries |
| `LOG_FORMAT` | No | `text` | Log format: `text` or `json` |
| `SENTRY_DSN` | No | — | Sentry DSN for error tracking |
| `LLM_BASE_URL` | No | `https://api.x.ai/v1` | LLM API base URL |
| `LLM_MODEL` | No | `grok-3` | LLM model name |
| `RATE_LIMIT_ENABLED` | No | `true` | Enable API rate limiting |
| `CORS_ORIGINS` | No | `http://localhost:3000` | Allowed CORS origins |

See `.env.example` for the complete list (56 variables).

## Testing

```bash
# Backend unit tests (33 tests, no external services)
cd backend && python3 -m pytest tests/ -v

# Full E2E test (requires running stack)
bash scripts/e2e_test.sh

# Seed demo data
docker compose run --rm backend python scripts/seed.py
```

The E2E test covers: health check → register → login → create workspace → upload dataset → train model → realtime prediction → batch prediction → invite member → frontend accessibility → Swagger docs.

## Model Serving & API Usage

### Deploy a model

1. Train a model to completion (status: `completed`)
2. Go to **Model Detail** → **Serving** tab
3. Click **Deploy** — the model is now available as a REST endpoint
4. Create an API key in the Serving tab

### Make a prediction

```bash
curl -X POST "http://localhost:8000/api/v1/models/{model_id}/serve" \
  -H "Authorization: Bearer gfk_your_api_key_here" \
  -H "Content-Type: application/json" \
  -d '{"features": {"feature_1": 5.1, "feature_2": 3.5}}'
```

**Response:**
```json
{
  "prediction": "approved",
  "confidence": 0.94,
  "model_id": "...",
  "model_version": "1.0"
}
```

### Request per-prediction SHAP explanation

```bash
curl -X POST "http://localhost:8000/api/v1/models/{model_id}/serve" \
  -H "Authorization: Bearer gfk_your_api_key_here" \
  -H "Content-Type: application/json" \
  -d '{"features": {"feature_1": 5.1, "feature_2": 3.5}, "return_shap": true}'
```

**Response:**
```json
{
  "prediction": "approved",
  "confidence": 0.94,
  "shap": {
    "base_value": 0.5,
    "contributions": [
      {"feature": "feature_1", "value": 5.1, "contribution": 0.12},
      {"feature": "feature_2", "value": 3.5, "contribution": -0.08}
    ]
  }
}
```

### Health check (no auth required)

```bash
curl http://localhost:8000/api/v1/models/{model_id}/serve/health
```

### API key management

```bash
# Create a key
curl -X POST "http://localhost:8000/api/v1/workspaces/{slug}/api-keys" \
  -H "Authorization: Bearer <your_jwt>" \
  -H "Content-Type: application/json" \
  -d '{"name": "My Key", "model_id": "{model_id}", "permissions": ["predict"], "rate_limit": 1000}'

# List keys
curl http://localhost:8000/api/v1/workspaces/{slug}/api-keys \
  -H "Authorization: Bearer <your_jwt>"

# Revoke a key
curl -X DELETE "http://localhost:8000/api/v1/workspaces/{slug}/api-keys/{key_id}" \
  -H "Authorization: Bearer <your_jwt>"
```

## API Documentation

When running, visit:
- **Swagger UI**: http://localhost:8000/docs
- **ReDocs**: http://localhost:8000/redoc

## Deployment

See [deploy.md](./deploy.md) for detailed guides:
- **Railway** (recommended — zero-config deploys, built-in PostgreSQL/Redis)
- **Render** (Web Service + Background Worker)
- **Fly.io** (global deployment with wireguard networking)
- **Docker Compose** (single server with Traefik + Let's Encrypt)

### Production Checklist

- [ ] Generate `JWT_SECRET` via `openssl rand -hex 64`
- [ ] Set production `DATABASE_URL` (use managed PostgreSQL)
- [ ] Configure S3 storage (AWS S3 / Backblaze B2)
- [ ] Set `LOG_FORMAT=json` for structured logging
- [ ] Configure `SENTRY_DSN` for error tracking
- [ ] Restrict `CORS_ORIGINS` to your production domain
- [ ] Enable HTTPS (auto-configured on Railway/Render/Fly.io)
- [ ] Add `LLM_API_KEY` for AI-powered summaries
- [ ] Set `RATE_LIMIT_ENABLED=true`
- [ ] Rotate secrets every 90 days

## How to Extend Graphifai

### Add a new ML algorithm

1. Edit `backend/app/tasks/training.py` — add an `elif` branch in `_build_model()` for your algorithm
2. Edit `backend/app/schemas/model.py` — update the `TrainConfig.algorithm` field description
3. Add tests in `backend/tests/test_training_extended.py`
4. The frontend training form inherits the algorithm from the backend — no frontend changes needed

### Add a new API endpoint

1. Create a route handler in `backend/app/api/v1/`
2. Add Pydantic schemas in `backend/app/schemas/`
3. Register the router in `backend/app/api/v1/router.py`
4. Use `RBACRequire("permission_name")` for access control
5. Add tests in `backend/tests/`

### Add a new frontend page

1. Create `page.tsx` in `src/app/(dashboard)/w/[workspaceSlug]/your-route/`
2. Use `"use client"` for interactive pages
3. Use `apiClient` from `lib/api-client` for data fetching
4. Use the `usePermissions` hook for role-based UI gating
5. Add skeleton loading with the `Skeleton` component

### Add a new dashboard component

1. Create `ComponentName.tsx` in `src/components/dashboard/`
2. Follow existing patterns: `memo()`, TypeScript interfaces, `cn()` for classnames
3. Use `aria-label` and `role` attributes for accessibility

## v1.2 Completed Features

### 1. Full AutoML / AutoGluon Integration ✅

**What:** AutoML with ensemble stacking, automated model selection, and leaderboard tracking.

**Implemented:**
- **AutoGluon** as primary AutoML engine (bagged ensembles, leaderboard tracking) — *removed in v1.4: its models could not be saved with the model file or served; FLAML is now the engine*
- **FLAML** as secondary fallback (lightweight AutoML)
- **Random Forest** as final fallback
- FLAML+MLflow conflict fixed (`mlflow.sklearn.autolog(disable=True)`)
- `automl_details`, `best_model_name`, `ensemble_models` stored per model
- AutoML leaderboard (top 5 models with scores) on Model Detail page
- Ensemble size and best model name visible in Model Config card
- Time budget slider (60s–1800s, default 300s) on training form
- AutoML as default training method with clear fallback chain docs

**Files:** `backend/app/tasks/training.py`, `backend/app/models/model.py`, `backend/app/schemas/model.py`, `frontend/src/app/(dashboard)/w/[workspaceSlug]/models/train/page.tsx`, `frontend/src/components/dashboard/ModelConfigCard.tsx`

### 2. Deployment Readiness ✅

**What:** Production deployment guides, structured logging, Sentry monitoring.

**Implemented:**
- **deploy.md** with Railway (recommended), Render, Fly.io guides
- `railway.json` example file for zero-config Railway deploys
- S3 migration guide with 3-phase zero-downtime cutover
- Production secrets management (rotation, platform-specific)
- **Structured JSON logging** with `LOG_FORMAT=json` env var
- Sensitive data redaction filter (passwords, tokens, API keys)
- **Sentry integration** (FastAPI, Celery, SQLAlchemy) — auto-initialized when `SENTRY_DSN` is set
- Production health check with DB, LLM, S3 status

**Files:** `deploy.md`, `railway.json`, `backend/app/core/logging.py`, `backend/app/core/config.py`, `backend/requirements.txt`

### 3. Dataset Versioning & Lineage ⏳

**What:** Track dataset changes, diff between versions, show lineage graphs.

**Planned for v1.3:**
- Add `version` column to `Dataset` model, create `DatasetVersion` table
- On upload, auto-increment version and store a diff
- Add lineage tracking: which model was trained on which dataset version
- Frontend: add "Versions" tab to Dataset Detail page with diff view

### 4. Experiment Comparison Dashboard ⏳

**What:** Side-by-side training run comparison with statistical tests and visualization.

**Planned for v1.3:**
- Add experiment comparison API endpoint (fetch multiple runs from MLflow)
- Create comparison page with grouped bar charts, radar plots, statistical significance tests
- Add experiment tagging and annotation
- Frontend: add "Compare" page accessible from Model Detail page

## Known Limitations

- AutoML uses FLAML and falls back to Random Forest
- No time series algorithms yet
- No deep learning models (PyTorch/TensorFlow)
- LLM summaries require API key configuration (mock fallback available)

## Roadmap (v1.2)

1. **Dataset versioning & lineage** — Track changes, diff between versions, lineage graphs
2. **Experiment comparison dashboard** — Side-by-side training runs with statistical tests
3. **Advanced monitoring & drift detection** — Data drift alerts, model performance degradation tracking
4. **Time series forecasting** — done: leak-free lag features, time-ordered evaluation against a naive forecast, forecasts up to the chosen horizon with 90% ranges
5. **Multi-GPU support** — Distributed training for large datasets

## Troubleshooting

### Port already in use

```bash
# Find what's using the port
lsof -i :3000   # Frontend
lsof -i :8000   # Backend API
lsof -i :5432   # PostgreSQL
lsof -i :6379   # Redis

# Kill the process
kill -9 <PID>

# Or change ports in docker-compose.yml (ports section)
```

### Docker containers won't start

```bash
# Check container logs
docker compose logs postgres
docker compose logs backend
docker compose logs celery-worker

# Full restart (removes volumes — resets database)
docker compose down -v
docker compose up --build -d
```

### Database connection refused

```bash
# Check if PostgreSQL is running
docker compose ps postgres

# Reset database
docker compose down -v
docker compose up -d postgres
sleep 5
docker compose run --rm backend alembic upgrade head
```

### LLM summaries not working

AI summaries require an API key. Without one, the app uses a mock fallback.

```bash
# Add your key to .env
echo 'LLM_API_KEY=xai-your-key-here' >> .env
echo 'LLM_BASE_URL=https://api.x.ai/v1' >> .env
echo 'LLM_MODEL=grok-3' >> .env

# Restart backend
docker compose restart backend
```

### MinIO / file upload errors

```bash
# Check MinIO is running
docker compose ps minio

# Create the bucket manually
docker compose exec minio mc alias set local http://localhost:9000 minioadmin minioadmin
docker compose exec minio mc mb local/graphifai
```

### Redis connection errors

```bash
# Check Redis is running
docker compose ps redis

# Test connection
docker compose exec redis redis-cli ping
```

### Celery tasks not processing

```bash
# Check worker logs
docker compose logs celery-worker

# Restart worker
docker compose restart celery-worker

# Check Redis queue
docker compose exec redis redis-cli LLEN celery
```

### Frontend can't reach API

```bash
# Check API is running
curl http://localhost:8000/health

# Check CORS settings in .env
grep CORS_ORIGINS .env

# Verify NEXT_PUBLIC_API_URL in frontend
cd frontend && grep NEXT_PUBLIC_API_URL .env.local 2>/dev/null || echo "Not set"
```

### MLflow tracking not working

```bash
# Check MLflow container
docker compose ps mlflow

# Access MLflow UI
open http://localhost:5000
```

### Full reset

```bash
# Stop everything, remove volumes, rebuild
docker compose down -v --remove-orphans
docker compose up --build -d

# Seed demo data
docker compose run --rm backend python scripts/seed.py
```

## License

[MIT](LICENSE)
