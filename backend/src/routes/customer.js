const express = require('express');
const { pool } = require('../db/pool');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/website/bootstrap', async (_req, res) => {
  try {
    const [settingsRes, offersRes] = await Promise.all([
      pool.query(`SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('website_config', 'android_app_config')`),
      pool.query(
        `SELECT id, code, title, description, service_type, cashback_percent, max_cashback_paise, min_txn_paise, valid_until
         FROM offers WHERE is_active = TRUE AND (valid_until IS NULL OR valid_until > NOW())
         ORDER BY created_at DESC LIMIT 12`
      )
    ]);
    const settings = Object.fromEntries(settingsRes.rows.map((r) => [r.setting_key, r.setting_value]));
    res.json({
      brand: 'ABSPAY',
      tagline: 'Smart Recharge. Secure Payments. Powerful APIs.',
      websiteConfig: settings.website_config || {},
      androidConfig: settings.android_app_config || {},
      offers: offersRes.rows,
      services: [
        { code: 'mobile', name: 'Mobile Recharge', subtitle: 'Prepaid & Postpaid' },
        { code: 'dth', name: 'DTH Recharge', subtitle: 'Tata Play, Airtel, Dish, Sun' },
        { code: 'electricity', name: 'Electricity Bill', subtitle: 'State Boards via BBPS' },
        { code: 'gas', name: 'Gas Bill', subtitle: 'Piped Gas & Cylinders' },
        { code: 'water', name: 'Water Bill', subtitle: 'Municipal Water Boards' },
        { code: 'broadband', name: 'Broadband', subtitle: 'Fiber & Landline' },
        { code: 'fastag', name: 'FASTag Recharge', subtitle: 'NHAI Toll Wallets' },
        { code: 'insurance', name: 'Insurance', subtitle: 'Life, Health & Motor' },
        { code: 'loan', name: 'Loan EMI', subtitle: 'NBFC & Bank EMIs' }
      ]
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/dashboard', requireAuth, async (req, res) => {
  const [txns, unread, offers] = await Promise.all([
    pool.query(
      `SELECT id, reference_id, txn_type, amount_paise, fee_paise, commission_paise, net_amount_paise, status, provider_code, operator_ref, failure_reason, metadata, created_at
       FROM transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`,
      [req.user.id]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE`,
      [req.user.id]
    ),
    pool.query(
      `SELECT id, code, title, description, service_type, cashback_percent, max_cashback_paise, min_txn_paise, valid_until
       FROM offers WHERE is_active = TRUE AND (valid_until IS NULL OR valid_until > NOW())
       ORDER BY created_at DESC LIMIT 6`
    )
  ]);

  res.json({
    profile: {
      id: req.user.id,
      fullName: req.user.full_name,
      mobile: req.user.mobile,
      email: req.user.email,
      role: req.user.role,
      kycStatus: req.user.kyc_status,
      preferredLanguage: req.user.preferred_language,
      walletBalancePaise: Number(req.user.wallet_balance_paise),
      totpEnabled: Boolean(req.user.totp_enabled)
    },
    unreadNotifications: unread.rows[0].count,
    recentTransactions: txns.rows,
    offers: offers.rows
  });
});

router.patch('/preferences', requireAuth, async (req, res) => {
  const { fullName, preferredLanguage } = req.body || {};
  const lang = preferredLanguage && ['en', 'bn', 'hi'].includes(preferredLanguage)
    ? preferredLanguage
    : req.user.preferred_language;
  const name = fullName !== undefined ? String(fullName).trim() : req.user.full_name;

  const updated = await pool.query(
    `UPDATE customers SET full_name = $1, preferred_language = $2, updated_at = NOW()
     WHERE id = $3 RETURNING id, full_name, preferred_language`,
    [name, lang, req.user.id]
  );
  res.json({ success: true, profile: updated.rows[0] });
});

router.get('/wallet', requireAuth, async (req, res) => {
  const ledger = await pool.query(
    `SELECT id, transaction_id, entry_type, amount_paise, balance_before_paise, balance_after_paise, narration, created_at
     FROM wallet_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [req.user.id]
  );
  res.json({
    walletBalancePaise: Number(req.user.wallet_balance_paise),
    ledger: ledger.rows
  });
});

router.get('/transactions', requireAuth, async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '50', 10), 100);
  const type = req.query.type ? String(req.query.type) : null;
  const status = req.query.status ? String(req.query.status) : null;

  const params = [req.user.id];
  const conditions = ['user_id = $1'];
  if (type) {
    params.push(type);
    conditions.push(`txn_type = $${params.length}`);
  }
  if (status) {
    params.push(status);
    conditions.push(`status = $${params.length}`);
  }
  params.push(limit);

  const result = await pool.query(
    `SELECT id, reference_id, txn_type, amount_paise, fee_paise, commission_paise, net_amount_paise, status, provider_code, provider_txn_id, operator_ref, failure_reason, metadata, verified_at, created_at
     FROM transactions
     WHERE ${conditions.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT $${params.length}`,
    params
  );
  res.json({ transactions: result.rows });
});

