#!/bin/bash
set -e

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_DIR="./backups"
mkdir -p "$BACKUP_DIR"

echo "Backing up database..."
docker compose exec -T postgres pg_dump -U graphifai graphifai > "$BACKUP_DIR/db_$TIMESTAMP.sql"

echo "Backing up MinIO data..."
docker compose exec minio mc alias local http://localhost:9000 minioadmin minioadmin
docker compose exec minio mc mirror local/graphifai "$BACKUP_DIR/minio_$TIMESTAMP/"

echo "Backup complete: $BACKUP_DIR/db_$TIMESTAMP.sql"
