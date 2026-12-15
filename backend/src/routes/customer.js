const express = require('express');
const { pool } = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { getAvailableServicesForUser } = require('../services/serviceGate');
const { toSafeCsv, buildSimplePdf } = require('../services/pdfExport');

const router = express.Router();

function resolveDateRange({ preset, from, to }) {
  const now = new Date();
  if (preset === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { startIso: start.toISOString(), endIso: now.toISOString() };
  }
  if (preset === 'yesterday') {
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(end.getTime() - 86400000);
    return { startIso: start.toISOString(), endIso: end.toISOString() };
  }
  if (preset === '7d') {
    const start = new Date(now.getTime() - 7 * 86400000);
    return { startIso: start.toISOString(), endIso: now.toISOString() };
  }
  if (preset === '30d') {
    const start = new Date(now.getTime() - 30 * 86400000);
    return { startIso: start.toISOString(), endIso: now.toISOString() };
  }
  if (from || to) {
    const startIso = from ? new Date(String(from)).toISOString() : null;
    const endDate = to ? new Date(String(to)) : null;
    if (endDate && String(to).length <= 10) {
      endDate.setHours(23, 59, 59, 999);
    }
    return { startIso, endIso: endDate ? endDate.toISOString() : null };
  }
  return { startIso: null, endIso: null };
}