router.get('/transactions/:id/receipt', requireAuth, async (req, res) => {
  const txnRes = await pool.query(
    `SELECT t.*, r.subscriber_number, r.operator_code, r.circle_code, r.service_type AS recharge_service,
            b.category AS bill_category, b.biller_name, b.consumer_number, b.bbps_ref_id
     FROM transactions t
     LEFT JOIN recharge_records r ON r.transaction_id = t.id
     LEFT JOIN bill_payment_records b ON b.transaction_id = t.id
     WHERE t.id = $1 AND t.user_id = $2`,
    [req.params.id, req.user.id]
  );

  if (txnRes.rows.length === 0) {
    return res.status(404).json({ error: 'Transaction receipt not found' });
  }

  const txn = txnRes.rows[0];
  res.json({
    receipt: {
      brand: 'ABSPAY',
      tagline: 'Smart Recharge. Secure Payments. Powerful APIs.',
      referenceId: txn.reference_id,
      status: txn.status,
      txnType: txn.txn_type,
      amountRupees: (Number(txn.amount_paise) / 100).toFixed(2),
      feeRupees: (Number(txn.fee_paise) / 100).toFixed(2),
      operatorRef: txn.operator_ref,
      providerTxnId: txn.provider_txn_id,
      subscriberNumber: txn.subscriber_number || txn.consumer_number || '',
      operatorOrBiller: txn.operator_code || txn.biller_name || 'ABSPAY Wallet',
      customerName: req.user.full_name,
      customerMobile: req.user.mobile || req.user.email || '',
      createdAt: txn.created_at,
      verifiedAt: txn.verified_at
    }
  });
});

router.get('/notifications', requireAuth, async (req, res) => {
  const rows = await pool.query(
    `SELECT id, event_type, title, body, data_payload, delivery_status, is_read, created_at
     FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [req.user.id]
  );
  res.json({ notifications: rows.rows });
});

router.post('/notifications/read-all', requireAuth, async (req, res) => {
  await pool.query(`UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE`, [req.user.id]);
  res.json({ success: true });
});

router.get('/offers', async (_req, res) => {
  const rows = await pool.query(
    `SELECT id, code, title, description, service_type, cashback_percent, max_cashback_paise, min_txn_paise, valid_until
     FROM offers WHERE is_active = TRUE AND (valid_until IS NULL OR valid_until > NOW())
     ORDER BY created_at DESC`
  );
  res.json({ offers: rows.rows });
});

router.get('/support/tickets', requireAuth, async (req, res) => {
  const rows = await pool.query(
    `SELECT id, ticket_number, transaction_id, subject, message, status, admin_reply, created_at, updated_at
     FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC`,
    [req.user.id]
  );
  res.json({ tickets: rows.rows });
});

router.post('/support/tickets', requireAuth, async (req, res) => {
  const { subject, message, transactionId } = req.body || {};
  if (!subject || !message) {
    return res.status(400).json({ error: 'Subject and message are required.' });
  }
  const ticketNumber = `ABS-${Date.now().toString(36).toUpperCase()}`;
  const inserted = await pool.query(
    `INSERT INTO support_tickets (ticket_number, user_id, transaction_id, subject, message)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ticketNumber, req.user.id, transactionId || null, String(subject).trim(), String(message).trim()]
  );
  res.status(201).json({ success: true, ticket: inserted.rows[0] });
});

module.exports = router;
