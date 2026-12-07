#!/usr/bin/env bash
# Idempotent MinIO bucket bootstrap for Graphifai.
#
# WHY THIS FILE EXISTS
# --------------------
# MinIO is stateless-in-memory unless its data dir persists. If MinIO is
# restarted with an empty/removed data dir, ALL buckets disappear (this
# happened Aug 2026 — the `graphifai` bucket vanished, taking every model
# artifact and dataset upload with it; live ML predictions silently stopped).
#
# Run this after (re)creating MinIO, or any time you see
#   "NoSuchBucket" in celery.log / api.log.
#
# Usage:
#   bash scripts/minio_setup.sh
# Idempotent: safe to run any number of times.

set -euo pipefail
cd "$(dirname "$0")/.."

# ── Config (override via env, defaults match backend/.env) ──
MINIO_ENDPOINT="${S3_ENDPOINT:-http://localhost:9002}"
MINIO_ACCESS="${S3_ACCESS_KEY:-minioadmin}"
MINIO_SECRET="${S3_SECRET_KEY:-minioadmin}"
MINIO_BUCKET="${S3_BUCKET:-graphifai}"
VENV="${VENV:-backend/.venv/bin/python}"

echo "==> MinIO: $MINIO_ENDPOINT  bucket: $MINIO_BUCKET"

# 1. Wait for MinIO to accept connections (up to 15s).
for i in $(seq 1 15); do
  if curl -sf -o /dev/null "$MINIO_ENDPOINT/minio/health/live"; then
    break
  fi
  if [ "$i" = 15 ]; then
    echo "ERROR: MinIO not reachable at $MINIO_ENDPOINT (start it first)" >&2
    exit 1
  fi
  sleep 1
done
echo "==> MinIO reachable"

# 2. Create the bucket if missing (idempotent), then verify with HEAD.
"$VENV" - <<PYEOF
import boto3
from botocore.exceptions import ClientError

s3 = boto3.client(
    "s3",
    endpoint_url="${MINIO_ENDPOINT}",
    aws_access_key_id="${MINIO_ACCESS}",
    aws_secret_access_key="${MINIO_SECRET}",
    region_name="us-east-1",
)

try:
    s3.head_bucket(Bucket="${MINIO_BUCKET}")
    print("==> bucket '${MINIO_BUCKET}' already exists")
except ClientError as e:
    code = e.response.get("Error", {}).get("Code", "")
    if code in ("404", "NoSuchBucket", "NotFound"):
        s3.create_bucket(Bucket="${MINIO_BUCKET}")
        print("==> bucket '${MINIO_BUCKET}' created")
    else:
        raise

# Verify writability with a round-trip probe.
probe = "__bootstrap_probe__"
s3.put_object(Bucket="${MINIO_BUCKET}", Key=probe, Body=b"ok")
body = s3.get_object(Bucket="${MINIO_BUCKET}", Key=probe)["Body"].read()
assert body == b"ok", "probe read-back mismatch"
s3.delete_object(Bucket="${MINIO_BUCKET}", Key=probe)
print("==> bucket '${MINIO_BUCKET}' read/write verified OK")
PYEOF

echo "==> Done. Model artifacts + uploads will now persist under ${MINIO_BUCKET}."
echo "    NOTE: previously stored artifacts are NOT recoverable after a data-dir wipe;"
echo "    retrain models (or re-upload datasets) as needed."
