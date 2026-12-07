# Changelog

All notable changes to Graphifai are documented here.

## v1.2 — Production Ready & Open Source (2026-06-24)

### Highlights
- **Full AutoML/AutoGluon Integration** — AutoGluon bagged ensembles with FLAML + Random Forest fallback chain
- **Deployment Guides** — Railway (recommended), Render, Fly.io with S3 migration strategy
- **Structured JSON Logging** — `LOG_FORMAT=json` with auto-redaction for production log shipping
- **Sentry Error Tracking** — FastAPI + Celery + SQLAlchemy integrations, auto-initialized via `SENTRY_DSN`
- **Production Secrets Guide** — Rotation policies, platform-specific management
- **`railway.json`** — Zero-config Railway deployment example
- **CI Pipeline** — GitHub Actions with lint, test, coverage, Docker build stages
- **Open Source Polish** — Badges, CHANGELOG, expanded CONTRIBUTING.md, GitHub templates

### Added
- AutoGluon as primary AutoML engine with `automl_details`, `best_model_name`, `ensemble_models` per model
- FLAML+MLflow conflict resolved (`mlflow.sklearn.autolog(disable=True)` during AutoML)
- AutoML leaderboard (top 5) on Model Detail page with engine summary tab
- Time budget slider (60s–1800s, default 300s) on training form
- AutoML/Manual toggle on training form with algorithm picker
- `deploy.md` — Railway, Render, Fly.io guides with S3 3-phase cutover
- `railway.json` — Example Railway deployment configuration
- `backend/app/core/logging.py` — JSONFormatter + SensitiveDataFilter + auto-Sentry init
- `SENTRY_DSN` and `LOG_FORMAT` settings in `backend/app/core/config.py`
- Alembic migration `98457222993f` — Added `best_model_name`, `ensemble_models`, `automl_details` columns
- `.github/workflows/ci.yml` — 4 parallel lint/test jobs + Docker integration stage
- `CHANGELOG.md` — Version history

### Changed
- `TrainConfig` defaults: `algorithm="auto"`, `use_automl=True`, `time_budget=300`
- `ModelResponse`/`ModelDetailResponse` — Added AutoML fields to all API responses
- `ModelConfigCard.tsx` — Shows AutoML engine, best model name, ensemble size
- `README.md` — v1.2 badge, AutoML feature description, updated roadmap, 10 badges
- `AGENTS.md` — v1.2 status, AutoML + deployment readiness, algorithm table
- `requirements.txt` — Added `autogluon>=1.1.0` (optional), `sentry-sdk>=2.0.0`
- `docker-compose.yml` / `docker-compose.prod.yml` — Added `LOG_FORMAT`, `SENTRY_DSN` env vars

### Fixed
- FLAML + MLflow conflict — was falling back to Random Forest; now properly disables sklearn autologging
- AutoML fallback chain: AutoGluon → FLAML → Random Forest (was just FLAML → RF)
- CI Python version corrected from 3.14 → 3.12
- CI switched from npm → pnpm for frontend caching

### Full file list (v1.2 added/modified)
- `railway.json` (new)
- `CHANGELOG.md` (new)
- `deploy.md` (new)
- `backend/app/tasks/training.py` — AutoGluon + FLAML + fallback, ensemble tracking
- `backend/app/models/model.py` — Added `best_model_name`, `ensemble_models`, `automl_details`
- `backend/app/schemas/model.py` — AutoML fields, `use_automl=True` default
- `backend/app/api/v1/models.py` — AutoML config passed to Celery
- `backend/app/core/config.py` — `LOG_FORMAT`, `SENTRY_DSN` settings
- `backend/app/core/logging.py` — JSON formatter, Sentry auto-init
- `backend/requirements.txt` — Added `sentry-sdk`, `autogluon`
- `backend/app/alembic/versions/98457222993f_add_automl_columns.py`
- `frontend/src/types/index.ts` — Added AutoML fields to `MLModel`
- `frontend/src/components/dashboard/ModelConfigCard.tsx` — AutoML display
- `frontend/src/app/(dashboard)/w/[workspaceSlug]/models/[modelId]/page.tsx` — AutoML tab
- `frontend/src/app/(dashboard)/w/[workspaceSlug]/models/train/page.tsx` — AutoML toggle, time budget
- `README.md` — v1.2 badge, features, roadmap
- `AGENTS.md` — v1.2 status, algorithm table
- `CONTRIBUTING.md` — Expanded with credits, workflow
- `.github/workflows/ci.yml` — Full CI pipeline
- `docker-compose.prod.yml` — Added new env vars

