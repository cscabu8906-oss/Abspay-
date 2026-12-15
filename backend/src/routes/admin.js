const crypto = require('crypto');
const express = require('express');
const argon2 = require('argon2');
const { authenticator } = require('otplib');
const { pool, withTransaction } = require('../db/pool');
const {
  ADMIN_PANEL_ROLES,
  requireAuth,
  requireRole,
  requirePermission,
  getClientIp
} = require('../middleware/auth');
const {
  creditWalletAtomic,
  debitWalletAtomic,
  awardCommissionIfVerifiedSuccess
} = require('../services/ledger');
const { verifyUpstreamTransactionStatus } = require('../services/providers');
const { broadcastAnnouncement, sendNotification } = require('../services/fcm');
const { broadcastEvent } = require('../services/websocket');
const { toSafeCsv, buildSimplePdf } = require('../services/pdfExport');
const {
  listUsersForAdmin,
  buildUserDataReport,
  buildUserExportPayload
} = require('../services/adminUserDataService');
const adminMonitoringRoutes = require('./adminMonitoring');
const adminEcosystemRoutes = require('./adminEcosystem');
const { maskRecipient } = require('../services/otp');

const router = express.Router();

router.use(requireAuth);
router.use(requireRole(...ADMIN_PANEL_ROLES));
router.use(adminMonitoringRoutes);
router.use(adminEcosystemRoutes);

