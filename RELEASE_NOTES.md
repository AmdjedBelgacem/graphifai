# Graphifai v1.3 Stable — Release Notes

**Release date:** June 21, 2026

## Overview

Graphifai is a collaborative data science platform that lets teams upload datasets, run automated analysis, train ML models, and make predictions — all in a workspace with role-based access control.

This is the first stable release, covering the complete v1.x roadmap. The platform is ready for production use with real data and real teams.

## What's Included

### v1.0 — Core Platform
- User registration, login, JWT authentication (access + refresh tokens)
- Workspace CRUD with invite-based membership
- Dataset upload (CSV, Parquet, Excel, JSON, up to 500MB)
- Automated data profiling (column stats, missing values, distributions)
- Basic data cleaning (handle missing values, drop columns, rename)
- LLM-powered AI summary (OpenAI / xAI Grok API)
- Model training: Random Forest, XGBoost, LightGBM, Gradient Boosting, Logistic/Linear Regression
- Background task processing via Celery + Redis
- S3-compatible object storage (MinIO / AWS S3 / Backblaze B2)

### v1.1 — Predictions & Team Features
- Real-time single-row predictions with confidence scores
- Batch prediction from CSV, processed asynchronously
- Prediction dashboard with sortable/filterable results table
- Distribution pie chart, feature importance visualization
- CSV/JSON prediction export
- Model deployment (activate/deactivate)
- Sidebar navigation with all workspace features
- Invite member flow with tokens and role selection
- Role-based access control (5 roles: owner → admin → modeler → analyst → viewer)
- Permission enforcement on both backend (FastAPI dependency) and frontend (hook)
- Dark mode with system preference detection
- Initial deploy.md with Render and Fly.io guidance

### v1.2 — Advanced Interpretability & Production Finish
- Global SHAP importance bar chart in Model Detail page
- Local SHAP contributions per prediction in What-If Analyzer
- 5 sample SHAP per-explanations with feature/value/impact breakdown
- FLAML AutoML with MLflow tracking (graceful RandomForest fallback)
- scikit-learn model type registration as MLflow trusted types
- Human-readable prediction labels (class names instead of numeric indices)
- Categorical feature detection + dropdown in What-If Analyzer
- Job status polling with live progress updates
- Model comparison page (side-by-side metrics, grouped bar charts)
- Model version history page
- Tailwind `border-border` deprecation fix
- FastAPI OpenAPI docs with endpoint descriptions

### v1.3 — Project Finalization & Deployment Readiness
- LLM mock fallback: meaningful data-driven analysis (column counts, types, missing values) when no API key configured
- Yellow notice banner in AI Summary tab with LLM setup instructions
- Health endpoint: reports DB connectivity, LLM/S3 config, version, environment
- Comprehensive deploy.md: Render all-in-one, Fly.io + Railway, Docker Compose, Vercel
- S3 migration guide (MinIO → AWS S3 → Backblaze B2 with step-by-step commands)
- README.md rewrite: one-paragraph intro, 5-minute Quick Start (5 commands), feature table
- CONTRIBUTING.md: dev setup, workflow, conventions, testing
- .env.example: 47 documented variables with defaults
- scripts/demo_setup.sh: interactive onboarding script
- Cleaned dead components (LoginForm, SignupForm) and stale NextAuth env vars
- Sidebar shows "v1.3 Stable" badge
- Production checklist in deploy.md (12 items)
- Version bump to 1.3.0

## Tech Stack

| Component | Version |
|-----------|---------|
| Frontend | Next.js 16, React 19, pnpm, TypeScript 6, Tailwind CSS 4 |
| Backend | FastAPI 0.138, Python 3.12, SQLAlchemy 2.x async |
| Database | PostgreSQL 18 |
| Cache / Queue | Redis 8 |
| Object Storage | MinIO / AWS S3 / Backblaze B2 |
| ML Libraries | scikit-learn 1.9, XGBoost 2.1, LightGBM 4.6, FLAML 2.6, MLflow |
| Explainability | SHAP (TreeExplainer, LinearExplainer, KernelExplainer) |

## Known Limitations

1. **npm install fails on frontend** — Use `pnpm`. Radix UI transitive dependencies (`@radix-ui/primitive@1.1.4`, `es-object-atoms@1.1.2`) are missing from the npm registry.
2. **FLAML AutoML + MLflow conflict** — FLAML's internal MLflow management conflicts with the outer MLflow run. Falls back to RandomForest with a logged warning. Use explicit algorithm selection (`random_forest`, `xgboost`, etc.) instead.
3. **LLM API key required** — AI summaries return mock analysis without an API key. Functional but not LLM-powered.
4. **No model serving API** — Models cannot be deployed as standalone REST endpoints. All predictions go through the web app.
5. **SHAP deep explanations limited** — Only TreeExplainer and LinearExplainer are fully supported. KernelExplainer (for non-tree models) has limited local SHAP in prediction endpoint.
6. **No drift detection** — No automatic detection of data drift or concept drift.
7. **scipy 1.14.1 pinned** — Upgrading beyond 1.15 will reintroduce the `_propack` import crash on macOS ARM64.

## Quick Start

```bash
# 1. Start infrastructure
docker compose up -d postgres redis minio

# 2. Backend
cd backend
pip install -r requirements.txt
alembic upgrade head
python3 -m uvicorn app.main:app --reload

# 3. Worker (separate terminal)
cd backend
python3 -m celery -A app.tasks.celery_app worker -l info -c 2

# 4. Frontend (separate terminal)
cd frontend
pnpm install && pnpm dev

# 5. Seed demo data
bash scripts/demo_setup.sh
```

Open http://localhost:3000 and log in with `admin@graphifai.com` / `Admin123!`.

## Deployment

See [deploy.md](./deploy.md) for production deployment options (Render, Fly.io, Docker Compose).

## What's Next (v2.0 Ideas)

1. Model Serving API (deploy as REST endpoints with API key auth)
2. Robust AutoML (AutoGluon or fixed FLAML integration)
3. Time Series Forecasting (ARIMA, Prophet, LSTM)
4. Experiment Comparison Dashboard
5. Explainability Deep Dive (PDP, LIME, SHAP waterfall)
6. Data Pipeline Automation (scheduled retraining, drift detection)
7. Multi-modal Support (image classification, NLP)
