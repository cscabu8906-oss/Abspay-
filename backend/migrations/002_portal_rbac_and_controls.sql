-- ABSPAY Migration 002: Advanced User Portal, Role-Based Security, Refresh Token Rotation,
-- Service & Operator Controls, Immutable Financial Ledger, and Master Admin Control System.
-- Idempotent and non-destructive on live Hostinger VPS PostgreSQL.

-- 1. Expand allowed roles in customers to support all 9 ABSPAY RBAC roles
-- (plus legacy 'company_admin' alias mapped cleanly in middleware)
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_role_check;
ALTER TABLE customers ADD CONSTRAINT customers_role_check
  CHECK (role IN (
    'super_admin',
    'admin',
    'finance_manager',
    'support_manager',
    'api_manager',
    'company',
    'company_admin',
    'distributor',
    'retailer',
    'customer'
  ));

ALTER TABLE commissions DROP CONSTRAINT IF EXISTS commissions_target_role_check;
ALTER TABLE commissions ADD CONSTRAINT commissions_target_role_check
  CHECK (target_role IN ('customer', 'retailer', 'distributor', 'company', 'api_client'));

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS daily_txn_limit_paise BIGINT NOT NULL DEFAULT 50000000,
  ADD COLUMN IF NOT EXISTS per_txn_limit_paise BIGINT NOT NULL DEFAULT 10000000,
  ADD COLUMN IF NOT EXISTS suspicious_flag BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS suspicious_reason TEXT,
  ADD COLUMN IF NOT EXISTS kyc_notes TEXT,
  ADD COLUMN IF NOT EXISTS kyc_verified_by UUID REFERENCES customers(id),
  ADD COLUMN IF NOT EXISTS kyc_verified_at TIMESTAMPTZ;

