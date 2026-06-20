# Graphifai

**Collaborative Data Science Platform**

Build, train, and deploy machine learning models collaboratively. Upload datasets, get AI-powered insights, train models with AutoML, and make predictions — all with role-based access control, audit logging, and a modern dark-mode UI.

## Architecture

```
┌─────────────┐     ┌──────────┐     ┌──────────────────┐
│  Next.js 16  │────▶│  FastAPI  │────▶│   PostgreSQL 18  │
│  (Vercel)    │     │  (Fly.io) │     │   + Redis 8      │
└─────────────┘     └────┬─────┘     └──────────────────┘
                         │
                    ┌────▼─────┐     ┌──────────────────┐
                    │  Celery   │────▶│   MinIO / S3     │
                    │  Worker   │     │   + MLflow       │
                    └──────────┘     └──────────────────┘
```

## Quick Start

```bash
cp .env.example .env
docker compose up -d
```

Or for local development:

```bash
cd backend && pip install -r requirements.txt && uvicorn app.main:app --reload
cd frontend && npm install && npm run dev
```

Open http://localhost:3000

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 16, React 19, TypeScript 6, Tailwind CSS 4, shadcn/ui |
| Backend | FastAPI 0.138 (Python 3.14), SQLAlchemy 2.x + Alembic |
| ML | scikit-learn 1.9, FLAML, AutoGluon, Optuna, SHAP |
| Queue | Celery + Redis 8 |
| Storage | MinIO / S3, MLflow |
| Auth | NextAuth.js v5, JWT + OAuth |
| Infra | Docker Compose, Traefik |

## Project Structure

```
graphifai/
├── backend/       # FastAPI application
│   ├── app/
│   │   ├── api/       # Route handlers
│   │   ├── core/      # Config, security
│   │   ├── db/        # Database session
│   │   ├── models/    # SQLAlchemy ORM models
│   │   ├── schemas/   # Pydantic schemas
│   │   ├── services/  # Business logic
│   │   └── tasks/     # Celery background jobs
│   └── alembic/       # Database migrations
├── frontend/      # Next.js application
│   └── src/
│       ├── app/        # App Router pages
│       ├── components/ # React components
│       ├── hooks/      # Custom hooks
│       ├── lib/        # Utilities, API client
│       └── stores/     # Zustand state management
├── mlflow/        # MLflow tracking server
├── scripts/       # Utility scripts
└── docs/          # Documentation
```

## License

MIT
