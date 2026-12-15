#!/usr/bin/env bash
# ABSPAY Automated PostgreSQL Backup with 30-Day Retention
# Install via cron: 0 2 * * * /opt/abspay/deploy/backup-postgres.sh >> /var/log/abspay-backup.log 2>&1

set -euo pipefail

BACKUP_DIR="/var/backups/abspay/postgres"
RETENTION_DAYS=30
DB_NAME="${PGDATABASE:-abspay_prod}"
DB_USER="${PGUSER:-abspay_user}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_FILE="${BACKUP_DIR}/abspay_${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

echo "[$(date -Iseconds)] Starting PostgreSQL backup for ${DB_NAME}..."
pg_dump -U "$DB_USER" -h 127.0.0.1 --no-owner --format=plain "$DB_NAME" | gzip -9 > "$BACKUP_FILE"
chmod 600 "$BACKUP_FILE"

echo "[$(date -Iseconds)] Pruning backups older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -type f -name "abspay_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

echo "[$(date -Iseconds)] Backup completed: ${BACKUP_FILE}"
