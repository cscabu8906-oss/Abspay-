-- ABSPAY Centralized PostgreSQL Schema (Safe, Idempotent Migration 001)
-- Never drops or resets existing tables or production business records.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(64) PRIMARY KEY,
    description TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Customers & Multi-Role Accounts (customer, retailer, distributor, company_admin, super_admin)
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name VARCHAR(120) NOT NULL DEFAULT '',
    mobile VARCHAR(20) UNIQUE,
    email VARCHAR(180) UNIQUE,
    password_hash TEXT,
    role VARCHAR(32) NOT NULL DEFAULT 'customer'
        CHECK (role IN ('customer', 'retailer', 'distributor', 'company_admin', 'super_admin')),
    kyc_status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (kyc_status IN ('pending', 'submitted', 'verified', 'rejected')),
    preferred_language VARCHAR(8) NOT NULL DEFAULT 'en'
        CHECK (preferred_language IN ('en', 'bn', 'hi')),
    wallet_balance_paise BIGINT NOT NULL DEFAULT 0 CHECK (wallet_balance_paise >= 0),
    locked_balance_paise BIGINT NOT NULL DEFAULT 0 CHECK (locked_balance_paise >= 0),
    totp_secret_encrypted TEXT,
    totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    failed_login_attempts INT NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. B2B Companies
CREATE TABLE IF NOT EXISTS companies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    company_name VARCHAR(180) NOT NULL,
    legal_name VARCHAR(180),
    gstin VARCHAR(20),
    pan VARCHAR(16),
    business_type VARCHAR(64) NOT NULL DEFAULT 'api_partner',
    callback_domain VARCHAR(255),
    approval_status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (approval_status IN ('pending', 'approved', 'suspended', 'rejected')),
    approved_by UUID REFERENCES customers(id),
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Distributors
CREATE TABLE IF NOT EXISTS distributors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES customers(id) ON DELETE RESTRICT,
    company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
    territory VARCHAR(120) NOT NULL DEFAULT 'India',
    commission_tier VARCHAR(40) NOT NULL DEFAULT 'standard',
    max_retailers INT NOT NULL DEFAULT 100,
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Retailers
CREATE TABLE IF NOT EXISTS retailers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES customers(id) ON DELETE RESTRICT,
    distributor_id UUID REFERENCES distributors(id) ON DELETE SET NULL,
    shop_name VARCHAR(160) NOT NULL DEFAULT '',
    city VARCHAR(80),
    state VARCHAR(80),
    pincode VARCHAR(12),
    commission_tier VARCHAR(40) NOT NULL DEFAULT 'standard',
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Master Recharge API Clients
CREATE TABLE IF NOT EXISTS api_clients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    client_name VARCHAR(120) NOT NULL,
    client_id VARCHAR(64) NOT NULL UNIQUE,
    api_secret_hash TEXT NOT NULL,
    hmac_secret_encrypted TEXT NOT NULL,
    ip_whitelist TEXT[] NOT NULL DEFAULT '{}',
    permissions JSONB NOT NULL DEFAULT '{"mobile":true,"dth":true,"bbps":true,"wallet":true}'::jsonb,
    rate_limit_per_min INT NOT NULL DEFAULT 120,
    sandbox_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    live_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    webhook_url TEXT,
    webhook_secret_encrypted TEXT,
    pricing_plan VARCHAR(40) NOT NULL DEFAULT 'enterprise',
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'suspended', 'revoked')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Centralized Hostinger VPS OTP Records
CREATE TABLE IF NOT EXISTS otp_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    channel VARCHAR(16) NOT NULL CHECK (channel IN ('sms', 'email')),
    recipient VARCHAR(180) NOT NULL,
    purpose VARCHAR(32) NOT NULL DEFAULT 'login'
        CHECK (purpose IN ('login', 'register', 'admin_2fa', 'txn_verify', 'password_reset')),
    otp_hash TEXT NOT NULL,
    otp_salt VARCHAR(64) NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 5,
    expires_at TIMESTAMPTZ NOT NULL,
    resend_available_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    ip_address INET,
    device_fingerprint VARCHAR(180),
    provider_message_id VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_otp_lookup ON otp_records (recipient, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_expiry ON otp_records (expires_at) WHERE used_at IS NULL;

-- 7. Devices & FCM Token Registry (FCM Push ONLY)
CREATE TABLE IF NOT EXISTS devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    device_id VARCHAR(160) NOT NULL,
    device_name VARCHAR(160) NOT NULL DEFAULT 'Unknown Device',
    platform VARCHAR(32) NOT NULL DEFAULT 'android',
    os_version VARCHAR(40),
    app_version VARCHAR(32),
    fcm_token TEXT,
    last_ip INET,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, device_id)
);

