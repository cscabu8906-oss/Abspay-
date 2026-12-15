# ABSPAY – Complete Fintech Ecosystem Architecture

**Tagline:** Smart Recharge. Secure Payments. Powerful APIs.

## 1. Unified Single-Backend Architecture
All client surfaces communicate exclusively with ONE centralized Hostinger VPS backend (`https://www.abspay.tech`) backed by a single PostgreSQL source-of-truth database and Redis cache/queue:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           CLIENT SURFACES                               │
├───────────────┬──────────────┬───────────────┬──────────────────────────┤
│ ABSPAY Android│ ABSPAY Web   │ Master Admin  │ B2B / Distributor /      │
│ App (Kotlin + │ (Responsive) │ & Support     │ Retailer / API Portal    │
│ Compose M3)   │              │ Panel         │ & Master Recharge API    │
└───────┬───────┴──────┬───────┴───────┬───────┴────────────┬─────────────┘
        │ HTTPS/REST   │ HTTPS/REST    │ HTTPS + WebSocket  │ HTTPS + HMAC + IP Whitelist
        └──────────────┴───────────────┴────────────────────┘
                                       │
                        ┌──────────────▼──────────────┐
                        │   NGINX REVERSE PROXY       │
                        │   TLS 1.3 + Rate Limiting   │
                        │   Security Headers + CORS   │
                        └──────────────┬──────────────┘
                                       │
                        ┌──────────────▼──────────────┐
                        │  HOSTINGER VPS NODE.JS API  │
                        │  (Ubuntu 24.04 | 4GB | 2vCPU)│
                        │  - Centralized OTP Engine   │
                        │  - RBAC + JWT + Admin 2FA   │
                        │  - Idempotent Txn Ledger    │
                        │  - Master Recharge API      │
                        │  - WebSocket Live Stream    │
                        └──┬───────────┬───────────┬──┘
                           │           │           │
             ┌─────────────▼──┐  ┌─────▼────┐  ┌───▼──────────────────────┐
             │  PostgreSQL 16 │  │ Redis 7  │  │ External Authorized APIs │
             │  (19+ Tables,  │  │ (OTP rate│  │ - Indian DLT SMS Gateway │
             │   ACID Ledger, │  │  limits, │  │ - Hostinger SMTP (Email) │
             │   30d Backups) │  │  queues) │  │ - Payment Gateway / UPI  │
             └────────────────┘  └──────────┘  │ - Recharge & BBPS APIs   │
                                               │ - Firebase Admin (FCM    │
                                               │   Push Notifications ONLY)│
                                               └──────────────────────────┘
```

## 2. Core Boundaries & Compliance
1. **Hostinger VPS PostgreSQL = Single Source of Truth**: Every customer, company, distributor, retailer, API client, OTP record, device, notification, transaction, ledger entry, commission, refund, settlement, and audit log lives in Hostinger PostgreSQL.
2. **Firebase = FCM Push Notifications ONLY**: No Firestore, no Firebase Auth, no Realtime DB, no Cloud Functions, no Firebase Storage. Service account JSON lives strictly on the Hostinger VPS (`FIREBASE_SERVICE_ACCOUNT_PATH`).
3. **Centralized OTP Service**: 6-digit CSPRNG OTPs hashed with HMAC-SHA256 + per-record salt, 5-minute TTL, max 5 attempts, 45s resend cooldown, IP/device tracking, brute-force lockout, delivered via server-side DLT SMS gateway or Hostinger SMTP.
4. **Strict Financial Integrity**:
   - No recharge/bill payment is ever marked `success` without upstream provider confirmation or verified webhook.
   - Atomic PostgreSQL `SERIALIZABLE` / row-locked (`SELECT ... FOR UPDATE`) wallet ledger debits & automatic reversal/refunds on confirmed failure.
   - `Idempotency-Key` enforcement on all financial mutations.
   - Safe additive SQL migrations (`schema_migrations`) that never drop or wipe production data.
