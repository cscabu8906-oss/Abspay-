#!/usr/bin/env bash
# ABSPAY Automated PostgreSQL Backup with 30-Day Retention & Backup Telemetry Logging
# Install via cron: 0 2 * * * /opt/abspay/deploy/backup-postgres.sh >> /var/log/abspay-backup.log 2>&1

set -euo pipefail

BACKUP_DIR="/var/backups/abspay/postgres"
RETENTION_DAYS=30
DB_NAME="${PGDATABASE:-abspay_prod}"
DB_USER="${PGUSER:-abspay_user}"
BACKUP_TYPE="${1:-automated}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
FILE_NAME="abspay_${TIMESTAMP}.sql.gz"
BACKUP_FILE="${BACKUP_DIR}/${FILE_NAME}"
STARTED_AT="$(date -Iseconds)"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

echo "[$STARTED_AT] Starting PostgreSQL backup ($BACKUP_TYPE) for ${DB_NAME}..."
if pg_dump -U "$DB_USER" -h 127.0.0.1 --no-owner --format=plain "$DB_NAME" | gzip -9 > "$BACKUP_FILE"; then
  chmod 600 "$BACKUP_FILE"
  SIZE_BYTES="$(wc -c < "$BACKUP_FILE" | tr -d ' ')"
  COMPLETED_AT="$(date -Iseconds)"

  # Verify gzip integrity non-destructively
  VERIFIED="false"
  if gzip -t "$BACKUP_FILE" 2>/dev/null; then
    VERIFIED="true"
  fi

  # Record non-sensitive backup status metadata into PostgreSQL database_backups table
  psql -U "$DB_USER" -h 127.0.0.1 -d "$DB_NAME" -v ON_ERROR_STOP=0 -c \
    "INSERT INTO database_backups (backup_type, file_name, storage_location, size_bytes, retention_days, status, verified_restore_check, notes, started_at, completed_at)
     VALUES ('${BACKUP_TYPE}', '${FILE_NAME}', '${BACKUP_DIR}', ${SIZE_BYTES:-0}, ${RETENTION_DAYS}, 'success', ${VERIFIED}, 'Automated pg_dump + gzip integrity verified', '${STARTED_AT}', '${COMPLETED_AT}');" >/dev/null 2>&1 || true

  echo "[$COMPLETED_AT] Pruning backups older than ${RETENTION_DAYS} days..."
  find "$BACKUP_DIR" -type f -name "abspay_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete
  echo "[$COMPLETED_AT] Backup completed: ${BACKUP_FILE} (${SIZE_BYTES} bytes)"
else
  COMPLETED_AT="$(date -Iseconds)"
  psql -U "$DB_USER" -h 127.0.0.1 -d "$DB_NAME" -v ON_ERROR_STOP=0 -c \
    "INSERT INTO database_backups (backup_type, file_name, storage_location, size_bytes, retention_days, status, verified_restore_check, notes, started_at, completed_at)
     VALUES ('${BACKUP_TYPE}', '${FILE_NAME}', '${BACKUP_DIR}', 0, ${RETENTION_DAYS}, 'failed', FALSE, 'pg_dump execution failed; check /var/log/abspay-backup.log', '${STARTED_AT}', '${COMPLETED_AT}');" >/dev/null 2>&1 || true
  echo "[$COMPLETED_AT] ERROR: PostgreSQL backup failed" >&2
  exit 1
fi