-- 8. Notifications History (Stored in PostgreSQL, delivered via Firebase Admin FCM)
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES customers(id) ON DELETE CASCADE,
    event_type VARCHAR(48) NOT NULL,
    title VARCHAR(180) NOT NULL,
    body TEXT NOT NULL,
    data_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    fcm_message_id VARCHAR(255),
    delivery_status VARCHAR(24) NOT NULL DEFAULT 'queued'
        CHECK (delivery_status IN ('queued', 'sent', 'failed', 'in_app_only')),
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, created_at DESC);

-- 9. Core Transactions
CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_id VARCHAR(64) NOT NULL UNIQUE,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    actor_role VARCHAR(32) NOT NULL,
    api_client_id UUID REFERENCES api_clients(id) ON DELETE SET NULL,
    txn_type VARCHAR(32) NOT NULL
        CHECK (txn_type IN ('mobile_recharge', 'dth_recharge', 'bill_payment', 'wallet_topup', 'refund', 'settlement', 'commission')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    fee_paise BIGINT NOT NULL DEFAULT 0,
    commission_paise BIGINT NOT NULL DEFAULT 0,
    net_amount_paise BIGINT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'initiated'
        CHECK (status IN ('initiated', 'pending', 'processing', 'success', 'failed', 'refunded')),
    provider_code VARCHAR(64),
    provider_txn_id VARCHAR(120),
    operator_ref VARCHAR(120),
    failure_reason TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions (status, created_at DESC);

-- 10. Recharge Records
CREATE TABLE IF NOT EXISTS recharge_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE RESTRICT,
    service_type VARCHAR(16) NOT NULL CHECK (service_type IN ('prepaid', 'postpaid', 'dth')),
    subscriber_number VARCHAR(40) NOT NULL,
    operator_code VARCHAR(32) NOT NULL,
    circle_code VARCHAR(32),
    plan_id VARCHAR(64),
    plan_summary TEXT,
    provider_order_id VARCHAR(120),
    provider_status VARCHAR(40) NOT NULL DEFAULT 'pending',
    provider_response JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. BBPS / Bill Payment Records
CREATE TABLE IF NOT EXISTS bill_payment_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE RESTRICT,
    category VARCHAR(32) NOT NULL
        CHECK (category IN ('electricity', 'gas', 'water', 'broadband', 'fastag', 'insurance', 'loan')),
    biller_id VARCHAR(64) NOT NULL,
    biller_name VARCHAR(160) NOT NULL,
    consumer_number VARCHAR(80) NOT NULL,
    customer_name VARCHAR(160),
    bill_number VARCHAR(80),
    bill_date DATE,
    due_date DATE,
    bbps_ref_id VARCHAR(120),
    fetch_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    payment_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Immutable Wallet Ledger
CREATE TABLE IF NOT EXISTS wallet_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    transaction_id UUID REFERENCES transactions(id) ON DELETE RESTRICT,
    entry_type VARCHAR(16) NOT NULL CHECK (entry_type IN ('credit', 'debit', 'hold', 'release')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    balance_before_paise BIGINT NOT NULL,
    balance_after_paise BIGINT NOT NULL,
    narration TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user ON wallet_ledger (user_id, created_at DESC);

-- 13. Commission Configurations & Payouts
CREATE TABLE IF NOT EXISTS commissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_name VARCHAR(120) NOT NULL,
    target_role VARCHAR(32) NOT NULL CHECK (target_role IN ('customer', 'retailer', 'distributor', 'api_client')),
    service_type VARCHAR(32) NOT NULL,
    operator_code VARCHAR(32) NOT NULL DEFAULT 'ALL',
    commission_mode VARCHAR(16) NOT NULL CHECK (commission_mode IN ('percent', 'flat')),
    rate_value NUMERIC(10,4) NOT NULL DEFAULT 0,
    surcharge_value NUMERIC(10,4) NOT NULL DEFAULT 0,
    min_amount_paise BIGINT NOT NULL DEFAULT 1000,
    max_amount_paise BIGINT NOT NULL DEFAULT 10000000,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by UUID REFERENCES customers(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Refunds
CREATE TABLE IF NOT EXISTS refunds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    original_transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
    refund_transaction_id UUID REFERENCES transactions(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    reason TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'processed', 'rejected')),
    initiated_by UUID REFERENCES customers(id),
    approved_by UUID REFERENCES customers(id),
    processed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. B2B / Distributor / Retailer Settlements
CREATE TABLE IF NOT EXISTS settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
    bank_account_masked VARCHAR(32) NOT NULL,
    ifsc_code VARCHAR(16) NOT NULL,
    settlement_mode VARCHAR(16) NOT NULL DEFAULT 'IMPS' CHECK (settlement_mode IN ('IMPS', 'NEFT', 'RTGS', 'UPI')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    tds_paise BIGINT NOT NULL DEFAULT 0,
    net_settled_paise BIGINT NOT NULL,
    utr_number VARCHAR(64),
    status VARCHAR(24) NOT NULL DEFAULT 'requested'
        CHECK (status IN ('requested', 'processing', 'settled', 'failed', 'rejected')),
    approved_by UUID REFERENCES customers(id),
    settled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Payment Gateway Records (UPI / Razorpay / Cashfree)
CREATE TABLE IF NOT EXISTS payment_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    gateway_code VARCHAR(40) NOT NULL,
    gateway_order_id VARCHAR(120) NOT NULL UNIQUE,
    gateway_payment_id VARCHAR(120),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    currency VARCHAR(8) NOT NULL DEFAULT 'INR',
    payment_method VARCHAR(32),
    signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
    webhook_verified BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(24) NOT NULL DEFAULT 'created'
        CHECK (status IN ('created', 'authorized', 'captured', 'failed', 'refunded')),
    raw_webhook JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Master Recharge API Request Logs
CREATE TABLE IF NOT EXISTS api_logs (
    id BIGSERIAL PRIMARY KEY,
    api_client_id UUID REFERENCES api_clients(id) ON DELETE SET NULL,
    request_id VARCHAR(64) NOT NULL,
    endpoint VARCHAR(180) NOT NULL,
    http_method VARCHAR(12) NOT NULL,
    ip_address INET,
    idempotency_key VARCHAR(128),
    status_code INT NOT NULL,
    latency_ms INT NOT NULL,
    error_code VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_api_logs_client ON api_logs (api_client_id, created_at DESC);

-- 18. Provider Settings (Recharge, BBPS, Payment Gateway, DLT SMS, Hostinger SMTP, FCM)
CREATE TABLE IF NOT EXISTS provider_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_code VARCHAR(64) NOT NULL UNIQUE,
    provider_name VARCHAR(120) NOT NULL,
    category VARCHAR(32) NOT NULL
        CHECK (category IN ('recharge', 'bbps', 'payment_gateway', 'sms_dlt', 'smtp', 'fcm')),
    base_url TEXT NOT NULL DEFAULT '',
    is_sandbox BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    priority INT NOT NULL DEFAULT 1,
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID REFERENCES customers(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. Security Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_user_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    actor_role VARCHAR(32),
    action VARCHAR(80) NOT NULL,
    resource_type VARCHAR(64) NOT NULL,
    resource_id VARCHAR(120),
    ip_address INET,
    user_agent TEXT,
    before_state JSONB,
    after_state JSONB,
    severity VARCHAR(16) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);

-- 20. Offers & Cashback
CREATE TABLE IF NOT EXISTS offers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(32) NOT NULL UNIQUE,
    title VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    service_type VARCHAR(32) NOT NULL,
    cashback_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
    max_cashback_paise BIGINT NOT NULL DEFAULT 5000,
    min_txn_paise BIGINT NOT NULL DEFAULT 9900,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    valid_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. Customer Support Tickets
CREATE TABLE IF NOT EXISTS support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_number VARCHAR(32) NOT NULL UNIQUE,
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
    subject VARCHAR(180) NOT NULL,
    message TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
    admin_reply TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. Centralized System Settings (Website, Android App, OTP, Security flags)
CREATE TABLE IF NOT EXISTS system_settings (
    setting_key VARCHAR(80) PRIMARY KEY,
    setting_value JSONB NOT NULL,
    category VARCHAR(40) NOT NULL,
    updated_by UUID REFERENCES customers(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed non-destructive default settings & provider skeletons only if missing
INSERT INTO system_settings (setting_key, setting_value, category) VALUES
    ('otp_policy', '{"length":6,"ttlSeconds":300,"maxAttempts":5,"resendCooldownSeconds":45,"rateLimitPerHour":10}', 'otp'),
    ('android_app_config', '{"minSupportedVersion":"1.0.0","maintenanceMode":false,"forceUpdate":false,"languages":["en","bn","hi"]}', 'android'),
    ('website_config', '{"brandName":"ABSPAY","tagline":"Smart Recharge. Secure Payments. Powerful APIs.","maintenanceMode":false}', 'website'),
    ('security_policy', '{"admin2faRequired":true,"hmacTimestampWindowSeconds":300,"maxLoginFailures":5}', 'security')
ON CONFLICT (setting_key) DO NOTHING;

INSERT INTO provider_settings (provider_code, provider_name, category, base_url, is_sandbox, is_active, priority, config_json) VALUES
    ('dlt_sms_primary', 'Indian DLT SMS Gateway', 'sms_dlt', 'https://api.msg91.com/api/v5/flow/', TRUE, FALSE, 1, '{"note":"Configure DLT Entity ID, Template ID & API key in server .env"}'),
    ('hostinger_smtp', 'Hostinger SMTP Mailer', 'smtp', 'smtp.hostinger.com:465', FALSE, FALSE, 1, '{"note":"Configure SMTP_HOST, SMTP_USER, SMTP_PASS in server .env"}'),
    ('payment_gateway_primary', 'Razorpay / Cashfree UPI Gateway', 'payment_gateway', 'https://api.razorpay.com/v1', TRUE, FALSE, 1, '{"note":"Configure PG_KEY_ID, PG_KEY_SECRET, PG_WEBHOOK_SECRET in server .env"}'),
    ('recharge_provider_primary', 'Authorized Recharge Aggregator', 'recharge', '', TRUE, FALSE, 1, '{"note":"Configure RECHARGE_API_URL & RECHARGE_API_KEY in server .env"}'),
    ('bbps_provider_primary', 'NPCI BBPS Authorized OU', 'bbps', '', TRUE, FALSE, 1, '{"note":"Configure BBPS_OU_URL & BBPS_CERT in server .env"}'),
    ('firebase_fcm_only', 'Firebase Cloud Messaging (FCM Only)', 'fcm', 'https://fcm.googleapis.com', FALSE, FALSE, 1, '{"note":"Server-side FIREBASE_SERVICE_ACCOUNT_PATH only. Firestore/Auth disabled."}')
ON CONFLICT (provider_code) DO NOTHING;

INSERT INTO schema_migrations (version, description)
VALUES ('001_initial_schema', 'Initial ABSPAY centralized PostgreSQL schema')
ON CONFLICT (version) DO NOTHING;
