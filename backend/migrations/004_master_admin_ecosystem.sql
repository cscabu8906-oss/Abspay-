-- ABSPAY Migration 004: Master Admin Control Ecosystem
-- Adds Super Distributors, Sub API Partners, Webhook Delivery Logs,
-- Encrypted Upstream Provider & Gateway Settings, Email/SMS OTP Delivery Logs,
-- Centralized 2FA Policies & Hashed Single-Use Backup Recovery Codes,
-- Commission Effective Dates & Hierarchy Splits, and 10-Role RBAC Alignment.
-- Strictly non-destructive & idempotent: never drops, truncates, or deletes existing production data.

-- 1. Expand allowed roles in customers to cover all 10 ABSPAY RBAC roles
--    while preserving existing legacy 'company_admin' and 'retailer' accounts.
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
    'super_distributor',
    'distributor',
    'sub_api_partner',
    'retailer',
    'customer'
  ));

-- 2. Expand commissions target_role constraint for full hierarchy & global rules
ALTER TABLE commissions DROP CONSTRAINT IF EXISTS commissions_target_role_check;
ALTER TABLE commissions ADD CONSTRAINT commissions_target_role_check
  CHECK (target_role IN (
    'global',
    'customer',
    'retailer',
    'distributor',
    'super_distributor',
    'sub_api_partner',
    'company',
    'api_client'
  ));

-- 3. Customers: 2FA policy/method, hashed single-use backup codes, and mandatory suspension reason
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS two_factor_policy VARCHAR(24) NOT NULL DEFAULT 'inherit'
    CHECK (two_factor_policy IN ('inherit', 'required', 'optional', 'disabled')),
  ADD COLUMN IF NOT EXISTS two_factor_method VARCHAR(24) NOT NULL DEFAULT 'totp'
    CHECK (two_factor_method IN ('totp', 'email_otp', 'sms_otp')),
  ADD COLUMN IF NOT EXISTS backup_codes_hashes JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT;

