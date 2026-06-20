#!/bin/bash
set -euo pipefail

BACKUP_DIR="./backups"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
DB_NAME="${DB_NAME:-graphifai}"
DB_USER="${DB_USER:-graphifai}"

mkdir -p "$BACKUP_DIR"

echo "Backing up database..."
pg_dump -U "$DB_USER" "$DB_NAME" > "$BACKUP_DIR/db_$TIMESTAMP.sql"
gzip "$BACKUP_DIR/db_$TIMESTAMP.sql"

echo "Backup complete: $BACKUP_DIR/db_$TIMESTAMP.sql.gz"
