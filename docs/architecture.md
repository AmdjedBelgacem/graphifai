# Architecture Overview

## System Design

Graphifai follows a microservices architecture with clear separation:

- **Frontend**: Next.js 16 (App Router, SSR, ISR)
- **API Gateway**: FastAPI (async, typed)
- **Task Queue**: Celery + Redis for ML workloads
- **Storage**: MinIO/S3 for files, PostgreSQL for structured data
- **ML Tracking**: MLflow for experiment management
- **AI**: LLM integration via OpenAI-compatible SDK

## Data Flow

1. User uploads dataset via frontend
2. FastAPI validates and streams to MinIO
3. Celery worker triggers analysis pipeline
4. Pipeline: profile -> clean -> LLM summary -> store results
5. User trains model (AutoML/manual)
6. Celery worker trains + logs to MLflow
7. Predictions served via API or batch
