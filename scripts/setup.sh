#!/bin/bash
set -e

echo "=== Graphifai Setup ==="

# Check prerequisites
command -v node >/dev/null 2>&1 || { echo "Node.js required"; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "Python 3 required"; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Docker required"; exit 1; }

# Copy env file
if [ ! -f .env ]; then
    cp .env.example .env
    echo "Created .env from .env.example - edit with your settings"
fi

# Install frontend deps
echo "Installing frontend dependencies..."
cd frontend && npm install && cd ..

# Install backend deps
echo "Installing backend dependencies..."
cd backend && pip install -r requirements.txt && cd ..

# Start infrastructure
echo "Starting infrastructure (Postgres, Redis, MinIO)..."
docker compose up -d postgres redis minio
sleep 5

# Run migrations
echo "Running database migrations..."
cd backend && alembic upgrade head && cd ..

# Seed data
echo "Seeding development data..."
python scripts/seed.py

echo ""
echo "=== Setup Complete ==="
echo "Run 'docker compose up -d' to start all services"
echo "Run 'cd backend && uvicorn app.main:app --reload' to start the API"
echo "Run 'cd frontend && npm run dev' to start the frontend"
