# Graphifai Architecture

## Overview

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  Next.js 16  │────►│  FastAPI     │────►│  PostgreSQL  │
│  Frontend    │     │  :8000       │     │  :5432       │
│  :3000       │◄────│              │◄────│              │
└──────────────┘     └──────┬───────┘     └──────────────┘
                            │
                     ┌──────▼───────┐     ┌──────────────┐
                     │  Celery      │────►│  Redis :6379 │
                     │  Worker      │     └──────────────┘
                     └──────┬───────┘
                            │
                     ┌──────▼───────┐
                     │  MinIO/S3    │
                     │  :9000       │
                     └──────────────┘
```

## Main Components

### Frontend (`frontend/`)
- **App Router** with route groups: `(auth)` for login/signup, `(onboarding)` for workspace creation, `(dashboard)` for the main app
- **Auth**: Zustand store persisted to localStorage (`accessToken`, `refreshToken`). No NextAuth. Tokens are sent as `Authorization: Bearer` headers via `apiClient`.
- **Data fetching**: TanStack Query for server state. `apiClient` singleton wraps `fetch` with JWT auto-refresh (401 → refresh → queue concurrent requests → retry).
- **Permissions**: `usePermissions` hook derives allowed actions from the user's role in the current workspace. Mirrors backend permission matrix.
- **UI**: shadcn/ui components (with native React 19 replacements for Select, Tabs, Slot to avoid npm registry issues). Tailwind CSS. Dark mode via `next-themes`.

### Backend (`backend/`)
- **FastAPI** with async endpoints, Pydantic v2 schemas, SQLAlchemy 2.x async ORM.
- **Route structure**: `app/api/v1/` — one file per resource (auth, workspaces, datasets, models, predictions).
- **Dependencies**: `app/api/deps.py` — reusable FastAPI dependencies for auth (`get_current_user`), RBAC (`RBACRequire`), pagination.
- **Services**: `app/services/` — business logic (LLM, profiling, storage, charts, cleaning, audit, auth, workspace). Thin routes, fat services.
- **Models**: `app/models/` — SQLAlchemy ORM models. All use UUID PKs + `TimestampMixin` (`created_at`, `updated_at`).
- **Celery tasks**: `app/tasks/` — analysis (profiling), training (model fit + SHAP), prediction (batch inference). All async execution via Redis broker.

### Data Flow

```
User uploads CSV:
  Frontend → POST /api/v1/datasets/upload → MinIO/S3 (raw file)
    → POST /api/v1/datasets/{id}/analyze → Celery task
      → Worker reads from S3 → pandas profiling → saves stats to DB
        → Frontend polls GET /api/v1/datasets/{id} until status='ready'

User trains model:
  Frontend → POST /api/v1/models/train → Celery task
    → Worker loads data → splits train/test → fits model
    → Computes SHAP values → logs to MLflow → saves model to S3
    → Frontend polls GET /api/v1/models/{id} until status='ready'

User predicts:
  Realtime: POST /api/v1/predictions/realtime → FastAPI loads model → predict → return
  Batch: POST /api/v1/predictions/batch → Celery task → saves results to DB
    → Frontend polls GET /api/v1/predictions/{batchId} until status='complete'
```

### RBAC Enforcement

5 roles with strict hierarchy: `owner` > `admin` > `modeler` > `analyst` > `viewer`.

**Backend** (`app/api/deps.py`):
```python
class RBACRequire:
    def __init__(self, permission: str):
        self.permission = permission

    async def __call__(self, ...) -> Membership:
        # Checks user's role in workspace against permission matrix
        # Raises 403 if insufficient
```

**Frontend** (`hooks/usePermissions.ts`):
```ts
function usePermissions() {
  const { role } = useWorkspaceStore();
  return {
    canUploadData: role >= 3,  // modeler+
    canManageMembers: role >= 4,  // admin+
    canTrainModels: role >= 3,  // modeler+
    // ... derived from same matrix
  };
}
```

The matrix:

| Permission | viewer | analyst | modeler | admin | owner |
|-----------|--------|---------|---------|-------|-------|
| View data & predictions | ✓ | ✓ | ✓ | ✓ | ✓ |
| Upload datasets | | | ✓ | ✓ | ✓ |
| Train models | | | ✓ | ✓ | ✓ |
| Deploy models | | | ✓ | ✓ | ✓ |
| Manage members | | | | ✓ | ✓ |
| Delete workspace | | | | | ✓ |

## Key Design Decisions

- **Zustand + localStorage for auth** — no NextAuth dependency. Simpler, tokens survive page refresh, works with any backend.
- **Celery for all ML work** — training, batch predictions, dataset profiling are async. Prevents request timeouts. 3-second polling on frontend.
- **S3-compatible storage** — MinIO for dev, AWS S3 or Backblaze B2 for prod. No filesystem coupling. Same code path for both.
- **MLflow with SQLite fallback** — remote MLflow server when available (docker-compose), otherwise falls back to local `sqlite:///mlflow.db`. Makes the platform work without extra infrastructure.
- **SHAP values in JSONB** — stored directly on the Model ORM record instead of a separate file in S3. Simpler retrieval for the frontend.
- **pnpm required** — npm registry is missing transitive Radix UI deps. The build will fail with npm.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 16, React 19, TypeScript 6, Tailwind CSS 4, TanStack Query 5, Recharts 2 |
| Backend | FastAPI 0.138, Python 3.12, SQLAlchemy 2.x async, Pydantic v2 |
| Database | PostgreSQL 18 via asyncpg |
| Queue | Redis 8, Celery 6 |
| Storage | MinIO / AWS S3 / Backblaze B2 |
| ML | scikit-learn 1.9, XGBoost 2.1, LightGBM 4.6, FLAML 2.6, SHAP |
| Tracking | MLflow 2.15 (SQLite or PostgreSQL backend) |
