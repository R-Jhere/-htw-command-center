#!/usr/bin/env bash
set -euo pipefail

# Consistent PostgreSQL backup for Docker Compose deployment with verification and off-VM upload.
# Loads credentials from .env without printing them.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

if [[ -f ".env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"

BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/.data/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
TS="$(date -u +%Y%m%d-%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/htw-${POSTGRES_DB}-${TS}.dump"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

docker compose exec -T postgres pg_dump \
  -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" \
  --format=custom \
  --no-owner \
  --no-acl > "$BACKUP_FILE"

chmod 600 "$BACKUP_FILE"

# Verify archive readability without touching live data
pg_restore --list "$BACKUP_FILE" >/dev/null

echo "Verified PostgreSQL backup created: $BACKUP_FILE"

if [[ -n "${BACKUP_S3_URI:-}" ]]; then
  if ! command -v aws >/dev/null 2>&1; then
    echo "ERROR: BACKUP_S3_URI is set but aws CLI is not installed." >&2
    exit 1
  fi
  TARGET="${BACKUP_S3_URI%/}/$(basename "$BACKUP_FILE")"
  EXTRA_ARGS=()
  if [[ -n "${S3_ENDPOINT:-}" ]]; then
    EXTRA_ARGS+=(--endpoint-url "$S3_ENDPOINT")
  fi
  aws s3 cp "$BACKUP_FILE" "$TARGET" --sse AES256 "${EXTRA_ARGS[@]}"
  echo "Uploaded verified backup off-VM to S3."
fi

find "$BACKUP_DIR" -type f -name 'htw-*.dump' -mtime +"$RETENTION_DAYS" -delete
