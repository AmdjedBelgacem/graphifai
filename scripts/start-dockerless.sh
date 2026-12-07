#!/usr/bin/env bash
set -euo pipefail

# ── Graphifai — Dockerless One-Command Startup ──
# Usage: bash scripts/start-dockerless.sh [--seed]
#
# Starts everything without Docker:
#   Backend API  → http://localhost:8000/docs
#   Celery       → background worker
#   Frontend     → http://localhost:3000
#
# Requires: Python 3.12, Node 22, pnpm, and running Postgres+Redis
# Infra can be via brew services, manual start, or already running.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$SCRIPT_DIR/.."
cd "$PROJECT_DIR"

SEED=false
[[ "${1:-}" == "--seed" ]] && SEED=true

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║    Graphifai — Dockerless Startup       ║"
echo "╚══════════════════════════════════════════╝"
echo ""

# ── 1. Prerequisites ──
echo "[1/5] Checking prerequisites..."

if ! command -v python3 &>/dev/null; then echo "  ✗ python3 not found"; exit 1; fi
echo "  ✓ python3 $(python3 --version | cut -d' ' -f2)"

if ! command -v node &>/dev/null; then echo "  ✗ node not found"; exit 1; fi
echo "  ✓ node $(node --version)"

if ! command -v pnpm &>/dev/null; then echo "  ✗ pnpm not found (install: npm i -g pnpm)"; exit 1; fi
echo "  ✓ pnpm $(pnpm --version)"

# ── 2. Environment ──
echo ""
echo "[2/5] Setting up environment..."
if [ ! -f .env ]; then
  cp .env.example .env
  echo "  ✓ Created .env from .env.example"
else
  echo "  ✓ .env already exists"
fi

# Source .env (silently)
set -a; source .env 2>/dev/null || true; set +a

# ── 3. Start / check infrastructure ──
echo ""
echo "[3/5] Checking infrastructure..."

check_port() {
  local port="$1" name="$2"
  if lsof -i :"$port" -P 2>/dev/null | grep -q LISTEN; then
    echo "  ✓ $name (port $port) already running"
    return 0
  fi
  return 1
}

start_brew_service() {
  local name="$1"
  if command -v brew &>/dev/null; then
    if brew services list 2>/dev/null | grep -q "^${name}.*started"; then
      echo "  ✓ $name already running via brew"
      return 0
    fi
    echo "  Starting $name via brew..."
    brew services start "$name" 2>/dev/null && {
      echo "  ✓ $name started"
      return 0
    }
  fi
  return 1
}

# PostgreSQL
check_port 5432 "PostgreSQL" || start_brew_service "postgresql@18" || start_brew_service "postgresql" || \
  echo "  ⚠ PostgreSQL not running. Start it manually, then re-run."

# Redis
check_port 6379 "Redis" || start_brew_service "redis" || \
  echo "  ⚠ Redis not running. Start it manually, then re-run."

# MinIO (optional — only check if port 9000 is open)
check_port 9000 "MinIO" || echo "  ⚠ MinIO not running. File uploads will fail."

# ── 4. Install deps & run migrations ──
echo ""
echo "[4/5] Setting up backend..."

BACKEND_DIR="$PROJECT_DIR/backend"
FRONTEND_DIR="$PROJECT_DIR/frontend"

if [ ! -d "$BACKEND_DIR/.venv" ]; then
  echo "  Setting up Python venv..."
  python3 -m venv "$BACKEND_DIR/.venv"
fi
source "$BACKEND_DIR/.venv/bin/activate"

echo "  Installing Python dependencies..."
pip install -q -r "$BACKEND_DIR/requirements.txt"

echo "  Running migrations..."
(cd "$BACKEND_DIR" && alembic upgrade head 2>&1 | tail -3)

# ── 5. Start services ──
echo ""
echo "[5/5] Starting services..."

# Kill leftover processes on our ports
lsof -ti:8000 2>/dev/null | xargs kill -9 2>/dev/null || true

# Start API (run from backend dir so imports resolve)
echo "  Starting API (port 8000)..."
cd "$BACKEND_DIR"
nohup python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload --log-level info \
  > "$PROJECT_DIR/logs/api.log" 2>&1 &
API_PID=$!

# Start Celery worker
echo "  Starting Celery worker..."
nohup python3 -m celery -A app.tasks.celery_app worker -l info -c 2 \
  > "$PROJECT_DIR/logs/celery.log" 2>&1 &
CELERY_PID=$!
cd "$PROJECT_DIR"

# Seed demo data
if [ "$SEED" = true ]; then
  echo "  Seeding demo data..."
  PYTHONPATH="$BACKEND_DIR" python3 "$PROJECT_DIR/scripts/seed.py" 2>&1 | grep -v "^$"
fi

# Start frontend
echo "  Starting frontend (port 3000)..."
if [ ! -d "$FRONTEND_DIR/node_modules" ]; then
  echo "  Installing frontend dependencies..."
  (cd "$FRONTEND_DIR" && pnpm install)
fi
nohup pnpm --prefix "$FRONTEND_DIR" dev \
  > "$PROJECT_DIR/logs/frontend.log" 2>&1 &
FRONTEND_PID=$!

# ── Done ──
echo ""
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║              Graphifai is Running!                         ║"
echo "╠══════════════════════════════════════════════════════════════╣"
echo "║                                                            ║"
echo "║  Frontend   → http://localhost:3000                         ║"
echo "║  API Docs   → http://localhost:8000/docs                    ║"
echo "║                                                            ║"
echo "║  Demo login: demo@graphifai.com / demo1234                  ║"
echo "║                                                            ║"
echo "║  Logs:  tail -f logs/{api,celery,frontend}.log             ║"
echo "║  Stop:  kill $API_PID $CELERY_PID $FRONTEND_PID            ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo ""
