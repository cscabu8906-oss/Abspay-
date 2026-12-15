const crypto = require('crypto');
const express = require('express');
const argon2 = require('argon2');
const { pool } = require('../db/pool');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);
router.use(requireRole('company_admin', 'distributor', 'retailer', 'super_admin'));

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
       FROM commissions WHERE target_role = 'retailer' AND is_active = TRUE
       ORDER BY service_type, operator_code`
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

router.post('/api-clients', async (req, res) => {
  try {
    const { companyId, clientName, ipWhitelist = [], webhookUrl = '' } = req.body || {};
    if (!companyId || !clientName) {
      return res.status(400).json({ error: 'companyId and clientName are required.' });
    }
    const comp = await pool.query('SELECT * FROM companies WHERE id = $1 AND owner_user_id = $2', [companyId, req.user.id]);
    if (comp.rows.length === 0) {
      return res.status(404).json({ error: 'Company not found for your account.' });
    }

    const clientId = `abs_live_${crypto.randomBytes(10).toString('hex')}`;
    const rawSecret = `abs_sec_${crypto.randomBytes(24).toString('hex')}`;
    const hmacSecret = crypto.randomBytes(32).toString('hex');
    const secretHash = await argon2.hash(rawSecret, { type: argon2.argon2id });

    const inserted = await pool.query(
      `INSERT INTO api_clients (company_id, client_name, client_id, api_secret_hash, hmac_secret_encrypted, ip_whitelist, webhook_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
       RETURNING id, client_name, client_id, ip_whitelist, webhook_url, sandbox_enabled, live_enabled, status, created_at`,
      [companyId, clientName, clientId, secretHash, hmacSecret, ipWhitelist, webhookUrl || null]
    );

    res.status(201).json({
      success: true,
      apiClient: inserted.rows[0],
      // Shown ONCE at creation time
      credentials: {
        clientId,
        apiSecret: rawSecret,
        hmacSigningSecret: hmacSecret
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/api-clients/:id', async (req, res) => {
  const { ipWhitelist, webhookUrl } = req.body || {};
  const updated = await pool.query(
    `UPDATE api_clients ac
     SET ip_whitelist = COALESCE($1, ac.ip_whitelist),
         webhook_url = COALESCE($2, ac.webhook_url),
         updated_at = NOW()
     FROM companies c
     WHERE ac.id = $3 AND ac.company_id = c.id AND c.owner_user_id = $4
     RETURNING ac.id, ac.client_id, ac.ip_whitelist, ac.webhook_url, ac.status`,
    [ipWhitelist || null, webhookUrl || null, req.params.id, req.user.id]
  );
  if (updated.rows.length === 0) {
    return res.status(404).json({ error: 'API client not found' });
  }
  res.json({ success: true, apiClient: updated.rows[0] });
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
    [req.user.id, bankAccountMasked, ifscCode.toUpperCase(), settlementMode, amountPaise, tdsPaise, netSettledPaise]
  );
  res.status(201).json({ success: true, settlement: ins.rows[0] });
});

module.exports = router;
