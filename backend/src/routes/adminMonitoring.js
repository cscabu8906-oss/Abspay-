const express = require('express');
const { pool } = require('../db/pool');
const { requirePermission } = require('../middleware/auth');

const router = express.Router();

// Strictly Read-Only Database Monitoring Dashboard API (Hostinger VPS PostgreSQL)
// Never executes arbitrary SQL, never performs writes/deletes, and never exposes DB credentials.
router.get('/db-monitoring', requirePermission('admin.db.monitor'), async (_req, res) => {
  const startedAt = Date.now();
  try {
    const probeRes = await pool.query(
      `SELECT NOW() AS server_time,
              current_database() AS database_name,
              version() AS pg_version`
    );
    const latencyMs = Date.now() - startedAt;
    const probe = probeRes.rows[0] || {};

    const [
      totalsRes,
      sizeRes,
      tablesRes,
      dbStatRes,
      activityRes,
      migrationsRes,
      backupsRes
    ] = await Promise.all([
      pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM customers) AS total_users,
           (SELECT COUNT(*)::int FROM customers WHERE is_active = TRUE) AS active_users,
           (SELECT COUNT(*)::int FROM customers WHERE is_active = FALSE) AS blocked_users,
           (SELECT COUNT(*)::int FROM customers WHERE role = 'retailer') AS retailer_users,
           (SELECT COUNT(*)::int FROM customers WHERE role = 'distributor') AS distributor_users,
           (SELECT COUNT(*)::int FROM companies) AS total_companies,
           (SELECT COUNT(*)::int FROM transactions) AS total_transactions,
           (SELECT COUNT(*)::int FROM transactions WHERE status = 'success') AS success_transactions,
           (SELECT COUNT(*)::int FROM transactions WHERE status IN ('initiated', 'pending', 'processing')) AS pending_transactions,
           (SELECT COUNT(*)::int FROM transactions WHERE status = 'failed') AS failed_transactions,
           (SELECT COUNT(*)::int FROM transactions WHERE status = 'refunded') AS refunded_transactions,
           (SELECT COUNT(*)::int FROM wallet_ledger) AS total_ledger_entries,
           (SELECT COUNT(*)::int FROM commission_payouts) AS total_commission_payouts,
           (SELECT COUNT(*)::int FROM refunds) AS total_refunds,
           (SELECT COUNT(*)::int FROM settlements) AS total_settlements,
           (SELECT COUNT(*)::int FROM audit_logs) AS total_audit_logs`
      ),
      pool.query(
        `SELECT pg_database_size(current_database())::bigint AS db_size_bytes,
                pg_size_pretty(pg_database_size(current_database())) AS db_size_pretty`
      ),
      pool.query(
        `SELECT relname AS table_name,
                n_live_tup::bigint AS live_rows,
                n_dead_tup::bigint AS dead_rows,
                pg_total_relation_size(relid)::bigint AS total_size_bytes,
                pg_size_pretty(pg_total_relation_size(relid)) AS total_size_pretty,
                pg_relation_size(relid)::bigint AS table_size_bytes,
                pg_indexes_size(relid)::bigint AS index_size_bytes,
                last_autovacuum,
                last_autoanalyze
         FROM pg_stat_user_tables
         WHERE schemaname = 'public'
         ORDER BY pg_total_relation_size(relid) DESC
         LIMIT 30`
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT numbackends::int AS active_backends,
                blks_hit::bigint,
                blks_read::bigint,
                CASE WHEN (blks_hit + blks_read) > 0
                     THEN ROUND((blks_hit::numeric / (blks_hit + blks_read)::numeric) * 100, 2)
                     ELSE 100.00
                END AS cache_hit_ratio_percent,
                deadlocks::bigint,
                conflicts::bigint
         FROM pg_stat_database
         WHERE datname = current_database()`
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT COUNT(*)::int AS total_connections,
                COUNT(*) FILTER (WHERE state = 'active')::int AS active_connections,
                COUNT(*) FILTER (WHERE state = 'idle')::int AS idle_connections,
                COUNT(*) FILTER (WHERE state = 'idle in transaction')::int AS idle_in_transaction_connections
         FROM pg_stat_activity
         WHERE datname = current_database()`
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT version, description, applied_at
         FROM schema_migrations
         ORDER BY applied_at DESC
         LIMIT 20`
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT id, backup_type, file_name, storage_location, size_bytes, retention_days,
                status, verified_restore_check, notes, started_at, completed_at, created_at
         FROM database_backups
         ORDER BY created_at DESC
         LIMIT 15`
      ).catch(() => ({ rows: [] }))
    ]);

    const totals = totalsRes.rows[0] || {};
    const sizeInfo = sizeRes.rows[0] || {};
    const dbStat = dbStatRes.rows[0] || {};
    const activity = activityRes.rows[0] || {};
    const tables = tablesRes.rows || [];
    const backups = backupsRes.rows || [];
    const latestBackup = backups[0] || null;
    const totalDeadTuples = tables.reduce((acc, t) => acc + Number(t.dead_rows || 0), 0);
    const cacheHitRatioPercent = dbStat.cache_hit_ratio_percent !== undefined ? Number(dbStat.cache_hit_ratio_percent) : null;

    let healthStatus = 'healthy';
    if (latencyMs > 1000 || Number(dbStat.deadlocks || 0) > 0 || (latestBackup && latestBackup.status === 'failed')) {
      healthStatus = 'attention_needed';
    }

    res.json({
      readOnlyMode: true,
      connection: {
        status: 'connected',
        latencyMs,
        serverTime: probe.server_time || new Date().toISOString(),
        databaseName: probe.database_name || 'postgresql',
        pgVersion: String(probe.pg_version || '').split(',')[0] || 'PostgreSQL',
        pool: {
          totalCount: Number(pool.totalCount ?? 0),
          idleCount: Number(pool.idleCount ?? 0),
          waitingCount: Number(pool.waitingCount ?? 0)
        }
      },
      totals: {
        totalRegisteredUsers: Number(totals.total_users || 0),
        activeUsers: Number(totals.active_users || 0),
        blockedUsers: Number(totals.blocked_users || 0),
        retailerUsers: Number(totals.retailer_users || 0),
        distributorUsers: Number(totals.distributor_users || 0),
        totalCompanies: Number(totals.total_companies || 0),
        totalTransactions: Number(totals.total_transactions || 0),
        successfulTransactions: Number(totals.success_transactions || 0),
        pendingTransactions: Number(totals.pending_transactions || 0),
        failedTransactions: Number(totals.failed_transactions || 0),
        refundedTransactions: Number(totals.refunded_transactions || 0),
        totalWalletLedgerRows: Number(totals.total_ledger_entries || 0),
        totalCommissionPayouts: Number(totals.total_commission_payouts || 0),
        totalRefunds: Number(totals.total_refunds || 0),
        totalSettlements: Number(totals.total_settlements || 0),
        totalAuditLogs: Number(totals.total_audit_logs || 0)
      },
      storage: {
        databaseSizeBytes: Number(sizeInfo.db_size_bytes || 0),
        databaseSizePretty: sizeInfo.db_size_pretty || '0 bytes',
        tables: tables.map((t) => ({
          tableName: t.table_name,
          liveRows: Number(t.live_rows || 0),
          deadRows: Number(t.dead_rows || 0),
          totalSizeBytes: Number(t.total_size_bytes || 0),
          totalSizePretty: t.total_size_pretty || '0 bytes',
          tableSizeBytes: Number(t.table_size_bytes || 0),
          indexSizeBytes: Number(t.index_size_bytes || 0),
          lastAutovacuum: t.last_autovacuum || null,
          lastAutoanalyze: t.last_autoanalyze || null
        }))
      },
      backup: {
        retentionDaysPolicy: 30,
        status: latestBackup ? latestBackup.status : 'no_backup_recorded_yet',
        latest: latestBackup,
        history: backups
      },
      health: {
        status: healthStatus,
        cacheHitRatioPercent,
        activeBackends: Number(dbStat.active_backends || 0),
        deadlocks: Number(dbStat.deadlocks || 0),
        conflicts: Number(dbStat.conflicts || 0),
        totalConnections: Number(activity.total_connections || 0),
        activeConnections: Number(activity.active_connections || 0),
        idleConnections: Number(activity.idle_connections || 0),
        idleInTransactionConnections: Number(activity.idle_in_transaction_connections || 0),
        totalDeadTuples,
        appliedMigrationsCount: migrationsRes.rows.length,
        latestMigration: migrationsRes.rows[0] || null,
        migrations: migrationsRes.rows
      }
    });
  } catch (err) {
    res.status(503).json({
      readOnlyMode: true,
      connection: { status: 'disconnected', latencyMs: Date.now() - startedAt },
      error: 'Database monitoring query failed: ' + err.message
    });
  }
});

module.exports = router;