// Public basic company information ONLY (if enabled by Master Admin)
router.get('/website/bootstrap', async (_req, res) => {
  try {
    const settingsRes = await pool.query(
      `SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('website_config', 'android_app_config')`
    );
    const settings = Object.fromEntries(settingsRes.rows.map((r) => [r.setting_key, r.setting_value]));
    const websiteConfig = settings.website_config || {};
    const publicEnabled = websiteConfig.publicCompanyInfoEnabled !== false;

    res.json({
      brand: 'ABSPAY',
      tagline: websiteConfig.tagline || 'Smart Recharge. Secure Payments. Powerful APIs.',
      publicCompanyInfoEnabled: publicEnabled,
      websiteConfig: publicEnabled ? websiteConfig : { maintenanceMode: Boolean(websiteConfig.maintenanceMode), publicCompanyInfoEnabled: false },
      androidConfig: settings.android_app_config || {},
      // Private operational data (offers, live services, transactions) is strictly omitted for unauthenticated visitors
      offers: [],
      services: []
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Private authenticated endpoint: only services enabled by Master Admin + active provider
router.get('/services/available', requireAuth, async (req, res) => {
  try {
    const b2bOnly = req.query.b2bOnly === 'true';
    const services = await getAvailableServicesForUser(req.user.id, { b2bOnly });
    res.json({ services });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Private Complete User Dashboard (100% live PostgreSQL values)
router.get('/dashboard', requireAuth, async (req, res) => {
  try {
    const uid = req.user.id;
    const [txns, unread, offers, ledgerAgg, txnAgg, commAgg, refundAgg, enabledServices] = await Promise.all([
      pool.query(
        `SELECT id, reference_id, txn_type, service_code, amount_paise, fee_paise, commission_paise, net_amount_paise, status, provider_code, operator_ref, failure_reason, metadata, created_at
         FROM transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`,
        [uid]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE`,
        [uid]
      ),
      pool.query(
        `SELECT id, code, title, description, service_type, cashback_percent, max_cashback_paise, min_txn_paise, valid_until
         FROM offers WHERE is_active = TRUE AND (valid_until IS NULL OR valid_until > NOW())
         ORDER BY created_at DESC LIMIT 6`
      ),
      pool.query(
        `SELECT
           COALESCE(SUM(amount_paise) FILTER (WHERE entry_type = 'credit'), 0)::bigint AS total_credit_paise,
           COALESCE(SUM(amount_paise) FILTER (WHERE entry_type = 'debit'), 0)::bigint AS total_debit_paise
         FROM wallet_ledger WHERE user_id = $1`,
        [uid]
      ),
      pool.query(
        `SELECT
           COUNT(*)::int AS total_count,
           COALESCE(SUM(amount_paise) FILTER (WHERE txn_type IN ('mobile_recharge', 'dth_recharge') AND status = 'success'), 0)::bigint AS total_recharge_paise,
           COUNT(*) FILTER (WHERE txn_type IN ('mobile_recharge', 'dth_recharge'))::int AS total_recharge_count,
           COALESCE(SUM(amount_paise) FILTER (WHERE txn_type = 'bill_payment' AND status = 'success'), 0)::bigint AS total_bill_paise,
           COUNT(*) FILTER (WHERE txn_type = 'bill_payment')::int AS total_bill_count,
           COUNT(*) FILTER (WHERE status = 'success')::int AS success_count,
           COUNT(*) FILTER (WHERE status IN ('initiated', 'pending', 'processing'))::int AS pending_count,
           COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count
         FROM transactions WHERE user_id = $1`,
        [uid]
      ),
      pool.query(
        `SELECT COALESCE(SUM(commission_paise), 0)::bigint AS total_commission_paise
         FROM commission_payouts WHERE recipient_user_id = $1`,
        [uid]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS refund_count, COALESCE(SUM(amount_paise), 0)::bigint AS total_refund_paise
         FROM refunds WHERE user_id = $1 AND status = 'processed'`,
        [uid]
      ),
      getAvailableServicesForUser(uid)
    ]);

    const l = ledgerAgg.rows[0];
    const t = txnAgg.rows[0];
    const r = refundAgg.rows[0];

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
        totpEnabled: Boolean(req.user.totp_enabled),
        permissions: req.permissions || {}
      },
      summary: {
        availableWalletBalancePaise: Number(req.user.wallet_balance_paise),
        totalWalletCreditPaise: Number(l.total_credit_paise),
        totalWalletDebitPaise: Number(l.total_debit_paise),
        totalRechargePaise: Number(t.total_recharge_paise),
        totalRechargeCount: t.total_recharge_count,
        totalBillPaymentPaise: Number(t.total_bill_paise),
        totalBillPaymentCount: t.total_bill_count,
        successfulTransactionsCount: t.success_count,
        pendingTransactionsCount: t.pending_count,
        failedTransactionsCount: t.failed_count,
        totalCommissionEarnedPaise: Number(commAgg.rows[0].total_commission_paise),
        refundSummary: {
          count: r.refund_count,
          totalAmountPaise: Number(r.total_refund_paise)
        }
      },
      unreadNotifications: unread.rows[0].count,
      recentTransactions: txns.rows,
      offers: offers.rows,
      enabledServices
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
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

function buildWalletFilterQuery(userId, query) {
  const { startIso, endIso } = resolveDateRange(query || {});
  const params = [userId];
  const conditions = ['wl.user_id = $1'];

  if (query.ledgerCategory) {
    params.push(String(query.ledgerCategory));
    conditions.push(`wl.ledger_category = $${params.length}`);
  }
  if (query.entryType) {
    params.push(String(query.entryType));
    conditions.push(`wl.entry_type = $${params.length}`);
  }
  if (query.status) {
    params.push(String(query.status));
    conditions.push(`wl.status = $${params.length}`);
  }
  if (startIso) {
    params.push(startIso);
    conditions.push(`wl.created_at >= $${params.length}`);
  }
  if (endIso) {
    params.push(endIso);
    conditions.push(`wl.created_at <= $${params.length}`);
  }
  if (query.search) {
    params.push(`%${String(query.search).trim()}%`);
    conditions.push(`(wl.narration ILIKE $${params.length} OR wl.reference_number ILIKE $${params.length} OR t.reference_id ILIKE $${params.length})`);
  }

  return { whereSql: conditions.join(' AND '), params };
}

router.get('/wallet', requireAuth, async (req, res) => {
  try {
    const uid = req.user.id;
    const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
    const page = Math.max(parseInt(req.query.page || '1', 10), 1);
    const offset = (page - 1) * limit;

    const { whereSql, params } = buildWalletFilterQuery(uid, req.query || {});
    const listParams = [...params, limit, offset];

    const [summaryRes, pendingRes, ledgerRes] = await Promise.all([
      pool.query(
        `SELECT
           COALESCE(SUM(amount_paise) FILTER (WHERE entry_type = 'credit'), 0)::bigint AS total_credit_paise,
           COALESCE(SUM(amount_paise) FILTER (WHERE entry_type = 'debit'), 0)::bigint AS total_debit_paise,
           COALESCE(SUM(amount_paise) FILTER (WHERE ledger_category = 'commission_credit'), 0)::bigint AS total_commission_paise,
           COALESCE(SUM(amount_paise) FILTER (WHERE ledger_category = 'refund_credit'), 0)::bigint AS total_refund_paise
         FROM wallet_ledger WHERE user_id = $1`,
        [uid]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS pending_count, COALESCE(SUM(amount_paise), 0)::bigint AS pending_amount_paise
         FROM transactions WHERE user_id = $1 AND status IN ('initiated', 'pending', 'processing')`,
        [uid]
      ),
      pool.query(
        `SELECT wl.id, wl.transaction_id, wl.entry_type, wl.ledger_category, wl.amount_paise,
                wl.balance_before_paise, wl.balance_after_paise, wl.narration,
                COALESCE(wl.reference_number, t.reference_id, wl.id::text) AS reference_number,
                COALESCE(t.status, wl.status) AS status,
                wl.audit_reason, wl.created_at
         FROM wallet_ledger wl
         LEFT JOIN transactions t ON t.id = wl.transaction_id
         WHERE ${whereSql}
         ORDER BY wl.created_at DESC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
      )
    ]);

    const s = summaryRes.rows[0];
    const p = pendingRes.rows[0];

    res.json({
      walletBalancePaise: Number(req.user.wallet_balance_paise),
      summary: {
        availableBalancePaise: Number(req.user.wallet_balance_paise),
        totalCreditPaise: Number(s.total_credit_paise),
        totalDebitPaise: Number(s.total_debit_paise),
        totalCommissionPaise: Number(s.total_commission_paise),
        totalRefundPaise: Number(s.total_refund_paise),
        pendingTransactionsCount: p.pending_count,
        pendingAmountPaise: Number(p.pending_amount_paise)
      },
      ledger: ledgerRes.rows,
      page
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/wallet/reports/export', requireAuth, async (req, res) => {
  try {
    const format = String(req.query.format || 'csv').toLowerCase();
    const { whereSql, params } = buildWalletFilterQuery(req.user.id, req.query || {});
    const ledgerRes = await pool.query(
      `SELECT wl.id, wl.entry_type, wl.ledger_category, wl.amount_paise,
              wl.balance_before_paise, wl.balance_after_paise, wl.narration,
              COALESCE(wl.reference_number, t.reference_id, wl.id::text) AS reference_number,
              COALESCE(t.status, wl.status) AS status,
              wl.created_at
       FROM wallet_ledger wl
       LEFT JOIN transactions t ON t.id = wl.transaction_id
       WHERE ${whereSql}
       ORDER BY wl.created_at DESC LIMIT 1000`,
      params
    );

    const rows = ledgerRes.rows.map((r) => [
      new Date(r.created_at).toISOString().slice(0, 19).replace('T', ' '),
      r.reference_number,
      r.ledger_category,
      r.entry_type === 'credit' ? (Number(r.amount_paise) / 100).toFixed(2) : '0.00',
      r.entry_type === 'debit' ? (Number(r.amount_paise) / 100).toFixed(2) : '0.00',
      (Number(r.balance_before_paise) / 100).toFixed(2),
      (Number(r.balance_after_paise) / 100).toFixed(2),
      r.status,
      r.narration
    ]);

    if (format === 'pdf') {
      const pdfBuf = buildSimplePdf({
        title: 'ABSPAY Wallet Ledger Report',
        subtitle: `Account: ${req.user.full_name} (${req.user.mobile || req.user.email})`,
        metaLines: [
          `Available Balance: INR ${(Number(req.user.wallet_balance_paise) / 100).toFixed(2)} | Generated: ${new Date().toISOString()}`
        ],
        columns: ['Timestamp', 'Ref No', 'Category', 'Credit', 'Debit', 'Open', 'Close', 'Status'],
        rows: rows.map((r) => r.slice(0, 8))
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="ABSPAY_Wallet_Report_${Date.now()}.pdf"`);
      return res.send(pdfBuf);
    }

    const csv = toSafeCsv(
      ['DateTime', 'ReferenceNumber', 'LedgerCategory', 'CreditINR', 'DebitINR', 'OpeningBalanceINR', 'ClosingBalanceINR', 'Status', 'Description'],
      rows
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ABSPAY_Wallet_Report_${Date.now()}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function buildTransactionsFilterQuery(userId, query) {
  const { startIso, endIso } = resolveDateRange(query || {});
  const params = [userId];
  const conditions = ['t.user_id = $1'];

  if (query.type) {
    params.push(String(query.type));
    conditions.push(`t.txn_type = $${params.length}`);
  }
  if (query.serviceCategory) {
    const cat = String(query.serviceCategory);
    if (cat === 'other_bills') {
      conditions.push(`t.txn_type = 'bill_payment' AND b.category IN ('broadband', 'landline', 'fastag', 'insurance', 'loan')`);
    } else if (['mobile_recharge', 'dth_recharge'].includes(cat)) {
      params.push(cat);
      conditions.push(`t.txn_type = $${params.length}`);
    } else {
      params.push(cat);
      conditions.push(`(b.category = $${params.length} OR t.service_code = $${params.length})`);
    }
  }
  if (query.status) {
    params.push(String(query.status));
    conditions.push(`t.status = $${params.length}`);
  }
  if (query.transactionId) {
    params.push(`%${String(query.transactionId).trim()}%`);
    conditions.push(`(t.reference_id ILIKE $${params.length} OR t.id::text ILIKE $${params.length})`);
  }
  if (query.mobileNumber) {
    params.push(`%${String(query.mobileNumber).trim()}%`);
    conditions.push(`(r.subscriber_number ILIKE $${params.length} OR b.consumer_number ILIKE $${params.length})`);
  }
  if (query.operator) {
    params.push(String(query.operator).trim().toUpperCase());
    conditions.push(`(r.operator_code = $${params.length} OR b.biller_id = $${params.length})`);
  }
  if (startIso) {
    params.push(startIso);
    conditions.push(`t.created_at >= $${params.length}`);
  }
  if (endIso) {
    params.push(endIso);
    conditions.push(`t.created_at <= $${params.length}`);
  }

  return { whereSql: conditions.join(' AND '), params };
}

router.get('/transactions', requireAuth, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
    const page = Math.max(parseInt(req.query.page || '1', 10), 1);
    const offset = (page - 1) * limit;
    const { whereSql, params } = buildTransactionsFilterQuery(req.user.id, req.query || {});
    params.push(limit, offset);

    const result = await pool.query(
      `SELECT t.id, t.reference_id, t.txn_type, t.service_code, t.amount_paise, t.fee_paise, t.commission_paise,
              t.net_amount_paise, t.status, t.provider_code, t.provider_txn_id, t.operator_ref,
              t.failure_reason, t.metadata, t.verified_at, t.created_at,
              r.subscriber_number, r.operator_code, r.service_type AS recharge_service,
              b.category AS bill_category, b.biller_id, b.biller_name, b.consumer_number
       FROM transactions t
       LEFT JOIN recharge_records r ON r.transaction_id = t.id
       LEFT JOIN bill_payment_records b ON b.transaction_id = t.id
       WHERE ${whereSql}
       ORDER BY t.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    res.json({ transactions: result.rows, page });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/reports/transactions', requireAuth, async (req, res) => {
  // Alias with same strict user ownership filter
  const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
  const page = Math.max(parseInt(req.query.page || '1', 10), 1);
  const offset = (page - 1) * limit;
  const { whereSql, params } = buildTransactionsFilterQuery(req.user.id, req.query || {});
  params.push(limit, offset);

  const result = await pool.query(
    `SELECT t.id, t.reference_id, t.txn_type, t.service_code, t.amount_paise, t.fee_paise, t.commission_paise,
            t.net_amount_paise, t.status, t.provider_code, t.provider_txn_id, t.operator_ref,
            t.failure_reason, t.metadata, t.verified_at, t.created_at,
            r.subscriber_number, r.operator_code, r.service_type AS recharge_service,
            b.category AS bill_category, b.biller_id, b.biller_name, b.consumer_number
     FROM transactions t
     LEFT JOIN recharge_records r ON r.transaction_id = t.id
     LEFT JOIN bill_payment_records b ON b.transaction_id = t.id
     WHERE ${whereSql}
     ORDER BY t.created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  res.json({ transactions: result.rows, page });
});

router.get('/reports/transactions/export', requireAuth, async (req, res) => {
  try {
    const format = String(req.query.format || 'csv').toLowerCase();
    const { whereSql, params } = buildTransactionsFilterQuery(req.user.id, req.query || {});
    const result = await pool.query(
      `SELECT t.reference_id, t.txn_type, COALESCE(t.service_code, b.category, r.service_type, t.txn_type) AS service_label,
              COALESCE(r.operator_code, b.biller_name, '-') AS operator_label,
              COALESCE(r.subscriber_number, b.consumer_number, '-') AS number_label,
              t.amount_paise, t.commission_paise, t.status, t.operator_ref, t.created_at
       FROM transactions t
       LEFT JOIN recharge_records r ON r.transaction_id = t.id
       LEFT JOIN bill_payment_records b ON b.transaction_id = t.id
       WHERE ${whereSql}
       ORDER BY t.created_at DESC LIMIT 1000`,
      params
    );

    const rows = result.rows.map((r) => [
      new Date(r.created_at).toISOString().slice(0, 19).replace('T', ' '),
      r.reference_id,
      r.service_label,
      r.operator_label,
      r.number_label,
      (Number(r.amount_paise) / 100).toFixed(2),
      (Number(r.commission_paise) / 100).toFixed(2),
      r.status,
      r.operator_ref || '-'
    ]);

    if (format === 'pdf') {
      const pdfBuf = buildSimplePdf({
        title: 'ABSPAY Recharge & Bill Payment Report',
        subtitle: `Account: ${req.user.full_name} (${req.user.mobile || req.user.email})`,
        metaLines: [`Generated: ${new Date().toISOString()} | Records: ${rows.length}`],
        columns: ['DateTime', 'Ref ID', 'Service', 'Operator', 'Number', 'Amt', 'Comm', 'Status'],
        rows: rows.map((r) => r.slice(0, 8))
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="ABSPAY_Transactions_Report_${Date.now()}.pdf"`);
      return res.send(pdfBuf);
    }

    const csv = toSafeCsv(
      ['DateTime', 'ReferenceID', 'Service', 'Operator', 'ConsumerOrMobile', 'AmountINR', 'CommissionINR', 'Status', 'OperatorRef'],
      rows
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ABSPAY_Transactions_Report_${Date.now()}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// User Commission System (Today, Month, Lifetime, Slabs, History)
router.get('/commissions/summary', requireAuth, async (req, res) => {
  try {
    const uid = req.user.id;
    const role = req.user.role === 'company_admin' ? 'company' : req.user.role;
    const [totalsRes, rulesRes, overridesRes, historyRes] = await Promise.all([
      pool.query(
        `SELECT
           COALESCE(SUM(commission_paise) FILTER (WHERE created_at >= CURRENT_DATE), 0)::bigint AS today_paise,
           COALESCE(SUM(commission_paise) FILTER (WHERE created_at >= DATE_TRUNC('month', NOW())), 0)::bigint AS month_paise,
           COALESCE(SUM(commission_paise), 0)::bigint AS lifetime_paise,
           COUNT(*)::int AS payout_count
         FROM commission_payouts WHERE recipient_user_id = $1`,
        [uid]
      ),
      pool.query(
        `SELECT id, rule_name, service_type, operator_code, commission_mode, rate_value, surcharge_value
         FROM commissions
         WHERE is_active = TRUE AND (target_role = $1 OR ($1 = 'company' AND target_role = 'api_client'))
         ORDER BY service_type, operator_code`,
        [role]
      ),
      pool.query(
        `SELECT id, service_type, operator_code, commission_mode, rate_value
         FROM user_commission_overrides WHERE user_id = $1 AND is_active = TRUE`,
        [uid]
      ),
      pool.query(
        `SELECT cp.id, cp.reference_id, cp.service_type, cp.operator_code, cp.commission_mode, cp.rate_value,
                cp.commission_paise, cp.created_at, t.reference_id AS txn_reference_id, t.amount_paise AS txn_amount_paise
         FROM commission_payouts cp
         JOIN transactions t ON t.id = cp.source_transaction_id
         WHERE cp.recipient_user_id = $1
         ORDER BY cp.created_at DESC LIMIT 100`,
        [uid]
      )
    ]);

    const tot = totalsRes.rows[0];
    res.json({
      summary: {
        todayCommissionPaise: Number(tot.today_paise),
        monthCommissionPaise: Number(tot.month_paise),
        lifetimeCommissionPaise: Number(tot.lifetime_paise),
        payoutCount: tot.payout_count
      },
      rules: rulesRes.rows,
      userOverrides: overridesRes.rows,
      history: historyRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Receipt (strict ownership check AND optional PDF format)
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
  const receipt = {
    brand: 'ABSPAY',
    tagline: 'Smart Recharge. Secure Payments. Powerful APIs.',
    referenceId: txn.reference_id,
    status: txn.status,
    txnType: txn.txn_type,
    amountRupees: (Number(txn.amount_paise) / 100).toFixed(2),
    feeRupees: (Number(txn.fee_paise) / 100).toFixed(2),
    commissionRupees: (Number(txn.commission_paise) / 100).toFixed(2),
    operatorRef: txn.operator_ref,
    providerTxnId: txn.provider_txn_id,
    subscriberNumber: txn.subscriber_number || txn.consumer_number || '',
    operatorOrBiller: txn.operator_code || txn.biller_name || 'ABSPAY Wallet',
    customerName: req.user.full_name,
    customerMobile: req.user.mobile || req.user.email || '',
    createdAt: txn.created_at,
    verifiedAt: txn.verified_at
  };

  if (String(req.query.format || '').toLowerCase() === 'pdf') {
    const pdfBuf = buildSimplePdf({
      title: 'ABSPAY Transaction Receipt',
      subtitle: receipt.tagline,
      metaLines: [
        `Reference ID: ${receipt.referenceId} | Status: ${String(receipt.status).toUpperCase()}`,
        `Customer: ${receipt.customerName} (${receipt.customerMobile})`,
        `Date: ${new Date(receipt.createdAt).toISOString()}`
      ],
      columns: ['Field', 'Value'],
      rows: [
        ['Transaction Type', receipt.txnType],
        ['Operator / Biller', receipt.operatorOrBiller],
        ['Subscriber / Consumer', receipt.subscriberNumber || '-'],
        ['Amount (INR)', receipt.amountRupees],
        ['Commission (INR)', receipt.commissionRupees],
        ['Operator / BBPS Ref', receipt.operatorRef || '-'],
        ['Provider Txn ID', receipt.providerTxnId || '-']
      ]
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ABSPAY_Receipt_${receipt.referenceId}.pdf"`);
    return res.send(pdfBuf);
  }

  res.json({ receipt });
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

router.get('/offers', requireAuth, async (_req, res) => {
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
