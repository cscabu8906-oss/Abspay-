const express = require('express');
const argon2 = require('argon2');
const { authenticator } = require('otplib');
const { pool, withTransaction } = require('../db/pool');
const { requireAuth, requireRole, getClientIp } = require('../middleware/auth');
const { creditWalletAtomic, debitWalletAtomic } = require('../services/ledger');
const { broadcastAnnouncement, sendNotification } = require('../services/fcm');

const router = express.Router();

router.use(requireAuth);
router.use(requireRole('super_admin', 'company_admin'));

async function writeAudit(actor, action, resourceType, resourceId, req, afterState = null) {
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, after_state, severity)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'info')`,
    [actor.id, actor.role, action, resourceType, String(resourceId || ''), getClientIp(req) || null, afterState ? JSON.stringify(afterState) : null]
  );
}

router.get('/overview', async (_req, res) => {
  const [customers, companies, distributors, retailers, txns, pendingRefunds, pendingSettlements, apiLogs] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(wallet_balance_paise), 0)::bigint AS float_paise FROM customers`),
    pool.query(`SELECT COUNT(*)::int AS count, COUNT(*) FILTER (WHERE approval_status='pending')::int AS pending FROM companies`),
    pool.query(`SELECT COUNT(*)::int AS count FROM distributors`),
    pool.query(`SELECT COUNT(*)::int AS count FROM retailers`),
    pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amount_paise) FILTER (WHERE status='success'), 0)::bigint AS success_volume_paise FROM transactions`),
    pool.query(`SELECT COUNT(*)::int AS count FROM refunds WHERE status='pending'`),
    pool.query(`SELECT COUNT(*)::int AS count FROM settlements WHERE status='requested'`),
    pool.query(`SELECT COUNT(*)::int AS count FROM api_logs WHERE created_at > NOW() - INTERVAL '24 hours'`)
  ]);

  res.json({
    metrics: {
      totalCustomers: customers.rows[0].count,
      totalWalletFloatPaise: Number(customers.rows[0].float_paise),
      totalCompanies: companies.rows[0].count,
      pendingCompanies: companies.rows[0].pending,
      totalDistributors: distributors.rows[0].count,
      totalRetailers: retailers.rows[0].count,
      totalTransactions: txns.rows[0].count,
      successfulVolumePaise: Number(txns.rows[0].success_volume_paise),
      pendingRefunds: pendingRefunds.rows[0].count,
      pendingSettlements: pendingSettlements.rows[0].count,
      apiCalls24h: apiLogs.rows[0].count
    }
  });
});

router.get('/customers', async (_req, res) => {
  const rows = await pool.query(
    `SELECT id, full_name, mobile, email, role, kyc_status, preferred_language, wallet_balance_paise, is_active, last_login_at, created_at
     FROM customers ORDER BY created_at DESC LIMIT 100`
  );
  res.json({ customers: rows.rows });
});

router.patch('/customers/:id', async (req, res) => {
  const { isActive, kycStatus, role } = req.body || {};
  const upd = await pool.query(
    `UPDATE customers
     SET is_active = COALESCE($1, is_active),
         kyc_status = COALESCE($2, kyc_status),
         role = COALESCE($3, role),
         updated_at = NOW()
     WHERE id = $4 RETURNING id, full_name, role, kyc_status, is_active`,
    [isActive, kycStatus, role, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Customer not found' });
  await writeAudit(req.user, 'admin_update_customer', 'customer', req.params.id, req, upd.rows[0]);
  res.json({ success: true, customer: upd.rows[0] });
});

router.get('/companies', async (_req, res) => {
  const rows = await pool.query(
    `SELECT c.*, u.full_name AS owner_name, u.mobile AS owner_mobile, u.email AS owner_email
     FROM companies c JOIN customers u ON u.id = c.owner_user_id ORDER BY c.created_at DESC`
  );
  res.json({ companies: rows.rows });
});

router.patch('/companies/:id', async (req, res) => {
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

router.get('/api-clients', async (_req, res) => {
  const rows = await pool.query(
    `SELECT ac.id, ac.client_name, ac.client_id, ac.ip_whitelist, ac.permissions, ac.rate_limit_per_min,
            ac.sandbox_enabled, ac.live_enabled, ac.pricing_plan, ac.status, c.company_name
     FROM api_clients ac JOIN companies c ON c.id = ac.company_id ORDER BY ac.created_at DESC`
  );
  res.json({ apiClients: rows.rows });
});

router.patch('/api-clients/:id', async (req, res) => {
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
     WHERE id = $7 RETURNING *`,
    [status, liveEnabled, sandboxEnabled, rateLimitPerMin, pricingPlan, permissions ? JSON.stringify(permissions) : null, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'API client not found' });
  await writeAudit(req.user, 'admin_update_api_client', 'api_client', req.params.id, req, upd.rows[0]);
  res.json({ success: true, apiClient: upd.rows[0] });
});