---

## v1.1 — Deep SHAP & Model Serving (2026-06-22)

### Highlights
- **Deep SHAP Explanations** — Waterfall, summary/beeswarm, and dependence plots
- **Model Serving API** — Deploy models as REST endpoints with API key auth + rate limiting
- **API Key Management** — Create, list, revoke API keys per workspace/model

### Added
- `SHAPWaterfallChart.tsx` — Diverging bar chart for feature contributions
- `SHAPSummaryChart.tsx` — Beeswarm-style summary with color-coded dots
- `SHAPDependenceChart.tsx` — SVG scatter plot for feature dependence
- `ModelServingCard.tsx` — API key management, endpoint display, cURL examples
- `backend/app/services/shap_explainer.py` — Waterfall, summary, dependence computation
- `backend/app/services/api_key.py` — Key validation and rate limiting
- `backend/app/models/api_key.py` — ApiKey ORM model (hash-based, prefix, permissions)
- `backend/app/api/v1/shap.py` — SHAP endpoints
- `backend/app/api/v1/serve.py` — Model serving endpoint
- `backend/app/api/v1/api_keys.py` — CRUD endpoints for API keys
- Model Detail page: Deep Explain tab (with loading spinners + error retry), Serving tab
- Prediction Batch Detail: SHAP Explanation tab for per-prediction explanations
- 5 new dashboard components (20 total → 37)
- E2E test extended from 18 → 23 steps
- Backend test coverage: +3 test files (33 tests total)
- `GET /workspaces/{slug}/invitations` — List unaccepted invitations
- `GET /datasets/{id}/download` — Download dataset in original format

### Changed
- All 16 dashboard page.tsx files — pixel-perfect rewrites matching design mockups
- `Sidebar.tsx` — Fixed nav links, active states, user avatar from auth store
- `layout.tsx` — Wrapped children with ErrorBoundary
- `globals.css` — Added `batch-stats-grid`, `members-header-grid` responsive classes

### Fixed
- Batch SHAP explanation integration on Prediction Detail page
- Error handling with toast + retry buttons on SHAP tabs

---

## v1.0 — Initial Release (2026-06-20)

### Highlights
- Core ML platform: upload, train, predict, collaborate
- 28 dashboard routes with 40 components
- 6 ML algorithms with MLflow tracking
- Team management with 5 RBAC roles

### Added
- Auth: register, login, JWT refresh, workspace onboarding
- Data: CSV/Parquet/Excel/JSON upload, auto-profiling, cleaning reports, AI summary
- Training: Random Forest, XGBoost, LightGBM, Gradient Boosting, Logistic/Linear Regression
- MLflow experiment tracking with feature importance
- SHAP explanations (basic)
- Real-time + batch predictions with confidence scores
- What-If Analyzer with interactive sliders
- Team: 5 RBAC roles, member management, invitations, seat tracking
- 28 dashboard pages: overview, data, models, predictions, members, settings, compare
- Dark mode with system preference detection
- Responsive mobile + desktop layout
- Error boundaries, skeleton loading, toast notifications
- Docker Compose dev + prod stacks with Traefik + Let's Encrypt
- `.env.example` with 56 variables
- `scripts/seed.py` — Demo data seeder (demo user + Iris dataset + trained model)
- `scripts/e2e_test.sh` — 18-step end-to-end test
- CI pipeline (basic)
- MIT License

---

*For a complete list of files and changes, see the [GitHub releases](https://github.com/your-org/graphifai/releases).*
