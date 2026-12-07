#!/usr/bin/env bash
set -euo pipefail

# ── Graphifai — One-Command Startup (Dockerless) ──
# Usage: bash scripts/start.sh [--seed]
#
# Starts the full stack locally:
#   Frontend  → http://localhost:3000
#   API       → http://localhost:8000/docs
#   Celery    → background worker

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$SCRIPT_DIR/.."
cd "$PROJECT_DIR"

SEED=false
[[ "${1:-}" == "--seed" ]] && SEED=true

ensure_free_port() {
  local port="$1"
  if lsof -ti:"$port" &>/dev/null 2>&1; then
    echo "  ⚠ Port $port is in use. Killing process..."
    lsof -ti:"$port" | xargs kill -9 2>/dev/null || true
    sleep 1
  fi
}

cleanup() {
  echo ""
  echo "Shutting down..."
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
  echo "Done."
}
trap cleanup EXIT INT TERM

PIDS=()

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║    Graphifai — Dockerless Startup       ║"
echo "╚══════════════════════════════════════════╝"
echo ""

# ── 1. Prerequisites ──
echo "[1/5] Checking prerequisites..."

if ! command -v python3 &>/dev/null; then
  echo "  ✗ python3 not found"
  exit 1
fi
echo "  ✓ python3 $(python3 --version 2>&1 | awk '{print $2}')"

if ! command -v node &>/dev/null; then
  echo "  ✗ node not found"
  exit 1
fi
echo "  ✓ node $(node --version)"

if ! command -v pnpm &>/dev/null; then
  echo "  ✗ pnpm not found"
  exit 1
fi
echo "  ✓ pnpm $(pnpm --version)"

# ── 2. Environment ──
echo ""
echo "[2/5] Setting up environment..."

if [ ! -f .env ]; then
  if [ -f .env.example ]; then
    cp .env.example .env
    echo "  ✓ Created .env from .env.example"
  else
    echo "  ✗ No .env or .env.example found"
    exit 1
  fi
else
  echo "  ✓ .env already exists"
fi

# Ensure frontend .env has correct proxy target
if [ ! -f frontend/.env ] || ! grep -q "API_PROXY_TARGET" frontend/.env 2>/dev/null; then
  echo "NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
API_PROXY_TARGET=http://localhost:8000" > frontend/.env
  echo "  ✓ Created frontend/.env with API proxy target"
fi

# ── 3. Infrastructure ──
echo ""
echo "[3/5] Checking infrastructure..."

if lsof -i :5432 &>/dev/null 2>&1; then
  echo "  ✓ PostgreSQL (port 5432) already running"
else
  echo "  ✗ PostgreSQL is not running. Start it first: brew services start postgresql"
  exit 1
fi

if lsof -i :6379 &>/dev/null 2>&1; then
  echo "  ✓ Redis (port 6379) already running"
else
  echo "  ✗ Redis is not running. Start it first: brew services start redis"
  exit 1
fi

if lsof -i :9000 &>/dev/null 2>&1; then
  echo "  ✓ MinIO (port 9000) running"
else
  echo "  ⚠ MinIO not running. File uploads will fail."
fi

# ── 4. Backend setup ──
echo ""
echo "[4/5] Setting up backend..."

if [ ! -d backend/.venv ]; then
  echo "  Creating virtual environment..."
  python3 -m venv backend/.venv
fi
source backend/.venv/bin/activate

echo "  Installing Python dependencies..."
pip install -q -r backend/requirements.txt 2>&1 | grep -v "^$" | grep -v "already satisfied" || true

echo "  Running migrations..."
(cd backend && alembic upgrade head 2>&1 | grep -v "^$" | tail -3) || {
  echo "  ⚠ Migration failed. Check database is running and DATABASE_URL is correct."
  exit 1
}

# ── 5. Start services ──
echo ""
echo "[5/5] Starting services..."

mkdir -p logs

# API
ensure_free_port 8000
echo "  Starting API (port 8000)..."
(cd backend && nohup python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload --log-level info > ../logs/api.log 2>&1) &
PIDS+=($!)

# Wait for API health
for i in $(seq 1 30); do
  if curl -sf http://localhost:8000/health >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

if ! curl -sf http://localhost:8000/health >/dev/null 2>&1; then
  echo "  ✗ API failed to start. Check logs/api.log"
  tail -20 logs/api.log
  exit 1
fi
echo "  ✓ API ready (port 8000)"

# Celery worker (use backend/.venv Python to avoid SIGSEGV).
# macOS crash fix: prefork children SIGSEGV inside macOS Kerberos/CFPreferences
# (krb5_init_context after fork → CFPREFERENCES_IS_WAITING_FOR_SYSTEM_AND_USER_CFPREFSDS,
# confirmed via /Library/Logs/DiagnosticReports python3.13-*.ips).
#   - __CFPREFERENCES_AVOID_DAEMON=YES  → read prefs directly, no cfprefsd round-trip
#   - KRB5_CONFIG=.../.krb5-min.conf     → Kerberos skips the prefs lookup
#   - OBJC_DISABLE_INITIALIZE_FORK_SAFETY=YES → no ObjC +initialize after fork
#   - PG_GSSENC_MODE=disable             → libpq never starts a GSSAPI probe
# All are harmless on Linux.
echo "  Starting Celery worker..."
(cd backend && nohup env __CFPREFERENCES_AVOID_DAEMON=YES KRB5_CONFIG="$PWD/.krb5-min.conf" OBJC_DISABLE_INITIALIZE_FORK_SAFETY=YES PG_GSSENC_MODE=disable ./.venv/bin/python -m celery -A app.tasks.celery_app worker -l info -c 2 > ../logs/celery.log 2>&1) &
PIDS+=($!)
sleep 3
echo "  ✓ Celery worker started"

# Seed
if [ "$SEED" = true ]; then
  echo "  Seeding demo data..."
  PYTHONPATH=backend python3 scripts/seed.py 2>&1
fi

# Frontend
ensure_free_port 3200
echo "  Starting frontend (port 3200)..."
(cd frontend && nohup npx next dev --turbopack -p 3200 > ../logs/frontend.log 2>&1) &
PIDS+=($!)

# Wait for frontend
for i in $(seq 1 30); do
  if curl -sL http://localhost:3200 2>&1 | grep -q "Graphifai"; then
    break
  fi
  sleep 3
done

if ! curl -sL http://localhost:3200 2>&1 | grep -q "Graphifai"; then
  echo "  ⚠ Frontend may still be starting. Check logs/frontend.log"
  tail -10 logs/frontend.log
else
  echo "  ✓ Frontend ready (port 3200)"
fi

# ── Done ──
echo ""
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║              Graphifai is Running!                         ║"
echo "╠══════════════════════════════════════════════════════════════╣"
echo "║                                                            ║"
echo "║  Frontend   → http://localhost:3200                         ║"
echo "║  API Docs   → http://localhost:8000/docs                    ║"
echo "║                                                            ║"
echo "║  Demo login: demo@graphifai.com / demo1234                  ║"
echo "║                                                            ║"
echo "║  Logs:  tail -f logs/{api,celery,frontend}.log             ║"
echo "║  Stop:  Ctrl+C                                             ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo ""

# Block until Ctrl+C
wait