-- 2. Role Permissions Registry (Configurable per Role)
CREATE TABLE IF NOT EXISTS role_permissions (
    role VARCHAR(32) PRIMARY KEY,
    display_name VARCHAR(80) NOT NULL,
    permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID REFERENCES customers(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO role_permissions (role, display_name, permissions) VALUES
  ('super_admin', 'Super Admin', '{"admin.dashboard.view":true,"admin.users.view":true,"admin.users.manage":true,"admin.services.manage":true,"admin.wallet.view":true,"admin.wallet.adjust":true,"admin.transactions.view":true,"admin.transactions.reconcile":true,"admin.refunds.process":true,"admin.settlements.process":true,"admin.commissions.manage":true,"admin.api.manage":true,"admin.support.manage":true,"admin.roles.manage":true,"admin.audit.view":true,"portal.recharge":true,"portal.bbps":true,"portal.wallet":true,"portal.reports":true,"portal.api_dashboard":true}'::jsonb),
  ('admin', 'Admin', '{"admin.dashboard.view":true,"admin.users.view":true,"admin.users.manage":true,"admin.services.manage":true,"admin.wallet.view":true,"admin.wallet.adjust":true,"admin.transactions.view":true,"admin.transactions.reconcile":true,"admin.refunds.process":true,"admin.settlements.process":true,"admin.commissions.manage":true,"admin.api.manage":true,"admin.support.manage":true,"admin.roles.manage":false,"admin.audit.view":true,"portal.recharge":true,"portal.bbps":true,"portal.wallet":true,"portal.reports":true}'::jsonb),
  ('finance_manager', 'Finance Manager', '{"admin.dashboard.view":true,"admin.users.view":true,"admin.wallet.view":true,"admin.wallet.adjust":true,"admin.transactions.view":true,"admin.transactions.reconcile":true,"admin.refunds.process":true,"admin.settlements.process":true,"admin.commissions.manage":true,"admin.audit.view":true}'::jsonb),
  ('support_manager', 'Support Manager', '{"admin.dashboard.view":true,"admin.users.view":true,"admin.transactions.view":true,"admin.support.manage":true}'::jsonb),
  ('api_manager', 'API Manager', '{"admin.dashboard.view":true,"admin.users.view":true,"admin.services.manage":true,"admin.api.manage":true,"admin.transactions.view":true,"admin.audit.view":true}'::jsonb),
  ('company', 'Company (API Partner)', '{"portal.recharge":true,"portal.bbps":true,"portal.wallet":true,"portal.reports":true,"portal.api_dashboard":true,"portal.settlements":true}'::jsonb),
  ('company_admin', 'Company (Legacy Alias)', '{"portal.recharge":true,"portal.bbps":true,"portal.wallet":true,"portal.reports":true,"portal.api_dashboard":true,"portal.settlements":true}'::jsonb),
  ('distributor', 'Distributor', '{"portal.recharge":true,"portal.bbps":true,"portal.wallet":true,"portal.reports":true,"portal.settlements":true}'::jsonb),
  ('retailer', 'Retailer', '{"portal.recharge":true,"portal.bbps":true,"portal.wallet":true,"portal.reports":true,"portal.settlements":true}'::jsonb),
  ('customer', 'Customer', '{"portal.recharge":true,"portal.bbps":true,"portal.wallet":true,"portal.reports":true}'::jsonb)
ON CONFLICT (role) DO NOTHING;

-- 3. Refresh Token Sessions & Immediate Access Token Revocation Registry
CREATE TABLE IF NOT EXISTS user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    family_id UUID NOT NULL,
    refresh_token_hash VARCHAR(128) NOT NULL UNIQUE,
    device_id VARCHAR(160),
    device_name VARCHAR(160),
    platform VARCHAR(32) NOT NULL DEFAULT 'web',
    ip_address INET,
    user_agent TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    rotated_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    revoke_reason VARCHAR(80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_family ON user_sessions (family_id);

-- 4. Master Service & Operator Controls
CREATE TABLE IF NOT EXISTS service_configs (
    service_code VARCHAR(40) PRIMARY KEY,
    display_name VARCHAR(100) NOT NULL,
    category VARCHAR(24) NOT NULL CHECK (category IN ('recharge', 'bbps')),
    provider_code VARCHAR(64) NOT NULL DEFAULT 'recharge_provider_primary',
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
    b2b_api_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    bill_fetch_supported BOOLEAN NOT NULL DEFAULT FALSE,
    min_amount_paise BIGINT NOT NULL DEFAULT 1000,
    max_amount_paise BIGINT NOT NULL DEFAULT 5000000,
    daily_limit_paise BIGINT NOT NULL DEFAULT 25000000,
    updated_by UUID REFERENCES customers(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO service_configs (service_code, display_name, category, provider_code, is_enabled, bill_fetch_supported, min_amount_paise, max_amount_paise) VALUES
  ('mobile_prepaid', 'Mobile Prepaid Recharge', 'recharge', 'recharge_provider_primary', TRUE, FALSE, 1000, 1000000),
  ('mobile_postpaid', 'Mobile Postpaid Payment', 'recharge', 'recharge_provider_primary', TRUE, TRUE, 1000, 2500000),
  ('dth', 'DTH Recharge', 'recharge', 'recharge_provider_primary', TRUE, FALSE, 5000, 1000000),
  ('electricity', 'Electricity Bill', 'bbps', 'bbps_provider_primary', TRUE, TRUE, 5000, 10000000),
  ('gas', 'Gas Bill', 'bbps', 'bbps_provider_primary', TRUE, TRUE, 5000, 2500000),
  ('water', 'Water Bill', 'bbps', 'bbps_provider_primary', TRUE, TRUE, 5000, 2500000),
  ('broadband', 'Broadband Bill', 'bbps', 'bbps_provider_primary', TRUE, TRUE, 5000, 2500000),
  ('landline', 'Landline Bill', 'bbps', 'bbps_provider_primary', TRUE, TRUE, 5000, 2500000),
  ('fastag', 'FASTag Recharge', 'bbps', 'bbps_provider_primary', TRUE, TRUE, 10000, 5000000),
  ('insurance', 'Insurance Premium', 'bbps', 'bbps_provider_primary', TRUE, TRUE, 10000, 20000000),
  ('loan', 'Loan EMI Repayment', 'bbps', 'bbps_provider_primary', TRUE, TRUE, 10000, 20000000)
ON CONFLICT (service_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS operator_configs (
    operator_code VARCHAR(40) PRIMARY KEY,
    operator_name VARCHAR(100) NOT NULL,
    service_code VARCHAR(40) NOT NULL REFERENCES service_configs(service_code) ON DELETE CASCADE,
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    min_amount_paise BIGINT NOT NULL DEFAULT 1000,
    max_amount_paise BIGINT NOT NULL DEFAULT 1000000,
    updated_by UUID REFERENCES customers(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO operator_configs (operator_code, operator_name, service_code, is_enabled) VALUES
  ('JIO', 'Reliance Jio', 'mobile_prepaid', TRUE),
  ('AIRTEL', 'Airtel', 'mobile_prepaid', TRUE),
  ('VI', 'Vodafone Idea (Vi)', 'mobile_prepaid', TRUE),
  ('BSNL', 'BSNL', 'mobile_prepaid', TRUE),
  ('JIO_POST', 'Jio Postpaid', 'mobile_postpaid', TRUE),
  ('AIRTEL_POST', 'Airtel Postpaid', 'mobile_postpaid', TRUE),
  ('VI_POST', 'Vi Postpaid', 'mobile_postpaid', TRUE),
  ('BSNL_POST', 'BSNL Postpaid', 'mobile_postpaid', TRUE),
  ('TATASKY', 'Tata Play', 'dth', TRUE),
  ('AIRTELDTH', 'Airtel Digital TV', 'dth', TRUE),
  ('DISHTV', 'Dish TV', 'dth', TRUE),
  ('SUNDIRECT', 'Sun Direct', 'dth', TRUE),
  ('D2H', 'Videocon D2H', 'dth', TRUE),
  ('BBPS_ELECTRICITY', 'State Electricity Boards (BBPS)', 'electricity', TRUE),
  ('BBPS_GAS', 'Piped Gas & Cylinders (BBPS)', 'gas', TRUE),
  ('BBPS_WATER', 'Municipal Water Boards (BBPS)', 'water', TRUE),
  ('BBPS_BROADBAND', 'Broadband Providers (BBPS)', 'broadband', TRUE),
  ('BBPS_LANDLINE', 'Landline Operators (BBPS)', 'landline', TRUE),
  ('BBPS_FASTAG', 'NHAI FASTag Issuers (BBPS)', 'fastag', TRUE),
  ('BBPS_INSURANCE', 'Life & General Insurers (BBPS)', 'insurance', TRUE),
  ('BBPS_LOAN', 'NBFC & Bank Loan EMIs (BBPS)', 'loan', TRUE)
ON CONFLICT (operator_code) DO NOTHING;

-- User-specific service & limit overrides
CREATE TABLE IF NOT EXISTS user_service_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    service_code VARCHAR(40) NOT NULL REFERENCES service_configs(service_code) ON DELETE CASCADE,
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    custom_min_amount_paise BIGINT,
    custom_max_amount_paise BIGINT,
    custom_daily_limit_paise BIGINT,
    updated_by UUID REFERENCES customers(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, service_code)
);

-- User-specific commission overrides
CREATE TABLE IF NOT EXISTS user_commission_overrides (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    service_type VARCHAR(40) NOT NULL,
    operator_code VARCHAR(40) NOT NULL DEFAULT 'ALL',
    commission_mode VARCHAR(16) NOT NULL CHECK (commission_mode IN ('percent', 'flat')),
    rate_value NUMERIC(10,4) NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by UUID REFERENCES customers(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, service_type, operator_code)
);

-- 5. Expand Transactions & Bill Categories (add landline, provider_charge_paise, service_code)
ALTER TABLE bill_payment_records DROP CONSTRAINT IF EXISTS bill_payment_records_category_check;
ALTER TABLE bill_payment_records ADD CONSTRAINT bill_payment_records_category_check
  CHECK (category IN ('electricity', 'gas', 'water', 'broadband', 'landline', 'fastag', 'insurance', 'loan'));

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS service_code VARCHAR(40),
  ADD COLUMN IF NOT EXISTS provider_charge_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reconciled_by UUID REFERENCES customers(id);

-- 6. Immutable Wallet Ledger Enrichment + DB Immutability Trigger
ALTER TABLE wallet_ledger
  ADD COLUMN IF NOT EXISTS ledger_category VARCHAR(32) NOT NULL DEFAULT 'admin_adjustment'
    CHECK (ledger_category IN (
      'wallet_deposit',
      'recharge_debit',
      'bill_payment_debit',
      'commission_credit',
      'refund_credit',
      'admin_adjustment',
      'reversal'
    )),
  ADD COLUMN IF NOT EXISTS reference_number VARCHAR(80),
  ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'success',
  ADD COLUMN IF NOT EXISTS audit_reason TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES customers(id);

CREATE OR REPLACE FUNCTION prevent_wallet_ledger_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'wallet_ledger is strictly immutable; updates and deletes are prohibited';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_wallet_ledger_immutable ON wallet_ledger;
CREATE TRIGGER trg_wallet_ledger_immutable
  BEFORE UPDATE OR DELETE ON wallet_ledger
  FOR EACH ROW EXECUTE FUNCTION prevent_wallet_ledger_mutation();

-- 7. Duplicate-Proof Commission Payout Ledger (UNIQUE on source_transaction_id + recipient_user_id)
CREATE TABLE IF NOT EXISTS commission_payouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
    recipient_user_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    reference_id VARCHAR(80) NOT NULL UNIQUE,
    service_type VARCHAR(40) NOT NULL,
    operator_code VARCHAR(40) NOT NULL DEFAULT 'ALL',
    commission_mode VARCHAR(16) NOT NULL CHECK (commission_mode IN ('percent', 'flat')),
    rate_value NUMERIC(10,4) NOT NULL DEFAULT 0,
    commission_paise BIGINT NOT NULL CHECK (commission_paise >= 0),
    ledger_entry_id UUID REFERENCES wallet_ledger(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (source_transaction_id, recipient_user_id)
);
CREATE INDEX IF NOT EXISTS idx_commission_payouts_user ON commission_payouts (recipient_user_id, created_at DESC);

-- 8. Admin Website Visibility Flag
INSERT INTO system_settings (setting_key, setting_value, category) VALUES
  ('website_config', '{"brandName":"ABSPAY","tagline":"Smart Recharge. Secure Payments. Powerful APIs.","maintenanceMode":false,"publicCompanyInfoEnabled":true}'::jsonb, 'website')
ON CONFLICT (setting_key) DO NOTHING;

INSERT INTO schema_migrations (version, description)
VALUES ('002_portal_rbac_and_controls', 'RBAC 9 roles, refresh token sessions, service/operator control, immutable ledger, duplicate-proof commissions')
ON CONFLICT (version) DO NOTHING;
