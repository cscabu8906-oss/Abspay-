#!/usr/bin/env bash
# ABSPAY One-Command Hostinger VPS Deployment Script (Ubuntu 24.04)
# Deploys Backend API + Website + Admin Panel + B2B Portal + PostgreSQL Migrations + 30-Day Backups
set -euo pipefail

APP_DIR="/opt/abspay"
BACKEND_DIR="${APP_DIR}/backend"

echo "=== ABSPAY Hostinger VPS Deployment ==="

if [ ! -f "${BACKEND_DIR}/.env" ]; then
  echo "ERROR: ${BACKEND_DIR}/.env not found. Copy ${BACKEND_DIR}/.env.example to .env and configure real credentials first."
  exit 1
fi

echo "[1/5] Installing Node.js production dependencies..."
cd "${BACKEND_DIR}"
npm ci --omit=dev

echo "[2/5] Running safe non-destructive PostgreSQL migrations (preserving existing data)..."
npm run migrate

echo "[3/5] Starting/Reloading ABSPAY API & Web Server via PM2..."
if pm2 describe abspay-api >/dev/null 2>&1; then
  pm2 reload abspay-api --update-env
else
  pm2 start "${BACKEND_DIR}/src/server.js" --name abspay-api
  pm2 save
fi

echo "[4/5] Configuring 30-day automated PostgreSQL backup cron..."
chmod +x "${APP_DIR}/deploy/backup-postgres.sh"
CRON_JOB="0 2 * * * ${APP_DIR}/deploy/backup-postgres.sh >> /var/log/abspay-backup.log 2>&1"
(crontab -l 2>/dev/null | grep -v "backup-postgres.sh"; echo "${CRON_JOB}") | crontab -

echo "[5/5] Verifying local health endpoint..."
sleep 2
curl -fsS http://127.0.0.1:4000/api/v1/health
echo ""
echo "=== ABSPAY Deployment Complete! Website, Admin Panel & Android APIs are live. ==="
