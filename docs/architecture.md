# Graphifai Architecture

## System Design

### Frontend (Next.js 16)
- App Router with route groups: `(auth)`, `(onboarding)`, `(dashboard)`, `(admin)`
- Server Actions for mutations, TanStack Query for data fetching
- Zustand for global state (auth, workspace)
- shadcn/ui components with Radix primitives
- Dark mode via next-themes

### Backend (FastAPI)
- Async endpoints with SQLAlchemy 2.x async sessions
- RBAC enforced via FastAPI dependency injection
- Celery workers for ML training, analysis, predictions
- MLflow for experiment tracking and model registry
- MinIO/S3 for file storage with presigned URLs

### Data Flow
1. User uploads dataset -> stored in MinIO -> Celery analyzes (profiling, cleaning, LLM summary)
2. User configures model -> Celery trains (AutoML or manual) -> MLflow tracks -> artifact stored in MinIO
3. User runs predictions -> Celery batch inference -> results stored in MinIO

### Security
- JWT access/refresh tokens (15min/7day)
- RBAC with 5 roles: Owner, Admin, Modeler, Analyst, Viewer
- File validation (MIME types, SHA-256 hashing, 500MB limit)
- Rate limiting via slowapi
- Audit logging for all data access
- PII detection at upload

### Key Technologies
- Python 3.14 + FastAPI 0.138
- Next.js 16 + React 19 + TypeScript 6
- PostgreSQL 18 + SQLAlchemy 2.x async
- Redis 8 + Celery 5.5
- MinIO/S3 + MLflow 2.20
- Docker Compose with 9 services
