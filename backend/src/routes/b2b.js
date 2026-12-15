const crypto = require('crypto');
const express = require('express');
const argon2 = require('argon2');
const { pool } = require('../db/pool');
const { requireAuth, requireRole } = require('../middleware/auth');
const { encryptSecret, validateSafeWebhookUrl, normalizeAndValidateIpList } = require('../services/security');

const router = express.Router();

router.use(requireAuth);
router.use(requireRole('company', 'company_admin', 'distributor', 'retailer', 'super_admin'));

router.get('/overview', async (req, res) => {
  const [companies, clients, settlements, txns, retailers, retailerProfile, commissionRates] = await Promise.all([
    pool.query('SELECT * FROM companies WHERE owner_user_id = $1', [req.user.id]),
    pool.query(
      `SELECT ac.id, ac.client_name, ac.client_id, ac.ip_whitelist, ac.permissions, ac.rate_limit_per_min, ac.sandbox_enabled, ac.live_enabled, ac.webhook_url, ac.pricing_plan, ac.status, ac.created_at
       FROM api_clients ac
       JOIN companies c ON c.id = ac.company_id
       WHERE c.owner_user_id = $1`,
      [req.user.id]
    ),
    pool.query('SELECT * FROM settlements WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [req.user.id]),
    pool.query(
      `SELECT COUNT(*)::int AS total_count, COALESCE(SUM(amount_paise), 0)::bigint AS total_volume_paise,
              COALESCE(SUM(commission_paise), 0)::bigint AS total_commission_paise
       FROM transactions WHERE user_id = $1`,
      [req.user.id]
    ),
    req.user.role === 'distributor'
      ? pool.query(
          `SELECT r.*, c.full_name, c.mobile FROM retailers r
           JOIN distributors d ON d.id = r.distributor_id
           JOIN customers c ON c.id = r.user_id
           WHERE d.user_id = $1`,
          [req.user.id]
        )
      : Promise.resolve({ rows: [] }),
    pool.query(
      `SELECT id, shop_name, city, state, pincode, commission_tier, status
       FROM retailers WHERE user_id = $1 LIMIT 1`,
      [req.user.id]
    ),
    pool.query(
      `SELECT id, rule_name, service_type, operator_code, commission_mode, rate_value, surcharge_value
       FROM commissions WHERE target_role = $1 AND is_active = TRUE
       ORDER BY service_type, operator_code`,
      [req.user.role === 'company_admin' ? 'company' : req.user.role]
    )
  ]);

  res.json({
    role: req.user.role,
    walletBalancePaise: Number(req.user.wallet_balance_paise),
    companies: companies.rows,
    apiClients: clients.rows,
    settlements: settlements.rows,
    stats: txns.rows[0],
    downlineRetailers: retailers.rows,
    retailerProfile: retailerProfile.rows[0] || null,
    commissionRates: commissionRates.rows
  });
});

// Dedicated User API Dashboard (B2B Companies & Super Admin)
router.get('/api-dashboard', requireRole('company', 'company_admin', 'super_admin'), async (req, res) => {
  try {
    const uid = req.user.id;
    const [companiesRes, clientsRes, usageRes, apiTxnsRes] = await Promise.all([
      pool.query(`SELECT id, company_name, gstin, approval_status, created_at FROM companies WHERE owner_user_id = $1`, [uid]),
      pool.query(
        `SELECT ac.id, ac.company_id, ac.client_name, ac.client_id, ac.ip_whitelist, ac.permissions, ac.rate_limit_per_min,
                ac.sandbox_enabled, ac.live_enabled, ac.webhook_url, ac.pricing_plan, ac.status, ac.created_at, ac.updated_at,
                c.company_name, c.approval_status AS company_approval_status
         FROM api_clients ac
         JOIN companies c ON c.id = ac.company_id
         WHERE c.owner_user_id = $1
         ORDER BY ac.created_at DESC`,
        [uid]
      ),
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE al.created_at >= CURRENT_DATE)::int AS daily_requests,
           COUNT(*) FILTER (WHERE al.created_at >= CURRENT_DATE AND al.status_code BETWEEN 200 AND 299)::int AS daily_success,
           COUNT(*) FILTER (WHERE al.created_at >= CURRENT_DATE AND al.status_code >= 400)::int AS daily_failed,
           COUNT(*)::int AS total_requests,
           COALESCE(AVG(al.latency_ms), 0)::int AS avg_latency_ms
         FROM api_logs al
         JOIN api_clients ac ON ac.id = al.api_client_id
         JOIN companies c ON c.id = ac.company_id
         WHERE c.owner_user_id = $1`,
        [uid]
      ),
      pool.query(
        `SELECT t.id, t.reference_id, t.txn_type, t.service_code, t.amount_paise, t.commission_paise, t.status, t.operator_ref, t.created_at,
                ac.client_name, ac.client_id
         FROM transactions t
         JOIN api_clients ac ON ac.id = t.api_client_id
         JOIN companies c ON c.id = ac.company_id
         WHERE c.owner_user_id = $1
         ORDER BY t.created_at DESC LIMIT 50`,
        [uid]
      )
    ]);

    res.json({
      companies: companiesRes.rows,
      apiClients: clientsRes.rows,
      usage: usageRes.rows[0],
      apiTransactions: apiTxnsRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/api-clients', requireRole('company', 'company_admin', 'super_admin'), async (req, res) => {
  try {
    const { companyId, clientName, ipWhitelist = [], webhookUrl = '' } = req.body || {};
    if (!companyId || !clientName) {
      return res.status(400).json({ error: 'companyId and clientName are required.' });
    }
    const comp = await pool.query('SELECT * FROM companies WHERE id = $1 AND owner_user_id = $2', [companyId, req.user.id]);
    if (comp.rows.length === 0) {
      return res.status(404).json({ error: 'Company not found for your account.' });
    }
    if (comp.rows[0].approval_status !== 'approved') {
      return res.status(403).json({ error: 'Your Company profile must be approved by Master Admin before creating API credentials.' });
    }

    const safeIps = normalizeAndValidateIpList(ipWhitelist);
    const safeWebhook = validateSafeWebhookUrl(webhookUrl);

    const clientId = `abs_live_${crypto.randomBytes(10).toString('hex')}`;
    const rawSecret = `abs_sec_${crypto.randomBytes(24).toString('hex')}`;
    const hmacSecret = crypto.randomBytes(32).toString('hex');
    const secretHash = await argon2.hash(rawSecret, { type: argon2.argon2id });
    const storedHmac = encryptSecret(hmacSecret);

    const inserted = await pool.query(
      `INSERT INTO api_clients (company_id, client_name, client_id, api_secret_hash, hmac_secret_encrypted, ip_whitelist, webhook_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
       RETURNING id, client_name, client_id, ip_whitelist, webhook_url, sandbox_enabled, live_enabled, status, created_at`,
      [companyId, String(clientName).trim(), clientId, secretHash, storedHmac, safeIps, safeWebhook || null]
    );

    res.status(201).json({
      success: true,
      apiClient: inserted.rows[0],
      // Shown ONCE at creation time; never retrievable again
      credentials: {
        clientId,
        apiSecret: rawSecret,
        hmacSigningSecret: hmacSecret
      }
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/api-clients/:id/rotate-secret', requireRole('company', 'company_admin', 'super_admin'), async (req, res) => {
  try {
    const rawSecret = `abs_sec_${crypto.randomBytes(24).toString('hex')}`;
    const hmacSecret = crypto.randomBytes(32).toString('hex');
    const secretHash = await argon2.hash(rawSecret, { type: argon2.argon2id });
    const storedHmac = encryptSecret(hmacSecret);

    const upd = await pool.query(
      `UPDATE api_clients ac
       SET api_secret_hash = $1, hmac_secret_encrypted = $2, updated_at = NOW()
       FROM companies c
       WHERE ac.id = $3 AND ac.company_id = c.id AND c.owner_user_id = $4
       RETURNING ac.id, ac.client_id`,
      [secretHash, storedHmac, req.params.id, req.user.id]
    );
    if (upd.rows.length === 0) {
      return res.status(404).json({ error: 'API client not found for your account.' });
    }
    res.json({
      success: true,
      credentials: {
        clientId: upd.rows[0].client_id,
        apiSecret: rawSecret,
        hmacSigningSecret: hmacSecret
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/api-clients/:id', requireRole('company', 'company_admin', 'super_admin'), async (req, res) => {
  try {
    const { ipWhitelist, webhookUrl } = req.body || {};
    const safeIps = ipWhitelist !== undefined ? normalizeAndValidateIpList(ipWhitelist) : null;
    const safeWebhook = webhookUrl !== undefined ? validateSafeWebhookUrl(webhookUrl) : null;

    const updated = await pool.query(
      `UPDATE api_clients ac
       SET ip_whitelist = COALESCE($1, ac.ip_whitelist),
           webhook_url = CASE WHEN $2::text IS NOT NULL THEN NULLIF($2, '') ELSE ac.webhook_url END,
           updated_at = NOW()
       FROM companies c
       WHERE ac.id = $3 AND ac.company_id = c.id AND c.owner_user_id = $4
       RETURNING ac.id, ac.client_id, ac.ip_whitelist, ac.webhook_url, ac.status`,
      [safeIps, safeWebhook, req.params.id, req.user.id]
    );
    if (updated.rows.length === 0) {
      return res.status(404).json({ error: 'API client not found' });
    }
    res.json({ success: true, apiClient: updated.rows[0] });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/settlements', async (req, res) => {
  const { amountRupees, bankAccountMasked, ifscCode, settlementMode = 'IMPS' } = req.body || {};
  const amountPaise = Math.round(Number(amountRupees) * 100);
  if (!amountPaise || amountPaise < 50000 || !bankAccountMasked || !ifscCode) {
    return res.status(400).json({ error: 'Minimum settlement is ₹500 with valid bank account and IFSC.' });
  }
  if (Number(req.user.wallet_balance_paise) < amountPaise) {
    return res.status(402).json({ error: 'Insufficient wallet balance for settlement.' });
  }
  const tdsPaise = Math.round(amountPaise * 0.01);
  const netSettledPaise = amountPaise - tdsPaise;
  const ins = await pool.query(
    `INSERT INTO settlements (user_id, bank_account_masked, ifsc_code, settlement_mode, amount_paise, tds_paise, net_settled_paise, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'requested') RETURNING *`,
    [req.user.id, bankAccountMasked, String(ifscCode).toUpperCase(), settlementMode, amountPaise, tdsPaise, netSettledPaise]
  );
  res.status(201).json({ success: true, settlement: ins.rows[0] });
});

module.exports = router;
