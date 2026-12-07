#!/bin/bash
set -e

echo "Running database migration..."
cd "$(dirname "$0")/../backend"
alembic upgrade head
echo "Migration complete."
