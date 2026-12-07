# Contributing to Graphifai

First off, thank you for considering contributing! Graphifai is a community-driven project and we welcome all contributions — bug fixes, new features, documentation, and ideas.

## Code of Conduct

- Be respectful and inclusive
- Focus on what's best for the community
- Show empathy towards other community members

## Architecture Overview

Graphifai is a monorepo with two main applications:

```
graphifai/
├── backend/          # FastAPI + SQLAlchemy async + Celery
├── frontend/         # Next.js 16 + React 19 + Tailwind CSS
├── scripts/          # E2E test scripts and seed data
├── .github/          # CI/CD workflows
├── docker-compose.yml
├── deploy.md
└── railway.json
```

### Backend (`backend/`)

| Directory | Purpose |
|-----------|---------|
| `app/api/v1/` | FastAPI route handlers (auth, workspaces, datasets, models, predictions) |
| `app/core/` | Config, security (JWT), logging |
| `app/db/` | Database session management |
| `app/middleware/` | CORS, rate limiting, audit logging |
| `app/models/` | SQLAlchemy ORM models (User, Workspace, Dataset, Model, Prediction, etc.) |
| `app/schemas/` | Pydantic request/response schemas |
| `app/services/` | Business logic (LLM, profiling, storage, training) |
| `app/tasks/` | Celery background tasks (analysis, training, batch prediction) |
| `tests/` | Pytest test suite (33+ tests) |

### Frontend (`frontend/`)

| Directory | Purpose |
|-----------|---------|
| `src/app/(auth)/` | Login, Signup pages |
| `src/app/(dashboard)/` | All workspace pages (16 routes) |
| `src/components/dashboard/` | 40 domain-specific components |
| `src/components/shared/` | Sidebar, ErrorBoundary, ThemeToggle |
| `src/components/ui/` | shadcn/ui primitives |
| `src/hooks/` | useAuth, usePermissions, useWorkspace |
| `src/lib/` | API client, utils, Zod validations |
| `src/stores/` | Zustand auth + workspace stores |

## Getting Started

### Prerequisites

- Python 3.12+, Node.js 22+, pnpm
- Docker (for PostgreSQL, Redis, MinIO)

### Setup

```bash
git clone https://github.com/your-org/graphifai.git
cd graphifai

# Start infrastructure
docker compose up -d postgres redis minio

# Backend
cd backend
pip install -r requirements.txt
alembic upgrade head
python3 -m uvicorn app.main:app --reload &

# Frontend
cd ../frontend
pnpm install
pnpm dev
```

## How to Contribute

### Reporting Bugs

1. Check existing issues to avoid duplicates
2. Use the bug report template
3. Include: OS, Python/Node versions, steps to reproduce, expected vs actual behavior

### Suggesting Features

1. Check existing issues and discussions
2. Describe the problem you're solving, not just the solution
3. Include mockups or examples if applicable

### Pull Requests

1. Fork the repo and create a branch: `git checkout -b feature/my-feature`
2. Follow code conventions (see below)
3. Add tests for any new functionality
4. Run the full test suite: `cd backend && pytest tests/ -v`
5. TypeScript check: `cd frontend && npx tsc --noEmit`
6. Push and open a PR against `main`

## Adding a New ML Algorithm

### 1. Backend: Register the algorithm

Edit `backend/app/tasks/training.py` — add an entry in `_build_model()`:

```python
def _build_model(algorithm: str, params: dict, task: ModelTask):
    if algorithm == "my_new_algo":
        from sklearn.ensemble import SomeClassifier, SomeRegressor
        return SomeClassifier(**params) if task == ModelTask.CLASSIFICATION else SomeRegressor(**params)
    ...
```

### 2. Backend: Update schemas

Update `backend/app/schemas/model.py` — mention the new algorithm in the `TrainConfig.algorithm` field description.

### 3. Frontend: Add to algorithm picker

Update `frontend/src/app/(dashboard)/w/[workspaceSlug]/models/train/page.tsx` — add the new algorithm to the `ALGORITHMS` list.

### 4. Add tests

```python
def test_build_my_new_algo():
    from app.tasks.training import _build_model
    model = _build_model("my_new_algo", {}, "classification")
    assert model is not None
```

## Adding a New API Endpoint

1. Create the route handler in `backend/app/api/v1/`
2. Add Pydantic schemas in `backend/app/schemas/`
3. Register the router in `backend/app/api/v1/router.py`
4. Add RBAC permission if needed via `RBACRequire("permission_name")`
5. Add tests in `backend/tests/`

## Adding a New Frontend Page

1. Create `page.tsx` in the appropriate route group under `src/app/`
2. Use `"use client"` for interactive pages
3. Use TanStack Query for data fetching via `apiClient`
4. Use the `usePermissions` hook for role-based UI gating
5. Add skeleton loading state (use existing `Skeleton` component)
6. Add error handling with `toast.error()` from Sonner

## Code Conventions

### Backend
- Use `async def` for all route handlers
- All models use UUID primary keys
- All responses follow `{ "data": ..., "meta": { "total", "offset", "limit" } }` format
- Errors follow `{ "detail": "...", "code": "..." }` format
- Use `values_callable=lambda x: [e.value for e in x]` on SQLAlchemy Enum columns
- All Dockerfiles use `python:3.12-slim`

### Frontend
- Use `"use client"` directive for client components
- Use `cn()` from `lib/utils` for className merging
- Use `formatBytes()` and `formatDate()` from `lib/utils` for display formatting
- All API responses are `snake_case` — match Pydantic schema field names
- Use `pnpm` (not npm) for package management

## Running Tests

```bash
# Backend unit tests (no external services needed for most tests)
cd backend && python3 -m pytest tests/ -v

# Full E2E test (requires running stack)
bash scripts/e2e_test.sh

# TypeScript check
cd frontend && npx tsc --noEmit

# Frontend build
cd frontend && pnpm build
```

## Project Structure

```
graphifai/
├── backend/
│   ├── app/
│   │   ├── api/v1/          # Route handlers
│   │   ├── core/            # Config, security, logging
│   │   ├── db/              # Database session
│   │   ├── middleware/       # CORS, rate limiting, audit
│   │   ├── models/          # SQLAlchemy ORM models
│   │   ├── schemas/         # Pydantic request/response schemas
│   │   ├── services/        # Business logic
│   │   └── tasks/           # Celery background tasks
│   ├── tests/               # Pytest tests
│   └── alembic/             # Database migrations
├── frontend/
│   └── src/
│       ├── app/             # Next.js App Router
│       ├── components/      # Dashboard, shared, UI components
│       ├── hooks/           # React hooks
│       ├── lib/             # Utilities and API client
│       └── stores/          # Zustand state stores
├── scripts/                 # Seed data and E2E test
├── .github/workflows/       # CI/CD
└── deploy.md                # Deployment guide
```

## Acknowledgments

Graphifai was built with support from:

- **FastAPI** — Modern Python web framework
- **Next.js** — React framework for production
- **SQLAlchemy** — Python SQL toolkit
- **Celery** — Distributed task queue
- **scikit-learn** — Machine learning library
- **XGBoost / LightGBM** — Gradient boosting frameworks
- **AutoGluon** — Automated machine learning
- **FLAML** — Fast and lightweight AutoML
- **SHAP** — Model interpretability
- **MLflow** — ML experiment tracking
- **shadcn/ui** — UI component library
- **TanStack Query** — Data fetching library
- **Zustand** — State management
- **All open source contributors** whose libraries make this possible

## License

[MIT](LICENSE)
