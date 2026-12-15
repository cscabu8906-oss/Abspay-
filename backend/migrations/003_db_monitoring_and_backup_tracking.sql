-- ABSPAY Migration 003: Non-Destructive Database Backup Telemetry, Indexing & Monitoring Permissions
-- Strictly additive & idempotent: NEVER deletes, truncates, or alters existing user/financial records.

-- 1. Automated & Pre-Deploy PostgreSQL Backup Telemetry (metadata only, zero secrets/credentials)
CREATE TABLE IF NOT EXISTS database_backups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    backup_type VARCHAR(24) NOT NULL DEFAULT 'automated'
        CHECK (backup_type IN ('automated', 'manual', 'pre_deploy')),
    file_name VARCHAR(255) NOT NULL,
    storage_location VARCHAR(255) NOT NULL DEFAULT '/var/backups/abspay/postgres',
    size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
    retention_days INT NOT NULL DEFAULT 30 CHECK (retention_days > 0),
    status VARCHAR(24) NOT NULL DEFAULT 'success'
        CHECK (status IN ('running', 'success', 'failed')),
    verified_restore_check BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_database_backups_created ON database_backups (created_at DESC);

-- 2. Helpful read-query indexes for User Data Management & Monitoring
CREATE INDEX IF NOT EXISTS idx_customers_created_at ON customers (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_type_created ON transactions (txn_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created ON audit_logs (actor_user_id, created_at DESC);

-- 3. Non-destructive RBAC permission merge for read-only Database Monitoring
UPDATE role_permissions
SET permissions = permissions || '{"admin.db.monitor":true}'::jsonb,
    updated_at = NOW()
WHERE role IN ('super_admin', 'admin', 'finance_manager', 'api_manager')
  AND NOT (permissions ? 'admin.db.monitor');

INSERT INTO schema_migrations (version, description)
VALUES ('003_db_monitoring_and_backup_tracking', 'Read-only PostgreSQL monitoring support, backup telemetry table, and non-destructive query indexes')
ON CONFLICT (version) DO NOTHING;