-- 4. Super Distributors & Distributor Hierarchy
CREATE TABLE IF NOT EXISTS super_distributors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES customers(id) ON DELETE RESTRICT,
    company_name VARCHAR(180) NOT NULL DEFAULT '',
    territory VARCHAR(120) NOT NULL DEFAULT 'India',
    commission_share_percent NUMERIC(6,2) NOT NULL DEFAULT 0.25,
    max_distributors INT NOT NULL DEFAULT 50,
    kyc_notes TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE distributors
  ADD COLUMN IF NOT EXISTS super_distributor_id UUID REFERENCES super_distributors(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS kyc_notes TEXT,
  ADD COLUMN IF NOT EXISTS commission_share_percent NUMERIC(6,2) NOT NULL DEFAULT 0.50;

CREATE INDEX IF NOT EXISTS idx_distributors_super_dist ON distributors (super_distributor_id);

-- 5. Sub API Partners & Webhook Delivery Logs
CREATE TABLE IF NOT EXISTS sub_api_partners (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES customers(id) ON DELETE RESTRICT,
    company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
    partner_code VARCHAR(40) NOT NULL UNIQUE,
    pricing_tier VARCHAR(40) NOT NULL DEFAULT 'standard',
    allowed_services JSONB NOT NULL DEFAULT '["mobile_prepaid","mobile_postpaid","dth","electricity","gas","water","broadband","landline","fastag","insurance","loan"]'::jsonb,
    webhook_url TEXT,
    kyc_notes TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'suspended', 'revoked')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE api_clients
  ADD COLUMN IF NOT EXISTS api_key_preview VARCHAR(32),
  ADD COLUMN IF NOT EXISTS sub_api_partner_id UUID REFERENCES sub_api_partners(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS allowed_services JSONB NOT NULL DEFAULT '["mobile_prepaid","mobile_postpaid","dth","electricity","gas","water","broadband","landline","fastag","insurance","loan"]'::jsonb;

CREATE TABLE IF NOT EXISTS webhook_delivery_logs (
    id BIGSERIAL PRIMARY KEY,
    api_client_id UUID REFERENCES api_clients(id) ON DELETE SET NULL,
    transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
    event_type VARCHAR(48) NOT NULL,
    target_url TEXT NOT NULL,
    http_status INT,
    response_excerpt TEXT,
    attempt_count INT NOT NULL DEFAULT 1,
    status VARCHAR(24) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_webhook_logs_client ON webhook_delivery_logs (api_client_id, created_at DESC);

-- 6. Encrypted Upstream Provider & Payment Gateway Controls
ALTER TABLE provider_settings
  ADD COLUMN IF NOT EXISTS credentials_encrypted JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS timeout_ms INT NOT NULL DEFAULT 15000,
  ADD COLUMN IF NOT EXISTS retry_count INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS webhook_secret_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS last_health_check_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_health_status VARCHAR(24),
  ADD COLUMN IF NOT EXISTS last_latency_ms INT,
  ADD COLUMN IF NOT EXISTS last_balance_paise BIGINT,
  ADD COLUMN IF NOT EXISTS supported_methods JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS routing_weight INT NOT NULL DEFAULT 100;

-- 7. OTP Delivery Logs (Masked recipient only, NEVER raw OTP or secrets)
CREATE TABLE IF NOT EXISTS otp_delivery_logs (
    id BIGSERIAL PRIMARY KEY,
    channel VARCHAR(16) NOT NULL CHECK (channel IN ('sms', 'email')),
    recipient_masked VARCHAR(180) NOT NULL,
    purpose VARCHAR(32) NOT NULL,
    provider_code VARCHAR(64),
    status VARCHAR(24) NOT NULL CHECK (status IN ('sent', 'failed')),
    provider_message_id VARCHAR(120),
    error_message TEXT,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_otp_delivery_logs_created ON otp_delivery_logs (channel, created_at DESC);

-- 8. Commission Effective Dates & Hierarchy Splits
ALTER TABLE commissions
  ADD COLUMN IF NOT EXISTS effective_from TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS effective_to TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS distributor_share_percent NUMERIC(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS super_distributor_share_percent NUMERIC(6,2) NOT NULL DEFAULT 0;

ALTER TABLE user_commission_overrides
  ADD COLUMN IF NOT EXISTS effective_from TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS effective_to TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS parent_share_percent NUMERIC(6,2) NOT NULL DEFAULT 0;

-- 9. Merge New Granular Permissions & Add Missing Roles Safely
INSERT INTO role_permissions (role, display_name, permissions) VALUES
  ('super_distributor', 'Super Distributor', '{"portal.recharge":true,"portal.bbps":true,"portal.wallet":true,"portal.reports":true,"portal.settlements":true}'::jsonb),
  ('sub_api_partner', 'Sub API Partner', '{"portal.recharge":true,"portal.bbps":true,"portal.wallet":true,"portal.reports":true,"portal.api_dashboard":true,"portal.settlements":true}'::jsonb)
ON CONFLICT (role) DO NOTHING;

UPDATE role_permissions
SET permissions = permissions || '{"admin.distributors.view":true,"admin.distributors.manage":true,"admin.super_distributors.view":true,"admin.super_distributors.manage":true,"admin.partners.view":true,"admin.partners.manage":true,"admin.otp.manage":true,"admin.security.2fa.manage":true,"admin.gateways.manage":true,"admin.reports.export":true,"admin.db.monitor":true}'::jsonb
WHERE role = 'super_admin';

UPDATE role_permissions
SET permissions = permissions || '{"admin.distributors.view":true,"admin.distributors.manage":true,"admin.super_distributors.view":true,"admin.super_distributors.manage":true,"admin.partners.view":true,"admin.partners.manage":true,"admin.otp.manage":true,"admin.security.2fa.manage":true,"admin.gateways.manage":true,"admin.reports.export":true}'::jsonb
WHERE role = 'admin';

UPDATE role_permissions
SET permissions = permissions || '{"admin.distributors.view":true,"admin.super_distributors.view":true,"admin.gateways.manage":true,"admin.reports.export":true}'::jsonb
WHERE role = 'finance_manager';

UPDATE role_permissions
SET permissions = permissions || '{"admin.partners.view":true,"admin.partners.manage":true}'::jsonb
WHERE role = 'api_manager';

-- 10. Non-destructive default OTP & 2FA policy settings
INSERT INTO system_settings (setting_key, setting_value, category) VALUES
  ('email_otp_config', '{"host":"smtp.hostinger.com","port":465,"secure":true,"senderName":"ABSPAY Security","senderEmail":"","otpExpirySeconds":300,"resendCooldownSeconds":45,"maxAttempts":5,"templates":{"registration":"Welcome to ABSPAY. Your verification OTP is {{OTP}}.","login":"Your ABSPAY sign-in OTP is {{OTP}}.","password_reset":"Your ABSPAY password reset OTP is {{OTP}}."}}'::jsonb, 'otp'),
  ('sms_otp_config', '{"providerUrl":"https://api.msg91.com/api/v5/flow/","entityId":"","senderId":"ABSPAY","templateId":"","otpExpirySeconds":300,"resendCooldownSeconds":45,"rateLimitPerHour":8,"templates":{"login":"Your ABSPAY OTP is {{OTP}}. Valid for 5 minutes.","password_reset":"Use {{OTP}} to reset your ABSPAY password."}}'::jsonb, 'otp'),
  ('two_factor_policy', '{"globalRequired":false,"adminRolesRequired":true,"allowBackupCodes":true,"allowedMethods":["totp","email_otp","sms_otp"],"suspiciousAlertEnabled":true}'::jsonb, 'security')
ON CONFLICT (setting_key) DO NOTHING;

INSERT INTO schema_migrations (version, description)
VALUES ('004_master_admin_ecosystem', 'Super Distributors, Sub API Partners, encrypted provider/gateway configs, OTP logs, 2FA policies, hierarchy commissions')
ON CONFLICT (version) DO NOTHING;