async function writeAudit(actor, action, resourceType, resourceId, req, afterState = null, beforeState = null, severity = 'info') {
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, before_state, after_state, severity)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)`,
    [
      actor.id,
      actor.role,
      action,
      resourceType,
      String(resourceId || ''),
      getClientIp(req) || null,
      req.headers['user-agent'] || null,
      beforeState ? JSON.stringify(beforeState) : null,
      afterState ? JSON.stringify(afterState) : null,
      severity
    ]
  );
}

// H. Master Admin Dashboard (17+ live PostgreSQL metrics)
router.get('/overview', requirePermission('admin.dashboard.view'), async (_req, res) => {
  try {
    const [customers, companies, superDistributors, distributors, retailers, subApiPartners, txns, ledger, comm, pendingRefunds, pendingSettlements, apiLogs, dailySeries, categorySplit] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*)::int AS total_users,
           COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active_users,
           COUNT(*) FILTER (WHERE is_active = FALSE)::int AS blocked_users,
           COALESCE(SUM(wallet_balance_paise), 0)::bigint AS float_paise
         FROM customers`
      ),
      pool.query(`SELECT COUNT(*)::int AS count, COUNT(*) FILTER (WHERE approval_status='pending')::int AS pending FROM companies`),
      pool.query(`SELECT COUNT(*)::int AS count FROM super_distributors`),
      pool.query(`SELECT COUNT(*)::int AS count FROM distributors`),
      pool.query(`SELECT COUNT(*)::int AS count FROM retailers`),
      pool.query(`SELECT COUNT(*)::int AS count FROM sub_api_partners`),
      pool.query(
        `SELECT
           COUNT(*)::int AS total_txns,
           COALESCE(SUM(amount_paise) FILTER (WHERE txn_type IN ('mobile_recharge', 'dth_recharge') AND status = 'success'), 0)::bigint AS recharge_amount_paise,
           COALESCE(SUM(amount_paise) FILTER (WHERE txn_type = 'bill_payment' AND status = 'success'), 0)::bigint AS bill_amount_paise,
           COUNT(*) FILTER (WHERE status = 'success')::int AS success_count,
           COUNT(*) FILTER (WHERE status IN ('initiated', 'pending', 'processing'))::int AS pending_count,
           COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count,
           COALESCE(SUM(amount_paise) FILTER (WHERE status = 'success'), 0)::bigint AS success_volume_paise,
           COALESCE(SUM(provider_charge_paise) FILTER (WHERE status = 'success'), 0)::bigint AS provider_charges_paise,
           COALESCE(SUM(fee_paise) FILTER (WHERE status = 'success'), 0)::bigint AS fee_collected_paise
         FROM transactions`
      ),
      pool.query(
        `SELECT
           COALESCE(SUM(amount_paise) FILTER (WHERE entry_type = 'credit'), 0)::bigint AS total_credit_paise,
           COALESCE(SUM(amount_paise) FILTER (WHERE entry_type = 'debit'), 0)::bigint AS total_debit_paise
         FROM wallet_ledger`
      ),
      pool.query(`SELECT COALESCE(SUM(commission_paise), 0)::bigint AS total_commission_paise FROM commission_payouts`),
      pool.query(`SELECT COUNT(*)::int AS count FROM refunds WHERE status='pending'`),
      pool.query(`SELECT COUNT(*)::int AS count FROM settlements WHERE status='requested'`),
      pool.query(`SELECT COUNT(*)::int AS count FROM api_logs WHERE created_at > NOW() - INTERVAL '24 hours'`),
      pool.query(
        `SELECT TO_CHAR(DATE_TRUNC('day', created_at), 'YYYY-MM-DD') AS day,
                COUNT(*)::int AS txn_count,
                COUNT(*) FILTER (WHERE status = 'success')::int AS success_count,
                COALESCE(SUM(amount_paise) FILTER (WHERE status = 'success'), 0)::bigint AS volume_paise
         FROM transactions
         WHERE created_at >= NOW() - INTERVAL '7 days'
         GROUP BY DATE_TRUNC('day', created_at)
         ORDER BY DATE_TRUNC('day', created_at) ASC`
      ),
      pool.query(
        `SELECT txn_type,
                COUNT(*)::int AS count,
                COALESCE(SUM(amount_paise) FILTER (WHERE status = 'success'), 0)::bigint AS volume_paise
         FROM transactions
         GROUP BY txn_type
         ORDER BY volume_paise DESC`
      )
    ]);

    const c = customers.rows[0];
    const t = txns.rows[0];
    const l = ledger.rows[0];
    const totalCommissionPaise = Number(comm.rows[0].total_commission_paise);
    const providerChargesPaise = Number(t.provider_charges_paise);
    const feeCollectedPaise = Number(t.fee_collected_paise);
    const netBusinessRevenuePaise = feeCollectedPaise - totalCommissionPaise - providerChargesPaise;

    res.json({
      metrics: {
        totalRegisteredUsers: c.total_users,
        activeUsers: c.active_users,
        blockedUsers: c.blocked_users,
        totalCustomers: c.total_users,
        totalWalletFloatPaise: Number(c.float_paise),
        totalCompanies: companies.rows[0].count,
        pendingCompanies: companies.rows[0].pending,
        totalSuperDistributors: superDistributors.rows[0].count,
        totalDistributors: distributors.rows[0].count,
        totalRetailers: retailers.rows[0].count,
        totalSubApiPartners: subApiPartners.rows[0].count,
        totalTransactions: t.total_txns,
        totalRechargeAmountPaise: Number(t.recharge_amount_paise),
        totalBillPaymentAmountPaise: Number(t.bill_amount_paise),
        successfulTransactions: t.success_count,
        pendingTransactions: t.pending_count,
        failedTransactions: t.failed_count,
        successfulVolumePaise: Number(t.success_volume_paise),
        totalWalletCreditPaise: Number(l.total_credit_paise),
        totalWalletDebitPaise: Number(l.total_debit_paise),
        totalCommissionPaise,
        providerChargesPaise,
        netBusinessRevenuePaise,
        pendingRefunds: pendingRefunds.rows[0].count,
        pendingSettlements: pendingSettlements.rows[0].count,
        apiCalls24h: apiLogs.rows[0].count
      },
      charts: {
        dailyVolume7d: dailySeries.rows,
        categorySplit: categorySplit.rows,
        statusBreakdown: [
          { status: 'success', count: t.success_count },
          { status: 'pending', count: t.pending_count },
          { status: 'failed', count: t.failed_count }
        ]
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// L. Admin User Data Management (search by name, mobile, email, user ID + pagination)
async function handleListAdminUsers(req, res) {
  try {
    const result = await listUsersForAdmin(req.query || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

router.get('/customers', requirePermission('admin.users.view'), handleListAdminUsers);
router.get('/user-data/users', requirePermission('admin.users.view'), handleListAdminUsers);

router.post('/users', requirePermission('admin.users.manage'), async (req, res) => {
  try {
    const {
      fullName,
      mobile,
      email,
      password,
      role = 'customer',
      kycStatus = 'pending',
      dailyTxnLimitRupees = 500000,
      perTxnLimitRupees = 100000
    } = req.body || {};

    if (!fullName || !email || !password || String(password).length < 8) {
      return res.status(400).json({ error: 'fullName, email, and password (min 8 chars) are required.' });
    }
    if (['super_admin', 'admin'].includes(role) && req.user.role !== 'super_admin') {
      return res.status(403).json({ error: 'Only Super Admin can create Admin or Super Admin accounts.' });
    }

    const passwordHash = await argon2.hash(String(password), { type: argon2.argon2id });
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanMobile = mobile ? String(mobile).replace(/\D/g, '').slice(-10) : null;

    const inserted = await pool.query(
      `INSERT INTO customers (full_name, mobile, email, password_hash, role, kyc_status, daily_txn_limit_paise, per_txn_limit_paise, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)
       RETURNING id, full_name, mobile, email, role, kyc_status, is_active, created_at`,
      [
        String(fullName).trim(),
        cleanMobile,
        cleanEmail,
        passwordHash,
        role,
        kycStatus,
        Math.round(Number(dailyTxnLimitRupees) * 100),
        Math.round(Number(perTxnLimitRupees) * 100)
      ]
    );
    await writeAudit(req.user, 'admin_create_user', 'customer', inserted.rows[0].id, req, inserted.rows[0]);
    res.status(201).json({ success: true, user: inserted.rows[0] });
  } catch (err) {
    res.status(err.code === '23505' ? 409 : 500).json({ error: err.code === '23505' ? 'Email or mobile already exists.' : err.message });
  }
});

router.patch('/customers/:id', requirePermission('admin.users.manage'), async (req, res) => {
  const { isActive, suspensionReason, kycStatus, kycNotes, role, dailyTxnLimitRupees, perTxnLimitRupees, suspiciousFlag, suspiciousReason } = req.body || {};
  const existingRes = await pool.query(`SELECT * FROM customers WHERE id = $1`, [req.params.id]);
  if (existingRes.rows.length === 0) return res.status(404).json({ error: 'Customer not found' });
  const target = existingRes.rows[0];

  if (isActive === false && (!suspensionReason || String(suspensionReason).trim().length < 3)) {
    return res.status(400).json({ error: 'Mandatory reason (min 3 characters) is required to suspend or block a user.' });
  }
  if (role && ['super_admin', 'admin'].includes(role) && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Only Super Admin can assign Admin or Super Admin roles.' });
  }
  if (target.role === 'super_admin' && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Only Super Admin can modify a Super Admin account.' });
  }

  const dailyPaise = dailyTxnLimitRupees !== undefined ? Math.round(Number(dailyTxnLimitRupees) * 100) : null;
  const perPaise = perTxnLimitRupees !== undefined ? Math.round(Number(perTxnLimitRupees) * 100) : null;
  const cleanSuspensionReason = isActive === true ? null : (suspensionReason ? String(suspensionReason).trim() : null);

  const upd = await pool.query(
    `UPDATE customers
     SET is_active = COALESCE($1, is_active),
         suspension_reason = CASE WHEN $1 = TRUE THEN NULL WHEN $11::text IS NOT NULL THEN $11 ELSE suspension_reason END,
         kyc_status = COALESCE($2, kyc_status),
         kyc_notes = COALESCE($3, kyc_notes),
         kyc_verified_by = CASE WHEN $2 = 'verified' THEN $4 ELSE kyc_verified_by END,
         kyc_verified_at = CASE WHEN $2 = 'verified' THEN NOW() ELSE kyc_verified_at END,
         role = COALESCE($5, role),
         daily_txn_limit_paise = COALESCE($6, daily_txn_limit_paise),
         per_txn_limit_paise = COALESCE($7, per_txn_limit_paise),
         suspicious_flag = COALESCE($8, suspicious_flag),
         suspicious_reason = COALESCE($9, suspicious_reason),
         updated_at = NOW()
     WHERE id = $10
     RETURNING id, full_name, role, kyc_status, is_active, suspension_reason, daily_txn_limit_paise, per_txn_limit_paise, suspicious_flag`,
    [isActive, kycStatus, kycNotes, req.user.id, role, dailyPaise, perPaise, suspiciousFlag, suspiciousReason, req.params.id, cleanSuspensionReason]
  );

  if (isActive === false) {
    await pool.query(
      `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'admin_suspended' WHERE user_id = $1 AND revoked_at IS NULL`,
      [req.params.id]
    );
  }

  await writeAudit(req.user, 'admin_update_customer', 'customer', req.params.id, req, upd.rows[0], {
    role: target.role,
    is_active: target.is_active,
    kyc_status: target.kyc_status
  });
  res.json({ success: true, customer: upd.rows[0] });
});

router.get('/users/:id/activity', requirePermission('admin.users.view'), async (req, res) => {
  const [devices, sessions, logs] = await Promise.all([
    pool.query(`SELECT * FROM devices WHERE user_id = $1 ORDER BY last_active_at DESC LIMIT 30`, [req.params.id]),
    pool.query(`SELECT id, device_name, platform, ip_address, user_agent, last_used_at, revoked_at, revoke_reason, created_at FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`, [req.params.id]),
    pool.query(`SELECT id, action, ip_address, user_agent, severity, after_state, created_at FROM audit_logs WHERE actor_user_id = $1 OR resource_id = $1 ORDER BY created_at DESC LIMIT 50`, [req.params.id])
  ]);
  res.json({ devices: devices.rows, sessions: sessions.rows, auditLogs: logs.rows });
});

// I. User Data Management: Complete Individual Profile, Wallet, Recharge, Bills, Commissions, Refunds, Settlements, Daily/Weekly/Monthly, Login & Security Logs
async function handleGetUserDataReport(req, res) {
  try {
    const report = await buildUserDataReport(req.params.id, req.query || {});
    if (!report) return res.status(404).json({ error: 'User not found' });
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function handleExportUserDataReport(req, res) {
  try {
    const report = await buildUserDataReport(req.params.id, req.query || {});
    if (!report) return res.status(404).json({ error: 'User not found' });
    const format = String(req.query.format || 'csv').toLowerCase() === 'pdf' ? 'pdf' : 'csv';
    const payload = buildUserExportPayload(report, req.query.section || 'ledger');

    await writeAudit(
      req.user,
      'admin_export_user_report',
      'customer',
      req.params.id,
      req,
      { format, section: payload.section, from: req.query.from || null, to: req.query.to || null, rowCount: payload.rows.length }
    );

    const safeFilePrefix = `ABSPAY_User_${payload.section}_${req.params.id}`;
    if (format === 'pdf') {
      const pdfBuf = buildSimplePdf({
        title: payload.title,
        subtitle: payload.subtitle,
        metaLines: payload.metaLines,
        columns: payload.headers.slice(0, 7),
        rows: payload.rows.map((r) => r.slice(0, 7))
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilePrefix}.pdf"`);
      return res.send(pdfBuf);
    }

    const csv = toSafeCsv(payload.headers, payload.rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilePrefix}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

router.get('/users/:id/financial-report', requirePermission('admin.users.view', 'admin.wallet.view'), handleGetUserDataReport);
router.get('/user-data/:id', requirePermission('admin.users.view', 'admin.wallet.view'), handleGetUserDataReport);

router.get('/users/:id/financial-report/export', requirePermission('admin.wallet.view'), handleExportUserDataReport);
router.get('/user-data/:id/export', requirePermission('admin.wallet.view'), handleExportUserDataReport);

// J. Admin Service & Operator Control
router.get('/services', requirePermission('admin.services.manage', 'admin.dashboard.view'), async (_req, res) => {
  const [services, operators, providers] = await Promise.all([
    pool.query(`SELECT * FROM service_configs ORDER BY category DESC, display_name ASC`),
    pool.query(`SELECT * FROM operator_configs ORDER BY service_code, operator_name ASC`),
    pool.query(`SELECT provider_code, provider_name, category, is_active, is_sandbox FROM provider_settings ORDER BY category`)
  ]);
  res.json({ services: services.rows, operators: operators.rows, providers: providers.rows });
});

router.put('/services/:serviceCode', requirePermission('admin.services.manage'), async (req, res) => {
  const {
    isEnabled,
    maintenanceMode,
    b2bApiEnabled,
    providerCode,
    minAmountRupees,
    maxAmountRupees,
    dailyLimitRupees
  } = req.body || {};

  const upd = await pool.query(
    `UPDATE service_configs
     SET is_enabled = COALESCE($1, is_enabled),
         maintenance_mode = COALESCE($2, maintenance_mode),
         b2b_api_enabled = COALESCE($3, b2b_api_enabled),
         provider_code = COALESCE($4, provider_code),
         min_amount_paise = COALESCE($5, min_amount_paise),
         max_amount_paise = COALESCE($6, max_amount_paise),
         daily_limit_paise = COALESCE($7, daily_limit_paise),
         updated_by = $8,
         updated_at = NOW()
     WHERE service_code = $9 RETURNING *`,
    [
      isEnabled,
      maintenanceMode,
      b2bApiEnabled,
      providerCode,
      minAmountRupees !== undefined ? Math.round(Number(minAmountRupees) * 100) : null,
      maxAmountRupees !== undefined ? Math.round(Number(maxAmountRupees) * 100) : null,
      dailyLimitRupees !== undefined ? Math.round(Number(dailyLimitRupees) * 100) : null,
      req.user.id,
      req.params.serviceCode
    ]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Service not found' });
  await writeAudit(req.user, 'admin_update_service', 'service_config', req.params.serviceCode, req, upd.rows[0]);
  res.json({ success: true, service: upd.rows[0] });
});

router.put('/operators/:operatorCode', requirePermission('admin.services.manage'), async (req, res) => {
  const { isEnabled, minAmountRupees, maxAmountRupees } = req.body || {};
  const upd = await pool.query(
    `UPDATE operator_configs
     SET is_enabled = COALESCE($1, is_enabled),
         min_amount_paise = COALESCE($2, min_amount_paise),
         max_amount_paise = COALESCE($3, max_amount_paise),
         updated_by = $4,
         updated_at = NOW()
     WHERE operator_code = $5 RETURNING *`,
    [
      isEnabled,
      minAmountRupees !== undefined ? Math.round(Number(minAmountRupees) * 100) : null,
      maxAmountRupees !== undefined ? Math.round(Number(maxAmountRupees) * 100) : null,
      req.user.id,
      req.params.operatorCode
    ]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Operator not found' });
  await writeAudit(req.user, 'admin_update_operator', 'operator_config', req.params.operatorCode, req, upd.rows[0]);
  res.json({ success: true, operator: upd.rows[0] });
});

router.put('/users/:id/services/:serviceCode', requirePermission('admin.users.manage', 'admin.services.manage'), async (req, res) => {
  const { isEnabled = true, customMinRupees, customMaxRupees, customDailyLimitRupees } = req.body || {};
  const ins = await pool.query(
    `INSERT INTO user_service_permissions (user_id, service_code, is_enabled, custom_min_amount_paise, custom_max_amount_paise, custom_daily_limit_paise, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (user_id, service_code) DO UPDATE SET
       is_enabled = EXCLUDED.is_enabled,
       custom_min_amount_paise = EXCLUDED.custom_min_amount_paise,
       custom_max_amount_paise = EXCLUDED.custom_max_amount_paise,
       custom_daily_limit_paise = EXCLUDED.custom_daily_limit_paise,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()
     RETURNING *`,
    [
      req.params.id,
      req.params.serviceCode,
      Boolean(isEnabled),
      customMinRupees !== undefined && customMinRupees !== '' ? Math.round(Number(customMinRupees) * 100) : null,
      customMaxRupees !== undefined && customMaxRupees !== '' ? Math.round(Number(customMaxRupees) * 100) : null,
      customDailyLimitRupees !== undefined && customDailyLimitRupees !== '' ? Math.round(Number(customDailyLimitRupees) * 100) : null,
      req.user.id
    ]
  );
  await writeAudit(req.user, 'admin_user_service_override', 'user_service_permission', `${req.params.id}:${req.params.serviceCode}`, req, ins.rows[0]);
  res.json({ success: true, permission: ins.rows[0] });
});

router.put('/users/:id/commissions', requirePermission('admin.commissions.manage'), async (req, res) => {
  const { serviceType, operatorCode = 'ALL', commissionMode = 'percent', rateValue, isActive = true } = req.body || {};
  if (!serviceType || rateValue === undefined) {
    return res.status(400).json({ error: 'serviceType and rateValue are required.' });
  }
  const ins = await pool.query(
    `INSERT INTO user_commission_overrides (user_id, service_type, operator_code, commission_mode, rate_value, is_active, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (user_id, service_type, operator_code) DO UPDATE SET
       commission_mode = EXCLUDED.commission_mode,
       rate_value = EXCLUDED.rate_value,
       is_active = EXCLUDED.is_active,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()
     RETURNING *`,
    [req.params.id, serviceType, String(operatorCode).toUpperCase(), commissionMode, Number(rateValue), Boolean(isActive), req.user.id]
  );
  await writeAudit(req.user, 'admin_user_commission_override', 'user_commission_override', req.params.id, req, ins.rows[0]);
  res.json({ success: true, override: ins.rows[0] });
});

// K. Admin Wallet Management & Mandatory-Audit Manual Adjustments
router.get('/wallets', requirePermission('admin.wallet.view'), async (req, res) => {
  const { q, category } = req.query || {};
  const params = [];
  const lConds = [];
  if (category) {
    params.push(String(category));
    lConds.push(`wl.ledger_category = $${params.length}`);
  }
  if (q) {
    params.push(`%${String(q).trim()}%`);
    lConds.push(`(c.full_name ILIKE $${params.length} OR c.mobile ILIKE $${params.length} OR wl.narration ILIKE $${params.length} OR wl.reference_number ILIKE $${params.length})`);
  }
  const whereLedger = lConds.length ? `WHERE ${lConds.join(' AND ')}` : '';

  const [wallets, ledger] = await Promise.all([
    pool.query(
      `SELECT c.id, c.full_name, c.mobile, c.email, c.role, c.wallet_balance_paise, c.is_active
       FROM customers c ORDER BY c.wallet_balance_paise DESC LIMIT 200`
    ),
    pool.query(
      `SELECT wl.*, c.full_name, c.mobile, c.role
       FROM wallet_ledger wl
       JOIN customers c ON c.id = wl.user_id
       ${whereLedger}
       ORDER BY wl.created_at DESC LIMIT 200`,
      params
    )
  ]);

  res.json({ wallets: wallets.rows, ledger: ledger.rows });
});

router.post('/users/:id/wallet-adjust', requirePermission('admin.wallet.adjust'), async (req, res) => {
  try {
    const { direction, amountRupees, reason, referenceId } = req.body || {};
    const amountPaise = Math.round(Number(amountRupees) * 100);
    const cleanReason = String(reason || '').trim();
    if (!['credit', 'debit'].includes(direction)) {
      return res.status(400).json({ error: 'direction must be credit or debit.' });
    }
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      return res.status(400).json({ error: 'Adjustment amount must be greater than zero.' });
    }
    if (cleanReason.length < 5) {
      return res.status(400).json({ error: 'Mandatory audit reason (min 5 characters) is required for wallet adjustment.' });
    }

    const adjRef = String(referenceId || '').trim() || `ADJ_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const dup = await pool.query(`SELECT id FROM wallet_ledger WHERE reference_number = $1 LIMIT 1`, [adjRef]);
    if (dup.rows.length > 0) {
      return res.status(409).json({ error: `Duplicate adjustment referenceId: ${adjRef}` });
    }

    const result = await withTransaction(async (client) => {
      const args = {
        userId: req.params.id,
        transactionId: null,
        amountPaise,
        narration: `Admin ${direction.toUpperCase()}: ${cleanReason} [${adjRef}]`,
        ledgerCategory: 'admin_adjustment',
        referenceNumber: adjRef,
        status: 'success',
        auditReason: cleanReason,
        createdBy: req.user.id
      };
      const entry = direction === 'credit'
        ? await creditWalletAtomic(client, args)
        : await debitWalletAtomic(client, args);

      return entry;
    });

    await writeAudit(
      req.user,
      `admin_wallet_${direction}`,
      'wallet_ledger',
      req.params.id,
      req,
      { referenceNumber: adjRef, amountPaise, balanceAfterPaise: result.balanceAfterPaise, reason: cleanReason },
      { balanceBeforePaise: result.balanceBeforePaise },
      'warning'
    );

    sendNotification({
      userId: req.params.id,
      eventType: 'wallet_update',
      title: `Wallet ${direction === 'credit' ? 'Credited' : 'Debited'} by Admin`,
      body: `₹${(amountPaise / 100).toFixed(2)} — ${cleanReason} (Ref: ${adjRef})`
    }).catch(() => {});

    res.json({ success: true, referenceNumber: adjRef, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Companies & API Clients
router.get('/companies', requirePermission('admin.api.manage', 'admin.users.view'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT c.*, u.full_name AS owner_name, u.mobile AS owner_mobile, u.email AS owner_email
     FROM companies c JOIN customers u ON u.id = c.owner_user_id ORDER BY c.created_at DESC`
  );
  res.json({ companies: rows.rows });
});

router.patch('/companies/:id', requirePermission('admin.api.manage'), async (req, res) => {
  const { approvalStatus } = req.body || {};
  const upd = await pool.query(
    `UPDATE companies
     SET approval_status = $1, approved_by = $2, approved_at = NOW(), updated_at = NOW()
     WHERE id = $3 RETURNING *`,
    [approvalStatus, req.user.id, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Company not found' });
  await writeAudit(req.user, 'admin_company_status', 'company', req.params.id, req, { approvalStatus });
  res.json({ success: true, company: upd.rows[0] });
});

router.get('/api-clients', requirePermission('admin.api.manage'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT ac.id, ac.client_name, ac.client_id, ac.ip_whitelist, ac.permissions, ac.rate_limit_per_min,
            ac.sandbox_enabled, ac.live_enabled, ac.pricing_plan, ac.status, c.company_name
     FROM api_clients ac JOIN companies c ON c.id = ac.company_id ORDER BY ac.created_at DESC`
  );
  res.json({ apiClients: rows.rows });
});

router.patch('/api-clients/:id', requirePermission('admin.api.manage'), async (req, res) => {
  const { status, liveEnabled, sandboxEnabled, rateLimitPerMin, pricingPlan, permissions } = req.body || {};
  const upd = await pool.query(
    `UPDATE api_clients
     SET status = COALESCE($1, status),
         live_enabled = COALESCE($2, live_enabled),
         sandbox_enabled = COALESCE($3, sandbox_enabled),
         rate_limit_per_min = COALESCE($4, rate_limit_per_min),
         pricing_plan = COALESCE($5, pricing_plan),
         permissions = COALESCE($6::jsonb, permissions),
         updated_at = NOW()
     WHERE id = $7
     RETURNING id, client_name, client_id, ip_whitelist, permissions, rate_limit_per_min, sandbox_enabled, live_enabled, pricing_plan, status`,
    [status, liveEnabled, sandboxEnabled, rateLimitPerMin, pricingPlan, permissions ? JSON.stringify(permissions) : null, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'API client not found' });
  await writeAudit(req.user, 'admin_update_api_client', 'api_client', req.params.id, req, upd.rows[0]);
  res.json({ success: true, apiClient: upd.rows[0] });
});

// Commissions & Providers
router.get('/commissions', requirePermission('admin.commissions.manage', 'admin.dashboard.view'), async (_req, res) => {
  const rows = await pool.query('SELECT * FROM commissions ORDER BY created_at DESC');
  res.json({ commissions: rows.rows });
});

router.post('/commissions', requirePermission('admin.commissions.manage'), async (req, res) => {
  const {
    ruleName,
    targetRole,
    serviceType,
    operatorCode = 'ALL',
    commissionMode = 'percent',
    rateValue,
    surchargeValue = 0,
    distributorSharePercent = 0,
    superDistributorSharePercent = 0,
    minAmountRupees = 10,
    maxAmountRupees = 100000,
    effectiveFrom = null,
    effectiveTo = null
  } = req.body || {};
  if (!ruleName || !targetRole || !serviceType || rateValue === undefined) {
    return res.status(400).json({ error: 'ruleName, targetRole, serviceType, and rateValue are required.' });
  }
  const ins = await pool.query(
    `INSERT INTO commissions
      (rule_name, target_role, service_type, operator_code, commission_mode, rate_value, surcharge_value,
       distributor_share_percent, super_distributor_share_percent, min_amount_paise, max_amount_paise,
       effective_from, effective_to, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *`,
    [
      String(ruleName).trim(),
      targetRole,
      serviceType,
      String(operatorCode).toUpperCase(),
      commissionMode,
      Number(rateValue),
      Number(surchargeValue || 0),
      Number(distributorSharePercent || 0),
      Number(superDistributorSharePercent || 0),
      Math.round(Number(minAmountRupees || 10) * 100),
      Math.round(Number(maxAmountRupees || 100000) * 100),
      effectiveFrom || null,
      effectiveTo || null,
      req.user.id
    ]
  );
  await writeAudit(req.user, 'admin_create_commission', 'commission', ins.rows[0].id, req, ins.rows[0]);
  res.status(201).json({ success: true, commission: ins.rows[0] });
});

router.get('/providers', requirePermission('admin.services.manage', 'admin.api.manage', 'admin.dashboard.view'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT id, provider_code, provider_name, category, base_url, is_sandbox, is_active, priority,
            routing_weight, timeout_ms, retry_count, supported_methods, last_health_check_at,
            last_health_status, last_latency_ms, updated_at
     FROM provider_settings ORDER BY category, priority`
  );
  res.json({ providers: rows.rows });
});

router.put('/providers/:providerCode', requirePermission('admin.services.manage', 'admin.api.manage'), async (req, res) => {
  const { baseUrl, isSandbox, isActive, priority } = req.body || {};
  const upd = await pool.query(
    `UPDATE provider_settings
     SET base_url = COALESCE($1, base_url),
         is_sandbox = COALESCE($2, is_sandbox),
         is_active = COALESCE($3, is_active),
         priority = COALESCE($4, priority),
         updated_by = $5,
         updated_at = NOW()
     WHERE provider_code = $6 RETURNING *`,
    [baseUrl, isSandbox, isActive, priority, req.user.id, req.params.providerCode]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Provider not found' });
  await writeAudit(req.user, 'admin_update_provider', 'provider_setting', req.params.providerCode, req, upd.rows[0]);
  res.json({ success: true, provider: upd.rows[0] });
});

// Settings
router.get('/settings', requirePermission('admin.dashboard.view'), async (_req, res) => {
  const rows = await pool.query('SELECT * FROM system_settings ORDER BY category, setting_key');
  res.json({ settings: rows.rows });
});

router.put('/settings/:key', requirePermission('admin.roles.manage', 'admin.services.manage'), async (req, res) => {
  const { value, category = 'system' } = req.body || {};
  const upd = await pool.query(
    `INSERT INTO system_settings (setting_key, setting_value, category, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, $4, NOW())
     ON CONFLICT (setting_key) DO UPDATE SET
       setting_value = EXCLUDED.setting_value,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()
     RETURNING *`,
    [req.params.key, JSON.stringify(value || {}), category, req.user.id]
  );
  await writeAudit(req.user, 'admin_update_setting', 'system_setting', req.params.key, req, upd.rows[0]);
  res.json({ success: true, setting: upd.rows[0] });
});

// M. Live Transaction Management (Search, Filters, Pagination, Export, Strict Reconciliation)
function buildAdminTxnFilters(query) {
  const params = [];
  const conds = [];
  if (query.q) {
    params.push(`%${String(query.q).trim()}%`);
    conds.push(`(t.reference_id ILIKE $${params.length} OR c.full_name ILIKE $${params.length} OR c.mobile ILIKE $${params.length} OR t.provider_txn_id ILIKE $${params.length} OR r.subscriber_number ILIKE $${params.length} OR b.consumer_number ILIKE $${params.length})`);
  }
  if (query.service) {
    params.push(String(query.service));
    conds.push(`(t.service_code = $${params.length} OR t.txn_type = $${params.length} OR b.category = $${params.length})`);
  }
  if (query.provider) {
    params.push(String(query.provider));
    conds.push(`t.provider_code = $${params.length}`);
  }
  if (query.status) {
    params.push(String(query.status));
    conds.push(`t.status = $${params.length}`);
  }
  if (query.from) {
    params.push(new Date(String(query.from)).toISOString());
    conds.push(`t.created_at >= $${params.length}`);
  }
  if (query.to) {
    const endDate = new Date(String(query.to));
    if (String(query.to).length <= 10) endDate.setHours(23, 59, 59, 999);
    params.push(endDate.toISOString());
    conds.push(`t.created_at <= $${params.length}`);
  }
  return { whereSql: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
}

router.get('/transactions', requirePermission('admin.transactions.view'), async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
  const page = Math.max(parseInt(req.query.page || '1', 10), 1);
  const offset = (page - 1) * limit;
  const { whereSql, params } = buildAdminTxnFilters(req.query || {});
  const listParams = [...params, limit, offset];

  const [countRes, rowsRes] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS total
       FROM transactions t
       JOIN customers c ON c.id = t.user_id
       LEFT JOIN recharge_records r ON r.transaction_id = t.id
       LEFT JOIN bill_payment_records b ON b.transaction_id = t.id
       ${whereSql}`,
      params
    ),
    pool.query(
      `SELECT t.*, c.full_name, c.mobile,
              COALESCE(r.subscriber_number, b.consumer_number, '') AS customer_number,
              COALESCE(r.operator_code, b.biller_name, t.provider_code, '') AS operator_label
       FROM transactions t
       JOIN customers c ON c.id = t.user_id
       LEFT JOIN recharge_records r ON r.transaction_id = t.id
       LEFT JOIN bill_payment_records b ON b.transaction_id = t.id
       ${whereSql}
       ORDER BY t.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    )
  ]);

  const transactions = rowsRes.rows.map((r) => ({
    ...r,
    customer_number_masked: r.customer_number ? maskRecipient(r.customer_number) : '-'
  }));

  res.json({
    transactions,
    total: countRes.rows[0].total,
    page,
    limit
  });
});

router.get('/transactions/export', requirePermission('admin.transactions.view'), async (req, res) => {
  const format = String(req.query.format || 'csv').toLowerCase();
  const { whereSql, params } = buildAdminTxnFilters(req.query || {});
  const rowsRes = await pool.query(
    `SELECT t.reference_id, t.user_id, c.full_name,
            COALESCE(r.subscriber_number, b.consumer_number, c.mobile, '-') AS customer_number,
            COALESCE(t.service_code, t.txn_type) AS service_label,
            COALESCE(t.provider_code, '-') AS provider_code,
            t.amount_paise, t.commission_paise, t.status, t.provider_txn_id, t.created_at
     FROM transactions t
     JOIN customers c ON c.id = t.user_id
     LEFT JOIN recharge_records r ON r.transaction_id = t.id
     LEFT JOIN bill_payment_records b ON b.transaction_id = t.id
     ${whereSql}
     ORDER BY t.created_at DESC LIMIT 1000`,
    params
  );

  const rows = rowsRes.rows.map((r) => [
    r.reference_id,
    r.full_name,
    r.customer_number,
    r.service_label,
    r.provider_code,
    (Number(r.amount_paise) / 100).toFixed(2),
    (Number(r.commission_paise) / 100).toFixed(2),
    r.status,
    r.provider_txn_id || '-',
    new Date(r.created_at).toISOString().slice(0, 19).replace('T', ' ')
  ]);

  if (format === 'pdf') {
    const pdfBuf = buildSimplePdf({
      title: 'ABSPAY Master Live Transactions Export',
      subtitle: `Generated by ${req.user.email} (${req.user.role})`,
      metaLines: [`Timestamp: ${new Date().toISOString()} | Records: ${rows.length}`],
      columns: ['Ref ID', 'User', 'Number', 'Service', 'Prov', 'Amt', 'Comm', 'Status'],
      rows: rows.map((r) => r.slice(0, 8))
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ABSPAY_Admin_Transactions_${Date.now()}.pdf"`);
    return res.send(pdfBuf);
  }

  const csv = toSafeCsv(
    ['ReferenceID', 'User', 'CustomerNumber', 'Service', 'Provider', 'AmountINR', 'CommissionINR', 'Status', 'ProviderRef', 'DateTime'],
    rows
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="ABSPAY_Admin_Transactions_${Date.now()}.csv"`);
  res.send(csv);
});

// Provider-Verified Transaction Reconciliation (NEVER marks uncertain txn as success without upstream verification)
router.post('/transactions/:id/reconcile', requirePermission('admin.transactions.reconcile'), async (req, res) => {
  try {
    const txnRes = await pool.query(`SELECT * FROM transactions WHERE id = $1`, [req.params.id]);
    if (txnRes.rows.length === 0) return res.status(404).json({ error: 'Transaction not found' });
    const txn = txnRes.rows[0];
    if (!['pending', 'processing', 'initiated'].includes(txn.status)) {
      return res.status(409).json({ error: `Transaction is already in final state: ${txn.status}` });
    }

    const verified = await verifyUpstreamTransactionStatus(txn);
    if (verified.verifiedStatus === 'pending') {
      return res.json({
        success: true,
        reconciled: false,
        status: 'pending',
        message: 'Upstream provider still reports PENDING. Not marked successful.'
      });
    }

    const updated = await withTransaction(async (client) => {
      const locked = await client.query(`SELECT * FROM transactions WHERE id = $1 FOR UPDATE`, [txn.id]);
      const cur = locked.rows[0];
      if (!['pending', 'processing', 'initiated'].includes(cur.status)) {
        return cur;
      }

      if (verified.verifiedStatus === 'failed') {
        await creditWalletAtomic(client, {
          userId: cur.user_id,
          transactionId: cur.id,
          amountPaise: Number(cur.net_amount_paise),
          narration: `Reconciled failure auto-refund (${cur.reference_id})`,
          ledgerCategory: 'refund_credit',
          referenceNumber: `RFD_${cur.reference_id}`,
          status: 'success',
          createdBy: req.user.id
        });
      }

      const upd = await client.query(
        `UPDATE transactions
         SET status = $1,
             provider_txn_id = COALESCE($2, provider_txn_id),
             operator_ref = COALESCE($3, operator_ref),
             provider_charge_paise = $4,
             verified_at = CASE WHEN $1 = 'success' THEN NOW() ELSE verified_at END,
             reconciled_at = NOW(),
             reconciled_by = $5,
             updated_at = NOW()
         WHERE id = $6 RETURNING *`,
        [verified.verifiedStatus, verified.providerTxnId, verified.operatorRef, verified.providerChargePaise, req.user.id, cur.id]
      );
      let row = upd.rows[0];
      if (row.status === 'success') {
        const comm = await awardCommissionIfVerifiedSuccess(client, row, {
          serviceType: row.service_code || row.txn_type,
          operatorCode: row.metadata?.operatorCode || 'ALL'
        });
        if (comm.commissionPaise > 0) row = { ...row, commission_paise: comm.commissionPaise };
      }
      return row;
    });

    await writeAudit(req.user, 'admin_reconcile_transaction', 'transaction', req.params.id, req, { verifiedStatus: verified.verifiedStatus });
    broadcastEvent({ type: 'transaction_update', userId: updated.user_id, transaction: updated });
    res.json({ success: true, reconciled: true, transaction: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Verified Refunds
router.post('/refunds/:txnId/process', requirePermission('admin.refunds.process'), async (req, res) => {
  try {
    const cleanReason = String(req.body?.reason || '').trim();
    if (cleanReason.length < 5) {
      return res.status(400).json({ error: 'Mandatory refund reason (min 5 characters) is required.' });
    }
    const result = await withTransaction(async (client) => {
      const txnRes = await client.query('SELECT * FROM transactions WHERE id = $1 FOR UPDATE', [req.params.txnId]);
      if (txnRes.rows.length === 0) throw Object.assign(new Error('Transaction not found'), { statusCode: 404 });
      const txn = txnRes.rows[0];
      if (txn.status === 'refunded') throw Object.assign(new Error('Already refunded'), { statusCode: 409 });

      await creditWalletAtomic(client, {
        userId: txn.user_id,
        transactionId: txn.id,
        amountPaise: Number(txn.net_amount_paise),
        narration: `Admin Refund: ${cleanReason} (${txn.reference_id})`,
        ledgerCategory: 'refund_credit',
        referenceNumber: `RFD_${txn.reference_id}`,
        status: 'success',
        auditReason: cleanReason,
        createdBy: req.user.id
      });
      await client.query(`UPDATE transactions SET status = 'refunded', updated_at = NOW() WHERE id = $1`, [txn.id]);
      const refIns = await client.query(
        `INSERT INTO refunds (original_transaction_id, user_id, amount_paise, reason, status, initiated_by, approved_by, processed_at)
         VALUES ($1, $2, $3, $4, 'processed', $5, $5, NOW()) RETURNING *`,
        [txn.id, txn.user_id, txn.net_amount_paise, cleanReason, req.user.id]
      );
      return { refund: refIns.rows[0], userId: txn.user_id, referenceId: txn.reference_id, amountPaise: Number(txn.net_amount_paise) };
    });

    sendNotification({
      userId: result.userId,
      eventType: 'refund_confirmation',
      title: 'Refund Processed',
      body: `₹${(result.amountPaise / 100).toFixed(2)} refunded for Ref ${result.referenceId}.`
    }).catch(() => {});

    await writeAudit(req.user, 'admin_process_refund', 'transaction', req.params.txnId, req, result.refund, null, 'warning');
    res.json({ success: true, refund: result.refund });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/settlements/:id/process', requirePermission('admin.settlements.process'), async (req, res) => {
  try {
    const { utrNumber, status = 'settled' } = req.body || {};
    const settled = await withTransaction(async (client) => {
      const sRes = await client.query('SELECT * FROM settlements WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (sRes.rows.length === 0) throw Object.assign(new Error('Settlement not found'), { statusCode: 404 });
      const s = sRes.rows[0];
      if (s.status === 'settled') throw Object.assign(new Error('Already settled'), { statusCode: 409 });
      if (status === 'settled') {
        await debitWalletAtomic(client, {
          userId: s.user_id,
          transactionId: null,
          amountPaise: Number(s.amount_paise),
          narration: `Settlement ${s.settlement_mode} UTR ${utrNumber || 'MANUAL'}`,
          ledgerCategory: 'admin_adjustment',
          referenceNumber: `STL_${s.id}`,
          status: 'success',
          auditReason: `Bank settlement ${s.settlement_mode}`,
          createdBy: req.user.id
        });
      }
      const upd = await client.query(
        `UPDATE settlements SET status = $1, utr_number = $2, approved_by = $3, settled_at = NOW() WHERE id = $4 RETURNING *`,
        [status, utrNumber || null, req.user.id, s.id]
      );
      return upd.rows[0];
    });
    await writeAudit(req.user, 'admin_process_settlement', 'settlement', req.params.id, req, settled);
    res.json({ success: true, settlement: settled });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// N. Configurable Role Permissions (Super Admin only)
router.get('/roles', requirePermission('admin.roles.manage', 'admin.dashboard.view'), async (_req, res) => {
  const rows = await pool.query(`SELECT role, display_name, permissions, updated_at FROM role_permissions ORDER BY role`);
  res.json({ roles: rows.rows });
});

router.put('/roles/:role', requirePermission('admin.roles.manage'), async (req, res) => {
  if (req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Only Super Admin can modify role permissions.' });
  }
  if (req.params.role === 'super_admin') {
    return res.status(400).json({ error: 'Super Admin permissions cannot be restricted.' });
  }
  const { permissions } = req.body || {};
  if (!permissions || typeof permissions !== 'object') {
    return res.status(400).json({ error: 'permissions object is required.' });
  }
  const upd = await pool.query(
    `UPDATE role_permissions SET permissions = $1::jsonb, updated_by = $2, updated_at = NOW() WHERE role = $3 RETURNING *`,
    [JSON.stringify(permissions), req.user.id, req.params.role]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Role not found' });
  await writeAudit(req.user, 'admin_update_role_permissions', 'role_permission', req.params.role, req, upd.rows[0]);
  res.json({ success: true, role: upd.rows[0] });
});

router.post('/notifications/broadcast', requirePermission('admin.support.manage', 'admin.users.manage'), async (req, res) => {
  const { title, body } = req.body || {};
  if (!title || !body) return res.status(400).json({ error: 'title and body are required.' });
  const results = await broadcastAnnouncement({ title, body });
  await writeAudit(req.user, 'admin_fcm_broadcast', 'notification', 'all', req, { count: results.length });
  res.json({ success: true, dispatchedCount: results.length });
});

router.get('/audit-logs', requirePermission('admin.audit.view'), async (_req, res) => {
  const rows = await pool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150');
  res.json({ auditLogs: rows.rows });
});

router.get('/api-logs', requirePermission('admin.api.manage', 'admin.audit.view'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT l.*, ac.client_name, ac.client_id FROM api_logs l
     LEFT JOIN api_clients ac ON ac.id = l.api_client_id
     ORDER BY l.created_at DESC LIMIT 150`
  );
  res.json({ apiLogs: rows.rows });
});

router.get('/distributors', requirePermission('admin.users.view', 'admin.distributors.manage'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT d.*, u.full_name, u.mobile, u.email, u.wallet_balance_paise, u.is_active,
            sd.business_name AS super_distributor_name,
            (SELECT COUNT(*)::int FROM retailers r WHERE r.distributor_id = d.id) AS retailer_count
     FROM distributors d
     JOIN customers u ON u.id = d.user_id
     LEFT JOIN super_distributors sd ON sd.id = d.super_distributor_id
     ORDER BY d.created_at DESC`
  );
  res.json({ distributors: rows.rows });
});

router.patch('/distributors/:id', requirePermission('admin.users.manage', 'admin.distributors.manage'), async (req, res) => {
  const { status, commissionTier, commissionSharePercent, maxRetailers, superDistributorId, territory, kycNotes } = req.body || {};
  const upd = await pool.query(
    `UPDATE distributors
     SET status = COALESCE($1, status),
         commission_tier = COALESCE($2, commission_tier),
         commission_share_percent = COALESCE($3, commission_share_percent),
         max_retailers = COALESCE($4, max_retailers),
         super_distributor_id = COALESCE($5, super_distributor_id),
         territory = COALESCE($6, territory),
         kyc_notes = COALESCE($7, kyc_notes),
         updated_at = NOW()
     WHERE id = $8 RETURNING *`,
    [
      status,
      commissionTier,
      commissionSharePercent !== undefined ? Number(commissionSharePercent) : null,
      maxRetailers,
      superDistributorId === '' ? null : superDistributorId,
      territory,
      kycNotes,
      req.params.id
    ]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Distributor not found' });
  if (status === 'suspended' || status === 'active') {
    await pool.query(`UPDATE customers SET is_active = $1, updated_at = NOW() WHERE id = $2`, [status === 'active', upd.rows[0].user_id]);
  }
  await writeAudit(req.user, 'admin_update_distributor', 'distributor', req.params.id, req, upd.rows[0]);
  res.json({ success: true, distributor: upd.rows[0] });
});

router.get('/retailers', requirePermission('admin.users.view'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT r.*, u.full_name, u.mobile, u.email, u.wallet_balance_paise
     FROM retailers r JOIN customers u ON u.id = r.user_id ORDER BY r.created_at DESC`
  );
  res.json({ retailers: rows.rows });
});

router.patch('/retailers/:id', requirePermission('admin.users.manage'), async (req, res) => {
  const { status, commissionTier } = req.body || {};
  const upd = await pool.query(
    `UPDATE retailers
     SET status = COALESCE($1, status),
         commission_tier = COALESCE($2, commission_tier),
         updated_at = NOW()
     WHERE id = $3 RETURNING *`,
    [status, commissionTier, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Retailer not found' });
  await writeAudit(req.user, 'admin_update_retailer', 'retailer', req.params.id, req, upd.rows[0]);
  res.json({ success: true, retailer: upd.rows[0] });
});

router.get('/refunds', requirePermission('admin.wallet.view', 'admin.refunds.process'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT r.*, t.reference_id, c.full_name, c.mobile
     FROM refunds r
     JOIN transactions t ON t.id = r.original_transaction_id
     JOIN customers c ON c.id = r.user_id
     ORDER BY r.created_at DESC LIMIT 100`
  );
  res.json({ refunds: rows.rows });
});

router.get('/settlements', requirePermission('admin.wallet.view', 'admin.settlements.process'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT s.*, c.full_name, c.mobile, co.company_name
     FROM settlements s
     JOIN customers c ON c.id = s.user_id
     LEFT JOIN companies co ON co.id = s.company_id
     ORDER BY s.created_at DESC LIMIT 100`
  );
  res.json({ settlements: rows.rows });
});

router.get('/offers', requirePermission('admin.dashboard.view'), async (_req, res) => {
  const rows = await pool.query('SELECT * FROM offers ORDER BY created_at DESC');
  res.json({ offers: rows.rows });
});

router.post('/offers', requirePermission('admin.services.manage', 'admin.users.manage'), async (req, res) => {
  const { code, title, description, serviceType = 'all', cashbackPercent = 0, maxCashbackPaise = 5000, minTxnPaise = 9900 } = req.body || {};
  if (!code || !title) return res.status(400).json({ error: 'Offer code and title are required.' });
  const ins = await pool.query(
    `INSERT INTO offers (code, title, description, service_type, cashback_percent, max_cashback_paise, min_txn_paise, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE) RETURNING *`,
    [String(code).trim().toUpperCase(), String(title).trim(), String(description || ''), serviceType, Number(cashbackPercent), Number(maxCashbackPaise), Number(minTxnPaise)]
  );
  await writeAudit(req.user, 'admin_create_offer', 'offer', ins.rows[0].id, req, ins.rows[0]);
  res.status(201).json({ success: true, offer: ins.rows[0] });
});

router.patch('/offers/:id', requirePermission('admin.services.manage', 'admin.users.manage'), async (req, res) => {
  const { isActive } = req.body || {};
  const upd = await pool.query(
    `UPDATE offers SET is_active = COALESCE($1, is_active) WHERE id = $2 RETURNING *`,
    [isActive, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Offer not found' });
  res.json({ success: true, offer: upd.rows[0] });
});

router.get('/tickets', requirePermission('admin.support.manage'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT st.*, c.full_name, c.mobile, c.email
     FROM support_tickets st JOIN customers c ON c.id = st.user_id
     ORDER BY st.created_at DESC LIMIT 100`
  );
  res.json({ tickets: rows.rows });
});

router.patch('/tickets/:id', requirePermission('admin.support.manage'), async (req, res) => {
  const { status, adminReply } = req.body || {};
  const upd = await pool.query(
    `UPDATE support_tickets
     SET status = COALESCE($1, status),
         admin_reply = COALESCE($2, admin_reply),
         updated_at = NOW()
     WHERE id = $3 RETURNING *`,
    [status, adminReply, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Ticket not found' });
  await writeAudit(req.user, 'admin_update_ticket', 'support_ticket', req.params.id, req, upd.rows[0]);
  res.json({ success: true, ticket: upd.rows[0] });
});

router.post('/security/2fa/setup', async (req, res) => {
  const secret = authenticator.generateSecret();
  await pool.query(
    `UPDATE customers SET totp_secret_encrypted = $1, updated_at = NOW() WHERE id = $2`,
    [secret, req.user.id]
  );
  const otpauthUrl = authenticator.keyuri(req.user.email || req.user.mobile || 'admin', 'ABSPAY Master Admin', secret);
  res.json({ success: true, secret, otpauthUrl });
});

router.post('/security/2fa/enable', async (req, res) => {
  const { totpCode } = req.body || {};
  const uRes = await pool.query('SELECT totp_secret_encrypted FROM customers WHERE id = $1', [req.user.id]);
  const secret = uRes.rows[0]?.totp_secret_encrypted;
  if (!secret || !totpCode || !authenticator.check(String(totpCode).trim(), secret)) {
    return res.status(400).json({ error: 'Invalid 6-digit Authenticator code.' });
  }
  await pool.query(`UPDATE customers SET totp_enabled = TRUE, updated_at = NOW() WHERE id = $1`, [req.user.id]);
  await writeAudit(req.user, 'admin_enable_2fa', 'customer', req.user.id, req);
  res.json({ success: true, totpEnabled: true });
});

router.post('/security/2fa/disable', async (req, res) => {
  const { currentPassword } = req.body || {};
  if (!currentPassword || !req.user.password_hash || !(await argon2.verify(req.user.password_hash, currentPassword))) {
    return res.status(401).json({ error: 'Current password is required to disable 2FA.' });
  }
  await pool.query(`UPDATE customers SET totp_enabled = FALSE, updated_at = NOW() WHERE id = $1`, [req.user.id]);
  await writeAudit(req.user, 'admin_disable_2fa', 'customer', req.user.id, req);
  res.json({ success: true, totpEnabled: false });
});

router.post('/security/change-password', async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 8) {
    return res.status(400).json({ error: 'Current password and new password (min 8 chars) are required.' });
  }
  if (!req.user.password_hash || !(await argon2.verify(req.user.password_hash, String(currentPassword)))) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  const newHash = await argon2.hash(String(newPassword), { type: argon2.argon2id });
  await pool.query(`UPDATE customers SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [newHash, req.user.id]);
  await writeAudit(req.user, 'admin_change_password', 'customer', req.user.id, req);
  res.json({ success: true });
});

module.exports = router;
