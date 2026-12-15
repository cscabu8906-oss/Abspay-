# ABSPAY Migration 004 — Hostinger VPS Deployment & Rollback Runbook

## Overview
Migration `004_master_admin_ecosystem.sql` upgrades the centralized Hostinger VPS PostgreSQL database (`abspay_prod`) and Node.js backend to power the **ABSPAY Master Admin Control Center** across Web (`https://www.abspay.tech/admin`) and Android.

- **Non-destructive guarantee**: Zero `DROP TABLE`, `TRUNCATE`, or `DELETE FROM` statements on business tables. All existing customers, retailers, `company_admin` accounts, wallets, transactions, ledger entries, and API configs remain intact.
- **Firebase scope**: Firebase is used strictly for **Firebase Cloud Messaging (FCM)** push notifications only.

---

## 1. Pre-Deployment Backup (MANDATORY)
Before pulling code or running any migration on the Hostinger VPS (`Ubuntu 24.04 | 4GB RAM | 2 vCPU | 50GB SSD`), capture a verified PostgreSQL snapshot:

```bash
cd /opt/abspay
sudo /opt/abspay/deploy/backup-postgres.sh
# Or create an explicit pre-migration backup file:
mkdir -p /var/backups/abspay/postgres
pg_dump -U abspay_user -d abspay_prod -Fc -f /var/backups/abspay/postgres/pre_004_$(date +%Y%m%d_%H%M%S).dump
ls -lh /var/backups/abspay/postgres/
```

---

## 2. Environment Variables Check (`/opt/abspay/backend/.env`)
Verify that the following keys are present and non-empty in `/opt/abspay/backend/.env` (chmod `600`):
- `DATABASE_URL` — PostgreSQL connection string for `abspay_prod`
- `JWT_SECRET` — Strong random >= 32-character secret
- `DATA_ENCRYPTION_KEY` — Strong random >= 32-character key used for AES-256-GCM encryption of upstream API credentials, gateway keys, SMTP passwords, SMS auth keys, and HMAC secrets
- `REDIS_URL` — Local Redis connection (`redis://127.0.0.1:6379`)
- `CORS_ORIGINS` — Includes `https://www.abspay.tech` and `https://abspay.tech`

*(Never commit `.env` or `/etc/abspay/firebase-service-account.json` to Git.)*

---

## 3. Apply Migration 004 & Restart Services
```bash
cd /opt/abspay
git pull origin main

cd /opt/abspay/backend
npm ci --omit=dev

# Run idempotent migration runner (applies 004_master_admin_ecosystem.sql)
npm run migrate

# Reload PM2 Node.js API & WebSocket server cleanly
pm2 reload abspay-api --update-env
pm2 status abspay-api

# Reload Nginx if static web files changed
sudo nginx -t && sudo systemctl reload nginx
```

---

## 4. Post-Deployment Verification Checks

### PostgreSQL Verification
```bash
psql -U abspay_user -d abspay_prod -c "SELECT version, applied_at FROM schema_migrations ORDER BY applied_at DESC LIMIT 5;"
psql -U abspay_user -d abspay_prod -c "SELECT role, display_name FROM role_permissions ORDER BY role;"
psql -U abspay_user -d abspay_prod -c "\dt super_distributors sub_api_partners webhook_delivery_logs otp_delivery_logs"
```

### API & Web Verification
```bash
# 1. Health endpoint
curl -sS https://www.abspay.tech/api/v1/health

# 2. Admin panel static route
curl -I https://www.abspay.tech/admin

# 3. Verify unauthenticated admin route returns 401
curl -sS -o /dev/null -w "%{http_code}\n" https://www.abspay.tech/api/v1/admin/overview
```
Expected: `health` returns `"status":"ok"`, `/admin` returns `200`, and unauthenticated `/api/v1/admin/overview` returns `401`.

---

## 5. Rollback Procedure
Because Migration 004 is purely additive (new tables and nullable/defaulted columns), existing application code continues working even with the columns present. If you must roll back the code and schema cleanly:

1. **Rollback Application Code**:
   ```bash
   cd /opt/abspay
   git checkout <previous-verified-commit-sha>
   cd /opt/abspay/backend && npm ci --omit=dev
   pm2 reload abspay-api --update-env
   ```
2. **Optional Full Database Restore** (only if needed before new transactions occurred):
   ```bash
   pm2 stop abspay-api
   pg_restore -U abspay_user -d abspay_prod --clean --if-exists /var/backups/abspay/postgres/pre_004_<TIMESTAMP>.dump
   pm2 start abspay-api
   ```