router.get('/commissions', async (_req, res) => {
  const rows = await pool.query('SELECT * FROM commissions ORDER BY created_at DESC');
  res.json({ commissions: rows.rows });
});

router.post('/commissions', async (req, res) => {
  const { ruleName, targetRole, serviceType, operatorCode = 'ALL', commissionMode = 'percent', rateValue, surchargeValue = 0 } = req.body || {};
  const ins = await pool.query(
    `INSERT INTO commissions (rule_name, target_role, service_type, operator_code, commission_mode, rate_value, surcharge_value, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [ruleName, targetRole, serviceType, operatorCode, commissionMode, rateValue, surchargeValue, req.user.id]
  );
  await writeAudit(req.user, 'admin_create_commission', 'commission', ins.rows[0].id, req, ins.rows[0]);
  res.status(201).json({ success: true, commission: ins.rows[0] });
});

router.get('/providers', async (_req, res) => {
  const rows = await pool.query('SELECT * FROM provider_settings ORDER BY category, priority');
  res.json({ providers: rows.rows });
});

router.put('/providers/:providerCode', async (req, res) => {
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

router.get('/settings', async (_req, res) => {
  const rows = await pool.query('SELECT * FROM system_settings ORDER BY category, setting_key');
  res.json({ settings: rows.rows });
});

router.put('/settings/:key', async (req, res) => {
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

router.get('/transactions', async (_req, res) => {
  const rows = await pool.query(
    `SELECT t.*, c.full_name, c.mobile FROM transactions t
     JOIN customers c ON c.id = t.user_id ORDER BY t.created_at DESC LIMIT 100`
  );
  res.json({ transactions: rows.rows });
});

router.post('/refunds/:txnId/process', async (req, res) => {
  try {
    const { reason = 'Admin manual refund' } = req.body || {};
    const result = await withTransaction(async (client) => {
      const txnRes = await client.query('SELECT * FROM transactions WHERE id = $1 FOR UPDATE', [req.params.txnId]);
      if (txnRes.rows.length === 0) throw Object.assign(new Error('Transaction not found'), { statusCode: 404 });
      const txn = txnRes.rows[0];
      if (txn.status === 'refunded') throw Object.assign(new Error('Already refunded'), { statusCode: 409 });

      await creditWalletAtomic(client, {
        userId: txn.user_id,
        transactionId: txn.id,
        amountPaise: Number(txn.net_amount_paise),
        narration: `Admin Refund: ${reason} (${txn.reference_id})`
      });
      await client.query(`UPDATE transactions SET status = 'refunded', updated_at = NOW() WHERE id = $1`, [txn.id]);
      const refIns = await client.query(
        `INSERT INTO refunds (original_transaction_id, user_id, amount_paise, reason, status, initiated_by, approved_by, processed_at)
         VALUES ($1, $2, $3, $4, 'processed', $5, $5, NOW()) RETURNING *`,
        [txn.id, txn.user_id, txn.net_amount_paise, reason, req.user.id]
      );
      return { refund: refIns.rows[0], userId: txn.user_id, referenceId: txn.reference_id, amountPaise: Number(txn.net_amount_paise) };
    });

    sendNotification({
      userId: result.userId,
      eventType: 'refund_confirmation',
      title: 'Refund Processed',
      body: `₹${(result.amountPaise / 100).toFixed(2)} refunded for Ref ${result.referenceId}.`
    }).catch(() => {});

    await writeAudit(req.user, 'admin_process_refund', 'transaction', req.params.txnId, req, result.refund);
    res.json({ success: true, refund: result.refund });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/settlements/:id/process', async (req, res) => {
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
          narration: `Settlement ${s.settlement_mode} UTR ${utrNumber || 'MANUAL'}`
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

router.post('/notifications/broadcast', async (req, res) => {
  const { title, body } = req.body || {};
  if (!title || !body) return res.status(400).json({ error: 'title and body are required.' });
  const results = await broadcastAnnouncement({ title, body });
  await writeAudit(req.user, 'admin_fcm_broadcast', 'notification', 'all', req, { count: results.length });
  res.json({ success: true, dispatchedCount: results.length });
});

router.get('/audit-logs', async (_req, res) => {
  const rows = await pool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100');
  res.json({ auditLogs: rows.rows });
});

router.get('/api-logs', async (_req, res) => {
  const rows = await pool.query(
    `SELECT l.*, ac.client_name, ac.client_id FROM api_logs l
     LEFT JOIN api_clients ac ON ac.id = l.api_client_id
     ORDER BY l.created_at DESC LIMIT 100`
  );
  res.json({ apiLogs: rows.rows });
});

router.get('/distributors', async (_req, res) => {
  const rows = await pool.query(
    `SELECT d.*, u.full_name, u.mobile, u.email, u.wallet_balance_paise
     FROM distributors d JOIN customers u ON u.id = d.user_id ORDER BY d.created_at DESC`
  );
  res.json({ distributors: rows.rows });
});

router.patch('/distributors/:id', async (req, res) => {
  const { status, commissionTier, maxRetailers } = req.body || {};
  const upd = await pool.query(
    `UPDATE distributors
     SET status = COALESCE($1, status),
         commission_tier = COALESCE($2, commission_tier),
         max_retailers = COALESCE($3, max_retailers),
         updated_at = NOW()
     WHERE id = $4 RETURNING *`,
    [status, commissionTier, maxRetailers, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Distributor not found' });
  await writeAudit(req.user, 'admin_update_distributor', 'distributor', req.params.id, req, upd.rows[0]);
  res.json({ success: true, distributor: upd.rows[0] });
});

router.get('/retailers', async (_req, res) => {
  const rows = await pool.query(
    `SELECT r.*, u.full_name, u.mobile, u.email, u.wallet_balance_paise
     FROM retailers r JOIN customers u ON u.id = r.user_id ORDER BY r.created_at DESC`
  );
  res.json({ retailers: rows.rows });
});

router.patch('/retailers/:id', async (req, res) => {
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

router.get('/refunds', async (_req, res) => {
  const rows = await pool.query(
    `SELECT r.*, t.reference_id, c.full_name, c.mobile
     FROM refunds r
     JOIN transactions t ON t.id = r.original_transaction_id
     JOIN customers c ON c.id = r.user_id
     ORDER BY r.created_at DESC LIMIT 100`
  );
  res.json({ refunds: rows.rows });
});

router.get('/settlements', async (_req, res) => {
  const rows = await pool.query(
    `SELECT s.*, c.full_name, c.mobile, co.company_name
     FROM settlements s
     JOIN customers c ON c.id = s.user_id
     LEFT JOIN companies co ON co.id = s.company_id
     ORDER BY s.created_at DESC LIMIT 100`
  );
  res.json({ settlements: rows.rows });
});

router.get('/offers', async (_req, res) => {
  const rows = await pool.query('SELECT * FROM offers ORDER BY created_at DESC');
  res.json({ offers: rows.rows });
});

router.post('/offers', async (req, res) => {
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

router.patch('/offers/:id', async (req, res) => {
  const { isActive } = req.body || {};
  const upd = await pool.query(
    `UPDATE offers SET is_active = COALESCE($1, is_active) WHERE id = $2 RETURNING *`,
    [isActive, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Offer not found' });
  res.json({ success: true, offer: upd.rows[0] });
});

router.get('/tickets', async (_req, res) => {
  const rows = await pool.query(
    `SELECT st.*, c.full_name, c.mobile, c.email
     FROM support_tickets st JOIN customers c ON c.id = st.user_id
     ORDER BY st.created_at DESC LIMIT 100`
  );
  res.json({ tickets: rows.rows });
});

router.patch('/tickets/:id', async (req, res) => {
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
