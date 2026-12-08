#!/usr/bin/env bash
# Deploy the hosted test deployment (Vercel + Supabase). Local Docker is not touched.
#
#   deploy/vercel/deploy.sh api [vercel deploy options…]   # FastAPI + queue worker → project graphifai-api
#   deploy/vercel/deploy.sh web [vercel deploy options…]   # Next.js                → project graphifai-web
#
# The API is deployed from a folder built here (deploy/vercel/.build/api): backend/app, alembic.ini,
# scripts/hosted_setup.py and the files in deploy/vercel/api. Nothing else of backend/ is uploaded
# (no .env, storage, mlruns, models or virtualenv). The Vercel link of each project is kept in
# deploy/vercel/<project>/.vercel and frontend/.vercel (gitignored).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/deploy/vercel"
target="${1:-}"; shift || true

case "$target" in
  api)
    OUT="$HERE/.build/api"
    rm -rf "$OUT" && mkdir -p "$OUT/scripts"
    rsync -a --exclude '__pycache__' --exclude '*.pyc' "$ROOT/backend/app" "$OUT/"
    cp "$ROOT/backend/alembic.ini" "$OUT/"
    cp "$ROOT/backend/scripts/hosted_setup.py" "$OUT/scripts/"
    cp "$HERE/api/pyproject.toml" "$HERE/api/vercel.json" "$HERE/api/setup-requirements.txt" "$HERE/api/.vercelignore" "$OUT/"
    [ -d "$HERE/api/.vercel" ] && cp -R "$HERE/api/.vercel" "$OUT/"
    cd "$OUT"
    vercel deploy --prod "$@"
    rm -rf "$HERE/api/.vercel" && cp -R "$OUT/.vercel" "$HERE/api/"
    ;;
  web)
    cd "$ROOT/frontend"
    vercel deploy --prod "$@"
    ;;
  *)
    echo "usage: $0 api|web [vercel deploy options…]" >&2
    exit 2
    ;;
esac
