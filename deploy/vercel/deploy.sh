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
#
# After a successful deploy every older deployment of that project is removed (the live one is kept):
# Vercel stores each deployment's functions (~330 MB twice for the API: web function + queue worker)
# and Hobby counts them against its 10 GB Functions Storage. KEEP_OLD_DEPLOYMENTS=1 skips this.
set -euo pipefail

# Global vercel options from the arguments (--global-config, --scope, --token), for ls / rm.
global_opts() {
  local out=() take=""
  for a in "$@"; do
    if [ -n "$take" ]; then out+=("$a"); take=""; continue; fi
    case "$a" in
      --global-config|-Q|--scope|-S|--token|-t) out+=("$a"); take=1 ;;
      --global-config=*|--scope=*|--token=*) out+=("$a") ;;
    esac
  done
  printf '%s\n' "${out[@]+"${out[@]}"}"
}

prune() {  # prune <project> <args…>: remove every deployment but the newest ready production one
  [ "${KEEP_OLD_DEPLOYMENTS:-}" = 1 ] && return 0
  local project="$1"; shift
  local opts=(); while IFS= read -r o; do [ -n "$o" ] && opts+=("$o"); done < <(global_opts "$@")
  vercel ls "$project" --format json "${opts[@]+"${opts[@]}"}" 2>/dev/null | python3 -c '
import json, sys
d = sorted(json.load(sys.stdin)["deployments"], key=lambda x: -x["createdAt"])
live = next((x for x in d if x["state"] == "READY" and x.get("target") == "production"), None)
for x in d:
    if live is not None and x is not live:
        print(x["url"])' | while read -r url; do
    echo "removing old deployment $url"
    vercel rm "$url" --safe --yes "${opts[@]+"${opts[@]}"}" >/dev/null 2>&1 || echo "  (could not remove $url)"
  done
}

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
    prune graphifai-api "$@"
    ;;
  web)
    cd "$ROOT/frontend"
    vercel deploy --prod "$@"
    prune graphifai-web "$@"
    ;;
  *)
    echo "usage: $0 api|web [vercel deploy options…]" >&2
    exit 2
    ;;
esac
