const crypto = require('crypto');
const express = require('express');
const argon2 = require('argon2');
const { pool, withTransaction } = require('../db/pool');
const { requirePermission, getClientIp } = require('../middleware/auth');
const {
  encryptSecret,
  decryptSecret,
  maskSecretValue,
  generateBackupCodes,
  validateSafeWebhookUrl,
  normalizeAndValidateIpList
} = require('../services/security');
const { previewCommissionCalculation } = require('../services/ledger');
const { pingProviderHealth } = require('../services/providers');
const { sendTestEmailOtp, sendTestSmsOtp } = require('../services/otp');

const router = express.Router();

async function writeEcoAudit(actor, action, resourceType, resourceId, req, afterState = null, beforeState = null, severity = 'info') {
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

function safeParseEncryptedJson(raw) {
  if (!raw) return {};
  try {
    return JSON.parse(decryptSecret(raw));
  } catch {
    return {};
  }
}

function summarizeProviderRow(row) {
  const creds = safeParseEncryptedJson(row.credentials_encrypted);
  const rawKey = creds.apiKey || creds.keyId || '';
  const rawSecret = creds.apiSecret || creds.keySecret || '';
  return {
    id: row.id,
    provider_code: row.provider_code,
    provider_name: row.provider_name,
    category: row.category,
    base_url: row.base_url,
    is_sandbox: row.is_sandbox,
    is_active: row.is_active,
    priority: row.priority,
    routing_weight: row.routing_weight || 100,
    timeout_ms: row.timeout_ms || 15000,
    retry_count: row.retry_count ?? 1,
    supported_methods: row.supported_methods || ['upi', 'wallet', 'card', 'netbanking'],
    last_health_check_at: row.last_health_check_at,
    last_health_status: row.last_health_status || 'unknown',
    last_latency_ms: row.last_latency_ms,
    last_balance_paise: row.last_balance_paise,
    hasApiKey: Boolean(rawKey),
    hasApiSecret: Boolean(rawSecret),
    hasWebhookSecret: Boolean(row.webhook_secret_encrypted),
    maskedApiKey: maskSecretValue(rawKey, 4),
    updated_at: row.updated_at
  };
}

// =========================================================================
// 1. SUPER DISTRIBUTORS
// =========================================================================
router.get('/super-distributors', requirePermission('admin.super_distributors.manage', 'admin.users.view'), async (_req, res) => {
  try {
    const rows = await pool.query(
      `SELECT sd.*, u.full_name, u.mobile, u.email, u.wallet_balance_paise, u.is_active, u.kyc_status,
              (SELECT COUNT(*)::int FROM distributors d WHERE d.super_distributor_id = sd.id) AS distributor_count,
              (SELECT COALESCE(SUM(t.amount_paise), 0)::bigint FROM transactions t
               WHERE t.user_id = sd.user_id AND t.status = 'success') AS own_volume_paise
       FROM super_distributors sd
       JOIN customers u ON u.id = sd.user_id
       ORDER BY sd.created_at DESC`
    );
    res.json({ superDistributors: rows.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/super-distributors', requirePermission('admin.super_distributors.manage', 'admin.users.manage'), async (req, res) => {
  try {
    const {
      userId,
      fullName,
      email,
      mobile,
      password,
      businessName,
      region = 'ALL',
      commissionTier = 'super_gold',
      commissionSharePercent = 0.5,
      maxDistributors = 100,
      kycNotes = ''
    } = req.body || {};

    if (!businessName) {
      return res.status(400).json({ error: 'businessName is required.' });
    }

    const result = await withTransaction(async (client) => {
      let targetUserId = userId;
      if (!targetUserId) {
        if (!fullName || !email || !password || String(password).length < 8) {
          throw Object.assign(new Error('fullName, email, and password (min 8 chars) are required to create a Super Distributor.'), { statusCode: 400 });
        }
        const hash = await argon2.hash(String(password), { type: argon2.argon2id });
        const cleanEmail = String(email).trim().toLowerCase();
        const cleanMobile = mobile ? String(mobile).replace(/\D/g, '').slice(-10) : null;
        const uIns = await client.query(
          `INSERT INTO customers (full_name, mobile, email, password_hash, role, kyc_status, is_active)
           VALUES ($1, $2, $3, $4, 'super_distributor', 'verified', TRUE)
           RETURNING id`,
          [String(fullName).trim(), cleanMobile, cleanEmail, hash]
        );
        targetUserId = uIns.rows[0].id;
      } else {
        await client.query(`UPDATE customers SET role = 'super_distributor', updated_at = NOW() WHERE id = $1`, [targetUserId]);
      }

      const sdIns = await client.query(
        `INSERT INTO super_distributors (user_id, business_name, region, commission_tier, commission_share_percent, max_distributors, kyc_notes, status, approved_by, approved_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           business_name = EXCLUDED.business_name,
           region = EXCLUDED.region,
           commission_tier = EXCLUDED.commission_tier,
           commission_share_percent = EXCLUDED.commission_share_percent,
           max_distributors = EXCLUDED.max_distributors,
           kyc_notes = EXCLUDED.kyc_notes,
           status = 'active',
           updated_at = NOW()
         RETURNING *`,
        [targetUserId, String(businessName).trim(), String(region), String(commissionTier), Number(commissionSharePercent), Number(maxDistributors), String(kycNotes || ''), req.user.id]
      );
      return sdIns.rows[0];
    });

    await writeEcoAudit(req.user, 'admin_create_super_distributor', 'super_distributor', result.id, req, result);
    res.status(201).json({ success: true, superDistributor: result });
  } catch (err) {
    res.status(err.code === '23505' ? 409 : (err.statusCode || 500)).json({ error: err.code === '23505' ? 'Email or mobile already registered.' : err.message });
  }
});

router.patch('/super-distributors/:id', requirePermission('admin.super_distributors.manage', 'admin.users.manage'), async (req, res) => {
  try {
    const { status, commissionTier, commissionSharePercent, maxDistributors, region, kycNotes, reason } = req.body || {};
    if (status === 'suspended' && (!reason || String(reason).trim().length < 3)) {
      return res.status(400).json({ error: 'Suspension reason is required.' });
    }
    const upd = await pool.query(
      `UPDATE super_distributors
       SET status = COALESCE($1, status),
           commission_tier = COALESCE($2, commission_tier),
           commission_share_percent = COALESCE($3, commission_share_percent),
           max_distributors = COALESCE($4, max_distributors),
           region = COALESCE($5, region),
           kyc_notes = COALESCE($6, kyc_notes),
           updated_at = NOW()
       WHERE id = $7 RETURNING *`,
      [status, commissionTier, commissionSharePercent !== undefined ? Number(commissionSharePercent) : null, maxDistributors, region, kycNotes, req.params.id]
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'Super Distributor not found' });
    const row = upd.rows[0];
    if (status === 'suspended' || status === 'active') {
      await pool.query(
        `UPDATE customers SET is_active = $1, suspension_reason = $2, updated_at = NOW() WHERE id = $3`,
        [status === 'active', status === 'suspended' ? String(reason || '').trim() : null, row.user_id]
      );
      if (status === 'suspended') {
        await pool.query(`UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'super_distributor_suspended' WHERE user_id = $1 AND revoked_at IS NULL`, [row.user_id]);
      }
    }
    await writeEcoAudit(req.user, 'admin_update_super_distributor', 'super_distributor', req.params.id, req, { ...row, reason });
    res.json({ success: true, superDistributor: row });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/super-distributors/:id/hierarchy', requirePermission('admin.super_distributors.manage', 'admin.users.view'), async (req, res) => {
  try {
    const sdRes = await pool.query(
      `SELECT sd.*, u.full_name, u.mobile, u.email, u.wallet_balance_paise
       FROM super_distributors sd JOIN customers u ON u.id = sd.user_id WHERE sd.id = $1`,
      [req.params.id]
    );
    if (sdRes.rows.length === 0) return res.status(404).json({ error: 'Super Distributor not found' });
    const sd = sdRes.rows[0];

    const [distributorsRes, summaryRes, settlementsRes] = await Promise.all([
      pool.query(
        `SELECT d.*, u.full_name, u.mobile, u.email, u.wallet_balance_paise,
                (SELECT COUNT(*)::int FROM retailers r WHERE r.distributor_id = d.id) AS retailer_count
         FROM distributors d JOIN customers u ON u.id = d.user_id
         WHERE d.super_distributor_id = $1 ORDER BY d.created_at DESC`,
        [sd.id]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total_txns,
                COALESCE(SUM(t.amount_paise) FILTER (WHERE t.status = 'success'), 0)::bigint AS volume_paise,
                COALESCE(SUM(t.commission_paise) FILTER (WHERE t.status = 'success'), 0)::bigint AS commission_paise
         FROM transactions t
         WHERE t.user_id = $1 OR t.user_id IN (
           SELECT d.user_id FROM distributors d WHERE d.super_distributor_id = $2
           UNION
           SELECT r.user_id FROM retailers r JOIN distributors d2 ON d2.id = r.distributor_id WHERE d2.super_distributor_id = $2
         )`,
        [sd.user_id, sd.id]
      ),
      pool.query(`SELECT * FROM settlements WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`, [sd.user_id])
    ]);

    res.json({
      superDistributor: sd,
      distributors: distributorsRes.rows,
      businessSummary: summaryRes.rows[0],
      settlements: settlementsRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// 2. DISTRIBUTORS (CREATE, ASSIGN SUPER DISTRIBUTOR, REPORT)
// =========================================================================
router.post('/distributors', requirePermission('admin.distributors.manage', 'admin.users.manage'), async (req, res) => {
  try {
    const {
      userId,
      fullName,
      email,
      mobile,
      password,
      businessName,
      territory = 'IN',
      superDistributorId = null,
      commissionTier = 'gold',
      commissionSharePercent = 0.25,
      maxRetailers = 50,
      kycNotes = ''
    } = req.body || {};

    if (!businessName) return res.status(400).json({ error: 'businessName is required.' });

    const created = await withTransaction(async (client) => {
      let targetUserId = userId;
      if (!targetUserId) {
        if (!fullName || !email || !password || String(password).length < 8) {
          throw Object.assign(new Error('fullName, email, and password (min 8 chars) are required.'), { statusCode: 400 });
        }
        const hash = await argon2.hash(String(password), { type: argon2.argon2id });
        const cleanEmail = String(email).trim().toLowerCase();
        const cleanMobile = mobile ? String(mobile).replace(/\D/g, '').slice(-10) : null;
        const uIns = await client.query(
          `INSERT INTO customers (full_name, mobile, email, password_hash, role, kyc_status, is_active)
           VALUES ($1, $2, $3, $4, 'distributor', 'verified', TRUE) RETURNING id`,
          [String(fullName).trim(), cleanMobile, cleanEmail, hash]
        );
        targetUserId = uIns.rows[0].id;
      } else {
        await client.query(`UPDATE customers SET role = 'distributor', updated_at = NOW() WHERE id = $1`, [targetUserId]);
      }

      const dIns = await client.query(
        `INSERT INTO distributors (user_id, business_name, territory, super_distributor_id, commission_tier, commission_share_percent, max_retailers, kyc_notes, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
         ON CONFLICT (user_id) DO UPDATE SET
           business_name = EXCLUDED.business_name,
           territory = EXCLUDED.territory,
           super_distributor_id = COALESCE(EXCLUDED.super_distributor_id, distributors.super_distributor_id),
           commission_tier = EXCLUDED.commission_tier,
           commission_share_percent = EXCLUDED.commission_share_percent,
           max_retailers = EXCLUDED.max_retailers,
           kyc_notes = EXCLUDED.kyc_notes,
           updated_at = NOW()
         RETURNING *`,
        [targetUserId, String(businessName).trim(), String(territory), superDistributorId || null, String(commissionTier), Number(commissionSharePercent), Number(maxRetailers), String(kycNotes || '')]
      );
      return dIns.rows[0];
    });

    await writeEcoAudit(req.user, 'admin_create_distributor', 'distributor', created.id, req, created);
    res.status(201).json({ success: true, distributor: created });
  } catch (err) {
    res.status(err.code === '23505' ? 409 : (err.statusCode || 500)).json({ error: err.code === '23505' ? 'Email or mobile already exists.' : err.message });
  }
});

router.get('/distributors/:id/report', requirePermission('admin.distributors.manage', 'admin.users.view'), async (req, res) => {
  try {
    const distRes = await pool.query(
      `SELECT d.*, u.full_name, u.mobile, u.email, u.wallet_balance_paise, sd.business_name AS super_distributor_name
       FROM distributors d
       JOIN customers u ON u.id = d.user_id
       LEFT JOIN super_distributors sd ON sd.id = d.super_distributor_id
       WHERE d.id = $1`,
      [req.params.id]
    );
    if (distRes.rows.length === 0) return res.status(404).json({ error: 'Distributor not found' });
    const dist = distRes.rows[0];

    const [retailers, txns, ledger] = await Promise.all([
      pool.query(
        `SELECT r.*, u.full_name, u.mobile, u.wallet_balance_paise
         FROM retailers r JOIN customers u ON u.id = r.user_id WHERE r.distributor_id = $1 ORDER BY r.created_at DESC`,
        [dist.id]
      ),
      pool.query(
        `SELECT t.reference_id, t.txn_type, t.service_code, t.amount_paise, t.commission_paise, t.status, t.created_at
         FROM transactions t WHERE t.user_id = $1 ORDER BY t.created_at DESC LIMIT 50`,
        [dist.user_id]
      ),
      pool.query(
        `SELECT * FROM wallet_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [dist.user_id]
      )
    ]);

    res.json({ distributor: dist, retailers: retailers.rows, transactions: txns.rows, ledger: ledger.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// 3. SUB API PARTNERS & API CLIENTS (ONE-TIME KEY + HMAC + WEBHOOK LOGS)
// =========================================================================
router.get('/sub-api-partners', requirePermission('admin.partners.manage', 'admin.api.manage'), async (_req, res) => {
  try {
    const [partnersRes, logsRes] = await Promise.all([
      pool.query(
        `SELECT p.*, u.full_name, u.email, u.mobile, u.wallet_balance_paise, u.is_active,
                ac.id AS api_client_id, ac.client_id, ac.api_key_preview, ac.ip_whitelist, ac.rate_limit_per_min,
                ac.sandbox_enabled, ac.live_enabled, ac.pricing_plan, ac.allowed_services, ac.status AS client_status,
                co.company_name, co.webhook_url,
                (SELECT COUNT(*)::int FROM transactions t WHERE t.api_client_id = ac.id) AS total_api_txns,
                (SELECT COALESCE(SUM(t.amount_paise) FILTER (WHERE t.status = 'success'), 0)::bigint FROM transactions t WHERE t.api_client_id = ac.id) AS api_volume_paise
         FROM sub_api_partners p
         JOIN customers u ON u.id = p.user_id
         LEFT JOIN companies co ON co.id = p.company_id
         LEFT JOIN api_clients ac ON ac.sub_api_partner_id = p.id OR ac.company_id = co.id
         ORDER BY p.created_at DESC`
      ),
      pool.query(
        `SELECT wl.*, ac.client_name, ac.client_id
         FROM webhook_delivery_logs wl
         LEFT JOIN api_clients ac ON ac.id = wl.api_client_id
         ORDER BY wl.created_at DESC LIMIT 60`
      )
    ]);
    res.json({ partners: partnersRes.rows, webhookLogs: logsRes.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sub-api-partners', requirePermission('admin.partners.manage', 'admin.api.manage'), async (req, res) => {
  try {
    const {
      fullName,
      email,
      mobile,
      password,
      partnerName,
      gstin = '',
      webhookUrl = '',
      ipWhitelist = [],
      rateLimitPerMin = 60,
      pricingPlan = 'standard',
      allowedServices = ['mobile_prepaid', 'mobile_postpaid', 'dth', 'electricity'],
      liveEnabled = false
    } = req.body || {};

    if (!fullName || !email || !password || String(password).length < 8 || !partnerName) {
      return res.status(400).json({ error: 'fullName, email, password (min 8 chars), and partnerName are required.' });
    }
    const cleanWebhook = validateSafeWebhookUrl(webhookUrl);
    const cleanIps = Array.isArray(ipWhitelist) ? normalizeAndValidateIpList(ipWhitelist) : [];

    const rawClientId = `abspay_${crypto.randomBytes(6).toString('hex')}`;
    const rawSecret = `sk_live_${crypto.randomBytes(24).toString('hex')}`;
    const rawHmac = `whsec_${crypto.randomBytes(24).toString('hex')}`;
    const secretHash = crypto.createHash('sha256').update(rawSecret).digest('hex');
    const preview = maskSecretValue(rawSecret, 4);

    const created = await withTransaction(async (client) => {
      const pwHash = await argon2.hash(String(password), { type: argon2.argon2id });
      const cleanEmail = String(email).trim().toLowerCase();
      const cleanMobile = mobile ? String(mobile).replace(/\D/g, '').slice(-10) : null;

      const uIns = await client.query(
        `INSERT INTO customers (full_name, mobile, email, password_hash, role, kyc_status, is_active)
         VALUES ($1, $2, $3, $4, 'sub_api_partner', 'verified', TRUE) RETURNING id`,
        [String(fullName).trim(), cleanMobile, cleanEmail, pwHash]
      );
      const userId = uIns.rows[0].id;

      const cIns = await client.query(
        `INSERT INTO companies (owner_user_id, company_name, gstin, webhook_url, approval_status, approved_by, approved_at)
         VALUES ($1, $2, $3, $4, 'approved', $5, NOW()) RETURNING id`,
        [userId, String(partnerName).trim(), String(gstin || ''), cleanWebhook || null, req.user.id]
      );
      const companyId = cIns.rows[0].id;

      const pIns = await client.query(
        `INSERT INTO sub_api_partners (user_id, company_id, partner_name, status, approved_by, approved_at)
         VALUES ($1, $2, $3, 'active', $4, NOW()) RETURNING *`,
        [userId, companyId, String(partnerName).trim(), req.user.id]
      );

      const acIns = await client.query(
        `INSERT INTO api_clients
          (company_id, sub_api_partner_id, client_name, client_id, api_secret_hash, api_key_preview, hmac_secret_encrypted,
           ip_whitelist, rate_limit_per_min, sandbox_enabled, live_enabled, pricing_plan, allowed_services, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, TRUE, $10, $11, $12::jsonb, 'active')
         RETURNING id, client_name, client_id, api_key_preview, ip_whitelist, rate_limit_per_min, sandbox_enabled, live_enabled, pricing_plan, allowed_services, status`,
        [
          companyId,
          pIns.rows[0].id,
          String(partnerName).trim(),
          rawClientId,
          secretHash,
          preview,
          encryptSecret(rawHmac),
          JSON.stringify(cleanIps),
          Number(rateLimitPerMin) || 60,
          Boolean(liveEnabled),
          String(pricingPlan),
          JSON.stringify(Array.isArray(allowedServices) ? allowedServices : [])
        ]
      );

      return { partner: pIns.rows[0], apiClient: acIns.rows[0] };
    });

    await writeEcoAudit(req.user, 'admin_create_sub_api_partner', 'sub_api_partner', created.partner.id, req, {
      partnerName,
      clientId: rawClientId,
      allowedServices
    });

    res.status(201).json({
      success: true,
      partner: created.partner,
      apiClient: created.apiClient,
      oneTimeCredentials: {
        clientId: rawClientId,
        apiSecret: rawSecret,
        hmacSigningSecret: rawHmac,
        note: 'Copy these secrets now. They cannot be viewed again.'
      }
    });
  } catch (err) {
    res.status(err.code === '23505' ? 409 : (err.statusCode || 500)).json({ error: err.code === '23505' ? 'Email or mobile already exists.' : err.message });
  }
});

router.patch('/sub-api-partners/:id', requirePermission('admin.partners.manage', 'admin.api.manage'), async (req, res) => {
  try {
    const { status, liveEnabled, sandboxEnabled, rateLimitPerMin, pricingPlan, allowedServices, ipWhitelist, webhookUrl } = req.body || {};
    const pRes = await pool.query(`SELECT * FROM sub_api_partners WHERE id = $1`, [req.params.id]);
    if (pRes.rows.length === 0) return res.status(404).json({ error: 'Sub API Partner not found' });
    const partner = pRes.rows[0];

    if (webhookUrl !== undefined && partner.company_id) {
      const cleanWebhook = validateSafeWebhookUrl(webhookUrl);
      await pool.query(`UPDATE companies SET webhook_url = $1, updated_at = NOW() WHERE id = $2`, [cleanWebhook || null, partner.company_id]);
    }
    if (status) {
      await pool.query(`UPDATE sub_api_partners SET status = $1, updated_at = NOW() WHERE id = $2`, [status, partner.id]);
    }
    const cleanIps = ipWhitelist !== undefined ? normalizeAndValidateIpList(ipWhitelist) : null;
    await pool.query(
      `UPDATE api_clients
       SET status = COALESCE($1, status),
           live_enabled = COALESCE($2, live_enabled),
           sandbox_enabled = COALESCE($3, sandbox_enabled),
           rate_limit_per_min = COALESCE($4, rate_limit_per_min),
           pricing_plan = COALESCE($5, pricing_plan),
           allowed_services = COALESCE($6::jsonb, allowed_services),
           ip_whitelist = COALESCE($7::jsonb, ip_whitelist),
           updated_at = NOW()
       WHERE sub_api_partner_id = $8 OR company_id = $9`,
      [
        status === 'suspended' ? 'suspended' : status === 'active' ? 'active' : null,
        liveEnabled,
        sandboxEnabled,
        rateLimitPerMin,
        pricingPlan,
        allowedServices ? JSON.stringify(allowedServices) : null,
        cleanIps ? JSON.stringify(cleanIps) : null,
        partner.id,
        partner.company_id
      ]
    );

    await writeEcoAudit(req.user, 'admin_update_sub_api_partner', 'sub_api_partner', partner.id, req, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/api-clients/:id/rotate-secret', requirePermission('admin.partners.manage', 'admin.api.manage'), async (req, res) => {
  try {
    const rawSecret = `sk_live_${crypto.randomBytes(24).toString('hex')}`;
    const rawHmac = `whsec_${crypto.randomBytes(24).toString('hex')}`;
    const secretHash = crypto.createHash('sha256').update(rawSecret).digest('hex');
    const preview = maskSecretValue(rawSecret, 4);

    const upd = await pool.query(
      `UPDATE api_clients
       SET api_secret_hash = $1, api_key_preview = $2, hmac_secret_encrypted = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING id, client_id, client_name, api_key_preview`,
      [secretHash, preview, encryptSecret(rawHmac), req.params.id]
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'API client not found' });

    await writeEcoAudit(req.user, 'admin_rotate_api_secret', 'api_client', req.params.id, req, { clientId: upd.rows[0].client_id }, null, 'warning');
    res.json({
      success: true,
      apiClient: upd.rows[0],
      oneTimeCredentials: {
        clientId: upd.rows[0].client_id,
        apiSecret: rawSecret,
        hmacSigningSecret: rawHmac,
        note: 'Store securely now. This secret will not be displayed again.'
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/api-clients/:id/revoke', requirePermission('admin.partners.manage', 'admin.api.manage'), async (req, res) => {
  const upd = await pool.query(
    `UPDATE api_clients SET status = 'revoked', live_enabled = FALSE, sandbox_enabled = FALSE, updated_at = NOW()
     WHERE id = $1 RETURNING id, client_id, status`,
    [req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'API client not found' });
  await writeEcoAudit(req.user, 'admin_revoke_api_client', 'api_client', req.params.id, req, upd.rows[0], null, 'warning');
  res.json({ success: true, apiClient: upd.rows[0] });
});

router.get('/webhook-logs', requirePermission('admin.partners.manage', 'admin.api.manage'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT wl.*, ac.client_name, ac.client_id
     FROM webhook_delivery_logs wl
     LEFT JOIN api_clients ac ON ac.id = wl.api_client_id
     ORDER BY wl.created_at DESC LIMIT 100`
  );
  res.json({ webhookLogs: rows.rows });
});

// =========================================================================
// 4. ALL SERVICE APIS & SERVICE ANALYTICS
// =========================================================================
router.get('/api-providers', requirePermission('admin.api.manage', 'admin.services.manage'), async (_req, res) => {
  const rows = await pool.query(`SELECT * FROM provider_settings ORDER BY category, priority, provider_name`);
  res.json({ providers: rows.rows.map(summarizeProviderRow) });
});

router.post('/api-providers', requirePermission('admin.api.manage'), async (req, res) => {
  try {
    const {
      providerCode,
      providerName,
      category = 'recharge',
      baseUrl = '',
      apiKey = '',
      apiSecret = '',
      webhookSecret = '',
      timeoutMs = 15000,
      retryCount = 1,
      routingWeight = 100,
      isSandbox = true,
      isActive = true
    } = req.body || {};

    if (!providerCode || !providerName) {
      return res.status(400).json({ error: 'providerCode and providerName are required.' });
    }
    const cleanCode = String(providerCode).trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const credsObj = {};
    if (apiKey) credsObj.apiKey = String(apiKey).trim();
    if (apiSecret) credsObj.apiSecret = String(apiSecret).trim();

    const ins = await pool.query(
      `INSERT INTO provider_settings
        (provider_code, provider_name, category, base_url, is_sandbox, is_active, timeout_ms, retry_count, routing_weight,
         credentials_encrypted, webhook_secret_encrypted, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
       RETURNING *`,
      [
        cleanCode,
        String(providerName).trim(),
        String(category),
        String(baseUrl || '').trim(),
        Boolean(isSandbox),
        Boolean(isActive),
        Number(timeoutMs) || 15000,
        Number(retryCount) ?? 1,
        Number(routingWeight) || 100,
        Object.keys(credsObj).length ? encryptSecret(JSON.stringify(credsObj)) : null,
        webhookSecret ? encryptSecret(String(webhookSecret).trim()) : null,
        req.user.id
      ]
    );
    await writeEcoAudit(req.user, 'admin_add_api_provider', 'provider_setting', cleanCode, req, { providerCode: cleanCode, category });
    res.status(201).json({ success: true, provider: summarizeProviderRow(ins.rows[0]) });
  } catch (err) {
    res.status(err.code === '23505' ? 409 : 500).json({ error: err.code === '23505' ? 'Provider code already exists.' : err.message });
  }
});

router.put('/api-providers/:providerCode', requirePermission('admin.api.manage', 'admin.services.manage'), async (req, res) => {
  try {
    const existing = await pool.query(`SELECT * FROM provider_settings WHERE provider_code = $1`, [req.params.providerCode]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Provider not found' });
    const row = existing.rows[0];
    const currentCreds = safeParseEncryptedJson(row.credentials_encrypted);

    const { baseUrl, isSandbox, isActive, priority, timeoutMs, retryCount, routingWeight, apiKey, apiSecret, webhookSecret, supportedMethods } = req.body || {};
    const nextCreds = { ...currentCreds };
    if (apiKey && String(apiKey).trim()) nextCreds.apiKey = String(apiKey).trim();
    if (apiSecret && String(apiSecret).trim()) nextCreds.apiSecret = String(apiSecret).trim();

    const encCreds = Object.keys(nextCreds).length ? encryptSecret(JSON.stringify(nextCreds)) : row.credentials_encrypted;
    const encWebhook = webhookSecret && String(webhookSecret).trim() ? encryptSecret(String(webhookSecret).trim()) : row.webhook_secret_encrypted;

    const upd = await pool.query(
      `UPDATE provider_settings
       SET base_url = COALESCE($1, base_url),
           is_sandbox = COALESCE($2, is_sandbox),
           is_active = COALESCE($3, is_active),
           priority = COALESCE($4, priority),
           timeout_ms = COALESCE($5, timeout_ms),
           retry_count = COALESCE($6, retry_count),
           routing_weight = COALESCE($7, routing_weight),
           supported_methods = COALESCE($8::jsonb, supported_methods),
           credentials_encrypted = $9,
           webhook_secret_encrypted = $10,
           updated_by = $11,
           updated_at = NOW()
       WHERE provider_code = $12 RETURNING *`,
      [
        baseUrl,
        isSandbox,
        isActive,
        priority,
        timeoutMs,
        retryCount,
        routingWeight,
        Array.isArray(supportedMethods) ? JSON.stringify(supportedMethods) : null,
        encCreds,
        encWebhook,
        req.user.id,
        req.params.providerCode
      ]
    );
    await writeEcoAudit(req.user, 'admin_update_api_provider', 'provider_setting', req.params.providerCode, req, { isActive, isSandbox, routingWeight });
    res.json({ success: true, provider: summarizeProviderRow(upd.rows[0]) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/api-providers/:providerCode/health-check', requirePermission('admin.api.manage', 'admin.services.manage'), async (req, res) => {
  try {
    const check = await pingProviderHealth(req.params.providerCode);
    await pool.query(
      `UPDATE provider_settings
       SET last_health_check_at = NOW(), last_health_status = $1, last_latency_ms = $2, updated_at = NOW()
       WHERE provider_code = $3`,
      [check.status, check.latencyMs, req.params.providerCode]
    );
    res.json({ success: true, health: check });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/services/analytics', requirePermission('admin.services.manage', 'admin.dashboard.view'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT COALESCE(service_code, txn_type) AS service_code,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'success')::int AS success_count,
            COUNT(*) FILTER (WHERE status IN ('pending', 'processing', 'initiated'))::int AS pending_count,
            COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count,
            COALESCE(SUM(amount_paise) FILTER (WHERE status = 'success'), 0)::bigint AS success_volume_paise
     FROM transactions
     GROUP BY COALESCE(service_code, txn_type)
     ORDER BY total DESC`
  );
  res.json({ analytics: rows.rows });
});

// =========================================================================
// 5. EMAIL OTP & MOBILE OTP SETUP (MASKED LOGS, ENCRYPTED SECRETS, TEST ENDPOINTS)
// =========================================================================
router.get('/otp/config', requirePermission('admin.otp.manage', 'admin.dashboard.view'), async (_req, res) => {
  try {
    const [settingsRes, logsRes] = await Promise.all([
      pool.query(`SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('email_otp_config', 'sms_otp_config')`),
      pool.query(`SELECT id, channel, recipient_masked, purpose, provider_name, status, error_message, created_at FROM otp_delivery_logs ORDER BY created_at DESC LIMIT 60`)
    ]);
    const map = Object.fromEntries(settingsRes.rows.map((r) => [r.setting_key, r.setting_value || {}]));
    const em = map.email_otp_config || {};
    const sm = map.sms_otp_config || {};

    res.json({
      emailOtp: {
        host: em.host || '',
        port: em.port || 465,
        secure: em.secure !== false,
        username: em.username || '',
        hasPassword: Boolean(em.passwordEncrypted),
        senderName: em.senderName || 'ABSPAY Security',
        senderEmail: em.senderEmail || 'noreply@abspay.tech',
        expiryMinutes: em.expiryMinutes || 10,
        resendCooldownSeconds: em.resendCooldownSeconds || 60,
        maxAttempts: em.maxAttempts || 5,
        templates: em.templates || {
          registration: 'Your ABSPAY verification OTP is {{otp}}. Valid for {{expiry}} minutes.',
          login: 'Your ABSPAY login OTP is {{otp}}. Never share it with anyone.',
          password_reset: 'Use OTP {{otp}} to reset your ABSPAY password.'
        }
      },
      smsOtp: {
        providerName: sm.providerName || 'DLT SMS Gateway',
        providerUrl: sm.providerUrl || '',
        hasAuthKey: Boolean(sm.authKeyEncrypted),
        entityId: sm.entityId || '',
        senderId: sm.senderId || 'ABSPAY',
        expiryMinutes: sm.expiryMinutes || 10,
        resendCooldownSeconds: sm.resendCooldownSeconds || 60,
        maxPerHour: sm.maxPerHour || 5,
        templates: sm.templates || {
          registration: { dltTemplateId: '', text: 'Your ABSPAY verification OTP is {{otp}}.' },
          login: { dltTemplateId: '', text: 'Your ABSPAY login OTP is {{otp}}.' },
          password_reset: { dltTemplateId: '', text: 'Your ABSPAY reset OTP is {{otp}}.' }
        }
      },
      deliveryLogs: logsRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/otp/email', requirePermission('admin.otp.manage', 'admin.roles.manage'), async (req, res) => {
  try {
    const existingRes = await pool.query(`SELECT setting_value FROM system_settings WHERE setting_key = 'email_otp_config'`);
    const existing = existingRes.rows[0]?.setting_value || {};
    const b = req.body || {};
    const nextVal = {
      host: b.host ?? existing.host ?? '',
      port: Number(b.port || existing.port || 465),
      secure: b.secure !== undefined ? Boolean(b.secure) : existing.secure !== false,
      username: b.username ?? existing.username ?? '',
      passwordEncrypted: b.password && String(b.password).trim() ? encryptSecret(String(b.password).trim()) : (existing.passwordEncrypted || ''),
      senderName: b.senderName ?? existing.senderName ?? 'ABSPAY Security',
      senderEmail: b.senderEmail ?? existing.senderEmail ?? 'noreply@abspay.tech',
      expiryMinutes: Number(b.expiryMinutes || existing.expiryMinutes || 10),
      resendCooldownSeconds: Number(b.resendCooldownSeconds || existing.resendCooldownSeconds || 60),
      maxAttempts: Number(b.maxAttempts || existing.maxAttempts || 5),
      templates: b.templates || existing.templates || {}
    };
    await pool.query(
      `INSERT INTO system_settings (setting_key, setting_value, category, updated_by, updated_at)
       VALUES ('email_otp_config', $1::jsonb, 'otp', $2, NOW())
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify(nextVal), req.user.id]
    );
    await writeEcoAudit(req.user, 'admin_update_email_otp_config', 'system_setting', 'email_otp_config', req, { host: nextVal.host, port: nextVal.port, senderEmail: nextVal.senderEmail });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/otp/email/test', requirePermission('admin.otp.manage'), async (req, res) => {
  try {
    const { recipientEmail } = req.body || {};
    if (!recipientEmail || !String(recipientEmail).includes('@')) {
      return res.status(400).json({ error: 'Valid recipientEmail is required.' });
    }
    const result = await sendTestEmailOtp(recipientEmail);
    await writeEcoAudit(req.user, 'admin_test_email_otp', 'otp_delivery', result.recipientMasked, req, result);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/otp/sms', requirePermission('admin.otp.manage', 'admin.roles.manage'), async (req, res) => {
  try {
    const existingRes = await pool.query(`SELECT setting_value FROM system_settings WHERE setting_key = 'sms_otp_config'`);
    const existing = existingRes.rows[0]?.setting_value || {};
    const b = req.body || {};
    const nextVal = {
      providerName: b.providerName ?? existing.providerName ?? 'DLT SMS Gateway',
      providerUrl: b.providerUrl ?? existing.providerUrl ?? '',
      authKeyEncrypted: b.authKey && String(b.authKey).trim() ? encryptSecret(String(b.authKey).trim()) : (existing.authKeyEncrypted || ''),
      entityId: b.entityId ?? existing.entityId ?? '',
      senderId: b.senderId ?? existing.senderId ?? 'ABSPAY',
      expiryMinutes: Number(b.expiryMinutes || existing.expiryMinutes || 10),
      resendCooldownSeconds: Number(b.resendCooldownSeconds || existing.resendCooldownSeconds || 60),
      maxPerHour: Number(b.maxPerHour || existing.maxPerHour || 5),
      templates: b.templates || existing.templates || {}
    };
    await pool.query(
      `INSERT INTO system_settings (setting_key, setting_value, category, updated_by, updated_at)
       VALUES ('sms_otp_config', $1::jsonb, 'otp', $2, NOW())
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify(nextVal), req.user.id]
    );
    await writeEcoAudit(req.user, 'admin_update_sms_otp_config', 'system_setting', 'sms_otp_config', req, { providerName: nextVal.providerName, senderId: nextVal.senderId, entityId: nextVal.entityId });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/otp/sms/test', requirePermission('admin.otp.manage'), async (req, res) => {
  try {
    const { recipientMobile } = req.body || {};
    if (!recipientMobile || String(recipientMobile).replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: 'Valid 10-digit recipientMobile is required.' });
    }
    const result = await sendTestSmsOtp(recipientMobile);
    await writeEcoAudit(req.user, 'admin_test_sms_otp', 'otp_delivery', result.recipientMasked, req, result);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// =========================================================================
// 6. ALL USER 2FA & SECURITY CENTER
// =========================================================================
router.get('/security/overview', requirePermission('admin.security.2fa.manage', 'admin.users.view'), async (req, res) => {
  try {
    const [policyRes, statsRes, sessionsRes, suspiciousRes, logsRes] = await Promise.all([
      pool.query(`SELECT setting_value FROM system_settings WHERE setting_key = 'two_factor_policy'`),
      pool.query(
        `SELECT COUNT(*)::int AS total_users,
                COUNT(*) FILTER (WHERE totp_enabled = TRUE)::int AS totp_enabled_users,
                COUNT(*) FILTER (WHERE role IN ('super_admin','admin','finance_manager','support_manager','api_manager') AND totp_enabled = TRUE)::int AS admin_totp_enabled,
                COUNT(*) FILTER (WHERE role IN ('super_admin','admin','finance_manager','support_manager','api_manager'))::int AS total_admins,
                COUNT(*) FILTER (WHERE suspicious_flag = TRUE)::int AS suspicious_accounts
         FROM customers`
      ),
      pool.query(
        `SELECT s.id, s.user_id, c.full_name, c.email, c.role, s.device_name, s.platform, s.ip_address, s.last_used_at, s.created_at
         FROM user_sessions s
         JOIN customers c ON c.id = s.user_id
         WHERE s.revoked_at IS NULL AND s.expires_at > NOW()
         ORDER BY s.last_used_at DESC LIMIT 40`
      ),
      pool.query(
        `SELECT id, full_name, email, mobile, role, suspicious_flag, suspicious_reason, failed_login_attempts, locked_until, last_login_at
         FROM customers WHERE suspicious_flag = TRUE OR failed_login_attempts >= 3
         ORDER BY failed_login_attempts DESC, updated_at DESC LIMIT 25`
      ),
      pool.query(
        `SELECT id, actor_user_id, actor_role, action, resource_id, ip_address, severity, after_state, created_at
         FROM audit_logs
         WHERE action LIKE '%login%' OR action LIKE '%2fa%' OR severity IN ('warning', 'critical')
         ORDER BY created_at DESC LIMIT 50`
      )
    ]);

    const myBackupRes = await pool.query(`SELECT backup_codes_hashes FROM customers WHERE id = $1`, [req.user.id]);
    const myCodes = Array.isArray(myBackupRes.rows[0]?.backup_codes_hashes) ? myBackupRes.rows[0].backup_codes_hashes : [];
    const remainingBackupCodes = myCodes.filter((c) => c && !c.usedAt).length;

    res.json({
      policy: policyRes.rows[0]?.setting_value || { globalEnforcement: 'optional', enforcePrivilegedRoles: true, allowedMethods: ['totp', 'email_otp', 'sms_otp'] },
      stats: statsRes.rows[0],
      activeSessions: sessionsRes.rows,
      suspiciousUsers: suspiciousRes.rows,
      securityLogs: logsRes.rows,
      myRemainingBackupCodes: remainingBackupCodes
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/security/2fa-policy', requirePermission('admin.security.2fa.manage', 'admin.roles.manage'), async (req, res) => {
  const { globalEnforcement = 'optional', enforcePrivilegedRoles = true, allowedMethods = ['totp', 'email_otp', 'sms_otp'] } = req.body || {};
  const value = { globalEnforcement, enforcePrivilegedRoles: Boolean(enforcePrivilegedRoles), allowedMethods };
  await pool.query(
    `INSERT INTO system_settings (setting_key, setting_value, category, updated_by, updated_at)
     VALUES ('two_factor_policy', $1::jsonb, 'security', $2, NOW())
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [JSON.stringify(value), req.user.id]
  );
  await writeEcoAudit(req.user, 'admin_update_global_2fa_policy', 'system_setting', 'two_factor_policy', req, value, null, 'warning');
  res.json({ success: true, policy: value });
});

router.put('/users/:id/2fa-policy', requirePermission('admin.security.2fa.manage', 'admin.users.manage'), async (req, res) => {
  const { twoFactorPolicy = 'inherit', twoFactorMethod = 'totp' } = req.body || {};
  const upd = await pool.query(
    `UPDATE customers SET two_factor_policy = $1, two_factor_method = $2, updated_at = NOW()
     WHERE id = $3 RETURNING id, full_name, two_factor_policy, two_factor_method, totp_enabled`,
    [twoFactorPolicy, twoFactorMethod, req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'User not found' });
  await writeEcoAudit(req.user, 'admin_update_user_2fa_policy', 'customer', req.params.id, req, upd.rows[0]);
  res.json({ success: true, user: upd.rows[0] });
});

router.post('/security/backup-codes', async (req, res) => {
  const { plainCodes, hashedRecords } = generateBackupCodes(req.user.id, 8);
  await pool.query(
    `UPDATE customers SET backup_codes_hashes = $1::jsonb, updated_at = NOW() WHERE id = $2`,
    [JSON.stringify(hashedRecords), req.user.id]
  );
  await writeEcoAudit(req.user, 'admin_generate_2fa_backup_codes', 'customer', req.user.id, req, { count: plainCodes.length });
  res.json({
    success: true,
    backupCodes: plainCodes,
    note: 'Save these 8 single-use recovery codes securely. Each code works once.'
  });
});

router.post('/security/users/:id/emergency-2fa-reset', requirePermission('admin.security.2fa.manage'), async (req, res) => {
  const cleanReason = String(req.body?.reason || '').trim();
  if (cleanReason.length < 5) {
    return res.status(400).json({ error: 'Mandatory audit reason (min 5 chars) is required for emergency 2FA reset.' });
  }
  const upd = await pool.query(
    `UPDATE customers
     SET totp_enabled = FALSE, totp_secret_encrypted = NULL, backup_codes_hashes = '[]'::jsonb, updated_at = NOW()
     WHERE id = $1 RETURNING id, full_name, email`,
    [req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'User not found' });
  await pool.query(
    `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'emergency_2fa_reset' WHERE user_id = $1 AND revoked_at IS NULL`,
    [req.params.id]
  );
  await writeEcoAudit(req.user, 'admin_emergency_2fa_reset', 'customer', req.params.id, req, { reason: cleanReason }, null, 'critical');
  res.json({ success: true, user: upd.rows[0] });
});

router.post('/sessions/:id/revoke', requirePermission('admin.security.2fa.manage', 'admin.users.manage'), async (req, res) => {
  const upd = await pool.query(
    `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'admin_revoked'
     WHERE id = $1 AND revoked_at IS NULL RETURNING id, user_id`,
    [req.params.id]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Active session not found' });
  await writeEcoAudit(req.user, 'admin_revoke_user_session', 'user_session', req.params.id, req, upd.rows[0], null, 'warning');
  res.json({ success: true });
});

// =========================================================================
// 7. PAYMENT GATEWAY SETUP & RECONCILIATION
// =========================================================================
router.get('/payment-gateways', requirePermission('admin.gateways.manage', 'admin.services.manage', 'admin.wallet.view'), async (_req, res) => {
  const [gwRes, recordsRes, statsRes] = await Promise.all([
    pool.query(`SELECT * FROM provider_settings WHERE category = 'payment_gateway' ORDER BY priority, provider_name`),
    pool.query(
      `SELECT pr.id, pr.transaction_id, pr.user_id, c.full_name, c.mobile, pr.gateway_code,
              pr.gateway_order_id, pr.gateway_payment_id, pr.amount_paise, pr.currency,
              pr.signature_verified, pr.webhook_verified, pr.status, pr.created_at
       FROM payment_records pr
       JOIN customers c ON c.id = pr.user_id
       ORDER BY pr.created_at DESC LIMIT 60`
    ),
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'captured')::int AS captured_count,
              COUNT(*) FILTER (WHERE status = 'created')::int AS pending_count,
              COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count,
              COALESCE(SUM(amount_paise) FILTER (WHERE status = 'captured'), 0)::bigint AS captured_volume_paise
       FROM payment_records`
    )
  ]);

  res.json({
    gateways: gwRes.rows.map(summarizeProviderRow),
    paymentRecords: recordsRes.rows,
    summary: statsRes.rows[0]
  });
});

router.post('/payment-gateways', requirePermission('admin.gateways.manage'), async (req, res) => {
  try {
    const {
      providerCode,
      providerName,
      baseUrl = 'https://api.razorpay.com/v1',
      keyId = '',
      keySecret = '',
      webhookSecret = '',
      supportedMethods = ['upi', 'wallet', 'card', 'netbanking'],
      isSandbox = true,
      isActive = true
    } = req.body || {};

    if (!providerCode || !providerName) {
      return res.status(400).json({ error: 'providerCode and providerName are required.' });
    }
    const cleanCode = String(providerCode).trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const creds = {};
    if (keyId) creds.keyId = String(keyId).trim();
    if (keySecret) creds.keySecret = String(keySecret).trim();

    const ins = await pool.query(
      `INSERT INTO provider_settings
        (provider_code, provider_name, category, base_url, is_sandbox, is_active, supported_methods, credentials_encrypted, webhook_secret_encrypted, updated_by, updated_at)
       VALUES ($1, $2, 'payment_gateway', $3, $4, $5, $6::jsonb, $7, $8, $9, NOW())
       RETURNING *`,
      [
        cleanCode,
        String(providerName).trim(),
        String(baseUrl),
        Boolean(isSandbox),
        Boolean(isActive),
        JSON.stringify(Array.isArray(supportedMethods) ? supportedMethods : ['upi']),
        Object.keys(creds).length ? encryptSecret(JSON.stringify(creds)) : null,
        webhookSecret ? encryptSecret(String(webhookSecret).trim()) : null,
        req.user.id
      ]
    );
    await writeEcoAudit(req.user, 'admin_add_payment_gateway', 'provider_setting', cleanCode, req, { providerCode: cleanCode });
    res.status(201).json({ success: true, gateway: summarizeProviderRow(ins.rows[0]) });
  } catch (err) {
    res.status(err.code === '23505' ? 409 : 500).json({ error: err.code === '23505' ? 'Gateway code already exists.' : err.message });
  }
});

router.put('/payment-gateways/:providerCode', requirePermission('admin.gateways.manage', 'admin.services.manage'), async (req, res) => {
  try {
    const existing = await pool.query(`SELECT * FROM provider_settings WHERE provider_code = $1`, [req.params.providerCode]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Payment Gateway not found' });
    const row = existing.rows[0];
    const currentCreds = safeParseEncryptedJson(row.credentials_encrypted);
    const { baseUrl, isSandbox, isActive, supportedMethods, keyId, keySecret, webhookSecret } = req.body || {};

    const nextCreds = { ...currentCreds };
    if (keyId && String(keyId).trim()) nextCreds.keyId = String(keyId).trim();
    if (keySecret && String(keySecret).trim()) nextCreds.keySecret = String(keySecret).trim();

    const encCreds = Object.keys(nextCreds).length ? encryptSecret(JSON.stringify(nextCreds)) : row.credentials_encrypted;
    const encWebhook = webhookSecret && String(webhookSecret).trim() ? encryptSecret(String(webhookSecret).trim()) : row.webhook_secret_encrypted;

    const upd = await pool.query(
      `UPDATE provider_settings
       SET base_url = COALESCE($1, base_url),
           is_sandbox = COALESCE($2, is_sandbox),
           is_active = COALESCE($3, is_active),
           supported_methods = COALESCE($4::jsonb, supported_methods),
           credentials_encrypted = $5,
           webhook_secret_encrypted = $6,
           updated_by = $7,
           updated_at = NOW()
       WHERE provider_code = $8 RETURNING *`,
      [baseUrl, isSandbox, isActive, Array.isArray(supportedMethods) ? JSON.stringify(supportedMethods) : null, encCreds, encWebhook, req.user.id, req.params.providerCode]
    );
    await writeEcoAudit(req.user, 'admin_update_payment_gateway', 'provider_setting', req.params.providerCode, req, { isActive, isSandbox, supportedMethods });
    res.json({ success: true, gateway: summarizeProviderRow(upd.rows[0]) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// 8. COMMISSION UPDATES, OVERRIDES LIST, AND LIVE CALCULATOR PREVIEW
// =========================================================================
router.put('/commissions/:id', requirePermission('admin.commissions.manage'), async (req, res) => {
  const {
    ruleName,
    targetRole,
    serviceType,
    operatorCode,
    commissionMode,
    rateValue,
    surchargeValue,
    distributorSharePercent,
    superDistributorSharePercent,
    minAmountRupees,
    maxAmountRupees,
    effectiveFrom,
    effectiveTo,
    isActive
  } = req.body || {};

  const upd = await pool.query(
    `UPDATE commissions
     SET rule_name = COALESCE($1, rule_name),
         target_role = COALESCE($2, target_role),
         service_type = COALESCE($3, service_type),
         operator_code = COALESCE($4, operator_code),
         commission_mode = COALESCE($5, commission_mode),
         rate_value = COALESCE($6, rate_value),
         surcharge_value = COALESCE($7, surcharge_value),
         distributor_share_percent = COALESCE($8, distributor_share_percent),
         super_distributor_share_percent = COALESCE($9, super_distributor_share_percent),
         min_amount_paise = COALESCE($10, min_amount_paise),
         max_amount_paise = COALESCE($11, max_amount_paise),
         effective_from = COALESCE($12, effective_from),
         effective_to = COALESCE($13, effective_to),
         is_active = COALESCE($14, is_active),
         updated_by = $15,
         updated_at = NOW()
     WHERE id = $16 RETURNING *`,
    [
      ruleName,
      targetRole,
      serviceType,
      operatorCode ? String(operatorCode).toUpperCase() : null,
      commissionMode,
      rateValue !== undefined ? Number(rateValue) : null,
      surchargeValue !== undefined ? Number(surchargeValue) : null,
      distributorSharePercent !== undefined ? Number(distributorSharePercent) : null,
      superDistributorSharePercent !== undefined ? Number(superDistributorSharePercent) : null,
      minAmountRupees !== undefined ? Math.round(Number(minAmountRupees) * 100) : null,
      maxAmountRupees !== undefined ? Math.round(Number(maxAmountRupees) * 100) : null,
      effectiveFrom || null,
      effectiveTo || null,
      isActive,
      req.user.id,
      req.params.id
    ]
  );
  if (upd.rows.length === 0) return res.status(404).json({ error: 'Commission rule not found' });
  await writeEcoAudit(req.user, 'admin_update_commission', 'commission', req.params.id, req, upd.rows[0]);
  res.json({ success: true, commission: upd.rows[0] });
});

router.post('/commissions/preview', requirePermission('admin.commissions.manage', 'admin.dashboard.view'), async (req, res) => {
  try {
    const { userId = null, role = 'retailer', serviceType = 'mobile_prepaid', operatorCode = 'ALL', amountRupees = 299 } = req.body || {};
    const preview = await previewCommissionCalculation(pool, { userId: userId || null, role, serviceType, operatorCode, amountRupees });
    res.json({ success: true, preview });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/commissions/overrides', requirePermission('admin.commissions.manage', 'admin.dashboard.view'), async (_req, res) => {
  const rows = await pool.query(
    `SELECT uo.*, c.full_name, c.email, c.role
     FROM user_commission_overrides uo
     JOIN customers c ON c.id = uo.user_id
     ORDER BY uo.updated_at DESC LIMIT 100`
  );
  res.json({ overrides: rows.rows });
});

module.exports = router;
