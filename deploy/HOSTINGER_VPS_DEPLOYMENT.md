# ABSPAY Hostinger VPS Deployment Guide (Ubuntu 24.04 | 4GB RAM | 2 vCPU | 50GB SSD)

## 1. Initial Server Hardening & Dependencies
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ufw fail2ban nginx certbot python3-certbot-nginx postgresql postgresql-contrib redis-server curl git

# UFW Firewall
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

## 2. PostgreSQL 16 Database Setup (Single Source of Truth)
```bash
sudo -u postgres psql <<'SQL'
CREATE USER abspay_user WITH PASSWORD 'CHANGE_TO_STRONG_PASSWORD';
CREATE DATABASE abspay_prod OWNER abspay_user;
GRANT ALL PRIVILEGES ON DATABASE abspay_prod TO abspay_user;
SQL
```

## 3. Deploy ABSPAY Backend & Web Platform
```bash
sudo mkdir -p /opt/abspay /etc/abspay /var/backups/abspay/postgres
cd /opt/abspay
# Clone or upload this repository here
cd /opt/abspay/backend
npm ci --omit=dev
cp .env.example .env
# Edit .env with real PostgreSQL, Redis, DLT SMS, Hostinger SMTP, Payment Gateway, Recharge/BBPS keys
# Place Firebase Admin JSON (FCM ONLY) at /etc/abspay/firebase-service-account.json
chmod 600 .env /etc/abspay/firebase-service-account.json

# Run safe non-destructive schema migration (preserves all existing production data)
npm run migrate

# Bootstrap initial Super Admin (set your own email & strong password in shell env; never commit secrets)
ADMIN_EMAIL="your-admin-email@example.com" ADMIN_PASSWORD="YOUR_STRONG_PASSWORD" npm run seed-admin
# Admin panel URL after deployment: https://www.abspay.tech/admin
```

## 4. Process Manager (PM2) & Automated 30-Day Backups
```bash
sudo npm install -g pm2
pm2 start /opt/abspay/backend/src/server.js --name abspay-api
pm2 save
pm2 startup

# 30-day PostgreSQL daily backup at 2:00 AM
chmod +x /opt/abspay/deploy/backup-postgres.sh
(crontab -l 2>/dev/null; echo "0 2 * * * /opt/abspay/deploy/backup-postgres.sh >> /var/log/abspay-backup.log 2>&1") | crontab -
```

## 5. Nginx Reverse Proxy & Let's Encrypt HTTPS
```bash
sudo cp /opt/abspay/deploy/nginx-abspay.conf /etc/nginx/sites-available/abspay
sudo ln -sf /etc/nginx/sites-available/abspay /etc/nginx/sites-enabled/abspay
sudo certbot --nginx -d abspay.tech -d www.abspay.tech -d api.abspay.tech
sudo nginx -t && sudo systemctl reload nginx
```
