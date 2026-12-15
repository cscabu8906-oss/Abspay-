const { pool } = require('../db/pool');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(val) {
  return UUID_REGEX.test(String(val || '').trim());
}

function normalizeTargetRoleForCommission(role) {
  if (role === 'company_admin') return 'company';
  return role;
}

async function listUsersForAdmin(query = {}) {
  const { q, role, kycStatus, active, suspicious } = query;
  const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(query.limit || '50', 10) || 50));
  const offset = (page - 1) * limit;

  const params = [];
  const conds = [];
  if (q && String(q).trim()) {
    params.push(`%${String(q).trim()}%`);
    conds.push(
      `(c.id::text ILIKE $${params.length} OR c.full_name ILIKE $${params.length} OR c.mobile ILIKE $${params.length} OR c.email ILIKE $${params.length})`
    );
  }
  if (role) {
    params.push(String(role));
    conds.push(`c.role = $${params.length}`);
  }
  if (kycStatus) {
    params.push(String(kycStatus));
    conds.push(`c.kyc_status = $${params.length}`);
  }
  if (active === 'true' || active === 'false') {
    params.push(active === 'true');
    conds.push(`c.is_active = $${params.length}`);
  }
  if (suspicious === 'true') {
    conds.push(`c.suspicious_flag = TRUE`);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const dataParams = [...params, limit, offset];

  const [countRes, rowsRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total FROM customers c ${where}`, params),
    pool.query(
      `SELECT c.id, c.full_name, c.mobile, c.email, c.role, c.kyc_status, c.preferred_language,
              c.wallet_balance_paise, c.locked_balance_paise, c.daily_txn_limit_paise, c.per_txn_limit_paise,
              c.suspicious_flag, c.suspicious_reason, c.suspension_reason, c.is_active, c.totp_enabled,
              c.two_factor_policy, c.two_factor_method,
              c.failed_login_attempts, c.locked_until, c.last_login_at, c.created_at, c.updated_at,
              COALESCE(tx.total_txns, 0)::int AS total_txns,
              COALESCE(tx.successful_txns, 0)::int AS successful_txns,
              COALESCE(tx.total_volume_paise, 0)::bigint AS total_volume_paise
       FROM customers c
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS total_txns,
                COUNT(*) FILTER (WHERE t.status = 'success')::int AS successful_txns,
                COALESCE(SUM(t.amount_paise) FILTER (WHERE t.status = 'success'), 0)::bigint AS total_volume_paise
         FROM transactions t
         WHERE t.user_id = c.id
       ) tx ON TRUE
       ${where}
       ORDER BY c.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      dataParams
    )
  ]);

  const total = Number(countRes.rows[0]?.total || 0);
  return {
    customers: rowsRes.rows,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit))
  };
}

async function buildUserDataReport(userId, query = {}) {
  if (!isValidUuid(userId)) return null;

  const userRes = await pool.query(
    `SELECT id, full_name, mobile, email, role, kyc_status, kyc_notes, kyc_verified_at,
            preferred_language, wallet_balance_paise, locked_balance_paise,
            daily_txn_limit_paise, per_txn_limit_paise, suspicious_flag, suspicious_reason, suspension_reason,
            is_active, totp_enabled, two_factor_policy, two_factor_method,
            failed_login_attempts, locked_until, last_login_at,
            created_at, updated_at
     FROM customers
     WHERE id = $1`,
    [userId]
  );
  if (userRes.rows.length === 0) return null;
  const user = userRes.rows[0];

  const txnParams = [userId];
  const txnConds = ['t.user_id = $1'];
  const ledgerParams = [userId];
  const ledgerConds = ['wl.user_id = $1'];

  if (query.from) {
    const d = new Date(String(query.from));
    if (!Number.isNaN(d.getTime())) {
      const iso = d.toISOString();
      txnParams.push(iso);
      txnConds.push(`t.created_at >= $${txnParams.length}`);
      ledgerParams.push(iso);
      ledgerConds.push(`wl.created_at >= $${ledgerParams.length}`);
    }
  }
  if (query.to) {
    const endDate = new Date(String(query.to));
    if (!Number.isNaN(endDate.getTime())) {
      if (String(query.to).length <= 10) endDate.setHours(23, 59, 59, 999);
      const iso = endDate.toISOString();
      txnParams.push(iso);
      txnConds.push(`t.created_at <= $${txnParams.length}`);
      ledgerParams.push(iso);
      ledgerConds.push(`wl.created_at <= $${ledgerParams.length}`);
    }
  }
  if (query.txnType) {
    txnParams.push(String(query.txnType));
    txnConds.push(`t.txn_type = $${txnParams.length}`);
  }
  if (query.status) {
    txnParams.push(String(query.status));
    txnConds.push(`t.status = $${txnParams.length}`);
  }

  const txnWhere = txnConds.join(' AND ');
  const ledgerWhere = ledgerConds.join(' AND ');
  const targetRole = normalizeTargetRoleForCommission(user.role);

  const [
    txnAggRes,
    ledgerAggRes,
    commSummaryRes,
    commPayoutsRes,
    roleRulesRes,
    refundsRes,
    settlementsRes,
    ledgerRowsRes,
    rechargeRowsRes,
    billRowsRes,
    txnRowsRes,
    dailyReportRes,
    weeklyReportRes,
    monthlyReportRes,
    svcPermsRes,
    commOverridesRes,
    retailerRes,
    distributorRes,
    companiesRes,
    apiClientsRes,
    devicesRes,
    sessionsRes,
    securityLogsRes
  ] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE t.txn_type IN ('mobile_recharge', 'dth_recharge'))::int AS total_recharge_count,
         COUNT(*) FILTER (WHERE t.txn_type IN ('mobile_recharge', 'dth_recharge') AND t.status = 'success')::int AS success_recharge_count,
         COUNT(*) FILTER (WHERE t.txn_type IN ('mobile_recharge', 'dth_recharge') AND t.status = 'failed')::int AS failed_recharge_count,
         COALESCE(SUM(t.amount_paise) FILTER (WHERE t.txn_type IN ('mobile_recharge', 'dth_recharge') AND t.status = 'success'), 0)::bigint AS total_recharge_amount_paise,
         COUNT(*) FILTER (WHERE t.txn_type = 'bill_payment')::int AS total_bill_count,
         COUNT(*) FILTER (WHERE t.txn_type = 'bill_payment' AND t.status = 'success')::int AS success_bill_count,
         COUNT(*) FILTER (WHERE t.txn_type = 'bill_payment' AND t.status = 'failed')::int AS failed_bill_count,
         COALESCE(SUM(t.amount_paise) FILTER (WHERE t.txn_type = 'bill_payment' AND t.status = 'success'), 0)::bigint AS total_bill_amount_paise
       FROM transactions t WHERE ${txnWhere}`,
      txnParams
    ),
    pool.query(
      `SELECT
         COALESCE(SUM(wl.amount_paise) FILTER (WHERE wl.entry_type = 'credit'), 0)::bigint AS total_credit_paise,
         COALESCE(SUM(wl.amount_paise) FILTER (WHERE wl.entry_type = 'debit'), 0)::bigint AS total_debit_paise
       FROM wallet_ledger wl WHERE ${ledgerWhere}`,
      ledgerParams
    ),
    pool.query(
      `SELECT
         COALESCE(SUM(commission_paise), 0)::bigint AS total_commission_paise,
         COALESCE(SUM(commission_paise) FILTER (WHERE created_at >= DATE_TRUNC('day', NOW())), 0)::bigint AS today_commission_paise,
         COALESCE(SUM(commission_paise) FILTER (WHERE created_at >= DATE_TRUNC('week', NOW())), 0)::bigint AS week_commission_paise,
         COALESCE(SUM(commission_paise) FILTER (WHERE created_at >= DATE_TRUNC('month', NOW())), 0)::bigint AS month_commission_paise,
         COUNT(*)::int AS payout_count
       FROM commission_payouts WHERE recipient_user_id = $1`,
      [userId]
    ),
    pool.query(
      `SELECT cp.id, cp.source_transaction_id, cp.reference_id, cp.service_type, cp.operator_code,
              cp.commission_mode, cp.rate_value, cp.commission_paise, cp.created_at,
              t.reference_id AS txn_reference_id, t.amount_paise AS txn_amount_paise, t.txn_type
       FROM commission_payouts cp
       LEFT JOIN transactions t ON t.id = cp.source_transaction_id
       WHERE cp.recipient_user_id = $1
       ORDER BY cp.created_at DESC LIMIT 200`,
      [userId]
    ),
    pool.query(
      `SELECT id, rule_name, target_role, service_type, operator_code, commission_mode, rate_value, is_active
       FROM commissions
       WHERE target_role = $1 AND is_active = TRUE
       ORDER BY service_type, operator_code`,
      [targetRole]
    ),
    pool.query(
      `SELECT r.id, r.original_transaction_id, r.refund_transaction_id, r.amount_paise, r.reason, r.status,
              r.processed_at, r.created_at, t.reference_id AS txn_reference_id, t.txn_type
       FROM refunds r
       LEFT JOIN transactions t ON t.id = r.original_transaction_id
       WHERE r.user_id = $1
       ORDER BY r.created_at DESC LIMIT 200`,
      [userId]
    ),
    pool.query(
      `SELECT s.id, s.company_id, co.company_name, s.bank_account_masked, s.ifsc_code,
              s.settlement_mode, s.amount_paise, s.tds_paise, s.net_settled_paise,
              s.utr_number, s.status, s.settled_at, s.created_at
       FROM settlements s
       LEFT JOIN companies co ON co.id = s.company_id
       WHERE s.user_id = $1
       ORDER BY s.created_at DESC LIMIT 200`,
      [userId]
    ),
    pool.query(
      `SELECT wl.id, wl.transaction_id, wl.entry_type, wl.ledger_category, wl.amount_paise,
              wl.balance_before_paise, wl.balance_after_paise, wl.narration, wl.status,
              wl.audit_reason, wl.created_at,
              COALESCE(wl.reference_number, t.reference_id, wl.id::text) AS ref_no
       FROM wallet_ledger wl
       LEFT JOIN transactions t ON t.id = wl.transaction_id
       WHERE ${ledgerWhere}
       ORDER BY wl.created_at DESC LIMIT 200`,
      ledgerParams
    ),
    pool.query(
      `SELECT t.id, t.reference_id, t.txn_type, t.service_code, t.amount_paise, t.fee_paise,
              t.commission_paise, t.net_amount_paise, t.status, t.provider_code, t.provider_txn_id,
              t.operator_ref, t.failure_reason, t.created_at,
              r.service_type AS recharge_service_type, r.subscriber_number, r.operator_code,
              r.circle_code, r.plan_summary, r.provider_order_id, r.provider_status
       FROM transactions t
       JOIN recharge_records r ON r.transaction_id = t.id
       WHERE ${txnWhere} AND t.txn_type IN ('mobile_recharge', 'dth_recharge')
       ORDER BY t.created_at DESC LIMIT 200`,
      txnParams
    ),
    pool.query(
      `SELECT t.id, t.reference_id, t.txn_type, t.service_code, t.amount_paise, t.fee_paise,
              t.commission_paise, t.net_amount_paise, t.status, t.provider_code, t.provider_txn_id,
              t.operator_ref, t.failure_reason, t.created_at,
              b.category AS bill_category, b.biller_id, b.biller_name, b.consumer_number,
              b.customer_name, b.bill_number, b.bill_date, b.due_date, b.bbps_ref_id
       FROM transactions t
       JOIN bill_payment_records b ON b.transaction_id = t.id
       WHERE ${txnWhere} AND t.txn_type = 'bill_payment'
       ORDER BY t.created_at DESC LIMIT 200`,
      txnParams
    ),
    pool.query(
      `SELECT t.id, t.reference_id, t.txn_type, t.service_code, t.amount_paise, t.fee_paise,
              t.commission_paise, t.net_amount_paise, t.status, t.provider_code, t.provider_txn_id,
              t.operator_ref, t.failure_reason, t.created_at,
              r.subscriber_number, r.operator_code,
              b.category AS bill_category, b.biller_name, b.consumer_number
       FROM transactions t
       LEFT JOIN recharge_records r ON r.transaction_id = t.id
       LEFT JOIN bill_payment_records b ON b.transaction_id = t.id
       WHERE ${txnWhere}
       ORDER BY t.created_at DESC LIMIT 200`,
      txnParams
    ),
    pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('day', t.created_at), 'YYYY-MM-DD') AS period,
              COUNT(*)::int AS txn_count,
              COUNT(*) FILTER (WHERE t.status = 'success')::int AS success_count,
              COUNT(*) FILTER (WHERE t.status = 'failed')::int AS failed_count,
              COALESCE(SUM(t.amount_paise) FILTER (WHERE t.txn_type IN ('mobile_recharge', 'dth_recharge') AND t.status = 'success'), 0)::bigint AS recharge_volume_paise,
              COALESCE(SUM(t.amount_paise) FILTER (WHERE t.txn_type = 'bill_payment' AND t.status = 'success'), 0)::bigint AS bill_volume_paise,
              COALESCE(SUM(t.amount_paise) FILTER (WHERE t.status = 'success'), 0)::bigint AS volume_paise,
              COALESCE(SUM(t.commission_paise) FILTER (WHERE t.status = 'success'), 0)::bigint AS commission_paise
       FROM transactions t WHERE ${txnWhere}
       GROUP BY DATE_TRUNC('day', t.created_at)
       ORDER BY DATE_TRUNC('day', t.created_at) DESC LIMIT 31`,
      txnParams
    ),
    pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('week', t.created_at), 'IYYY-"W"IW') AS period,
              TO_CHAR(DATE_TRUNC('week', t.created_at), 'YYYY-MM-DD') AS week_start,
              COUNT(*)::int AS txn_count,
              COUNT(*) FILTER (WHERE t.status = 'success')::int AS success_count,
              COUNT(*) FILTER (WHERE t.status = 'failed')::int AS failed_count,
              COALESCE(SUM(t.amount_paise) FILTER (WHERE t.txn_type IN ('mobile_recharge', 'dth_recharge') AND t.status = 'success'), 0)::bigint AS recharge_volume_paise,
              COALESCE(SUM(t.amount_paise) FILTER (WHERE t.txn_type = 'bill_payment' AND t.status = 'success'), 0)::bigint AS bill_volume_paise,
              COALESCE(SUM(t.amount_paise) FILTER (WHERE t.status = 'success'), 0)::bigint AS volume_paise,
              COALESCE(SUM(t.commission_paise) FILTER (WHERE t.status = 'success'), 0)::bigint AS commission_paise
       FROM transactions t WHERE ${txnWhere}
       GROUP BY DATE_TRUNC('week', t.created_at)
       ORDER BY DATE_TRUNC('week', t.created_at) DESC LIMIT 26`,
      txnParams
    ),
    pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('month', t.created_at), 'YYYY-MM') AS period,
              COUNT(*)::int AS txn_count,
              COUNT(*) FILTER (WHERE t.status = 'success')::int AS success_count,
              COUNT(*) FILTER (WHERE t.status = 'failed')::int AS failed_count,
              COALESCE(SUM(t.amount_paise) FILTER (WHERE t.txn_type IN ('mobile_recharge', 'dth_recharge') AND t.status = 'success'), 0)::bigint AS recharge_volume_paise,
              COALESCE(SUM(t.amount_paise) FILTER (WHERE t.txn_type = 'bill_payment' AND t.status = 'success'), 0)::bigint AS bill_volume_paise,
              COALESCE(SUM(t.amount_paise) FILTER (WHERE t.status = 'success'), 0)::bigint AS volume_paise,
              COALESCE(SUM(t.commission_paise) FILTER (WHERE t.status = 'success'), 0)::bigint AS commission_paise
       FROM transactions t WHERE ${txnWhere}
       GROUP BY DATE_TRUNC('month', t.created_at)
       ORDER BY DATE_TRUNC('month', t.created_at) DESC LIMIT 12`,
      txnParams
    ),
    pool.query(`SELECT id, service_code, is_enabled, custom_min_amount_paise, custom_max_amount_paise, custom_daily_limit_paise, updated_at FROM user_service_permissions WHERE user_id = $1`, [userId]),
    pool.query(`SELECT id, service_type, operator_code, commission_mode, rate_value, is_active, updated_at FROM user_commission_overrides WHERE user_id = $1`, [userId]),
    pool.query(`SELECT id, distributor_id, shop_name, city, state, pincode, commission_tier, status, created_at FROM retailers WHERE user_id = $1 LIMIT 1`, [userId]),
    pool.query(`SELECT id, company_id, territory, commission_tier, max_retailers, status, created_at FROM distributors WHERE user_id = $1 LIMIT 1`, [userId]),
    pool.query(`SELECT id, company_name, legal_name, gstin, pan, business_type, callback_domain, approval_status, approved_at, created_at FROM companies WHERE owner_user_id = $1 ORDER BY created_at DESC`, [userId]),
    pool.query(
      `SELECT ac.id, ac.company_id, ac.client_name, ac.client_id, ac.ip_whitelist, ac.permissions,
              ac.rate_limit_per_min, ac.sandbox_enabled, ac.live_enabled, ac.webhook_url, ac.pricing_plan,
              ac.status, ac.created_at
       FROM api_clients ac
       JOIN companies co ON co.id = ac.company_id
       WHERE co.owner_user_id = $1
       ORDER BY ac.created_at DESC`,
      [userId]
    ),
    pool.query(
      `SELECT id, device_id, device_name, platform, os_version, app_version, last_ip, is_revoked, last_active_at, created_at
       FROM devices WHERE user_id = $1 ORDER BY last_active_at DESC LIMIT 50`,
      [userId]
    ),
    pool.query(
      `SELECT id, device_id, device_name, platform, ip_address, user_agent, expires_at, last_used_at, rotated_at, revoked_at, revoke_reason, created_at
       FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId]
    ),
    pool.query(
      `SELECT id, actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, severity, created_at
       FROM audit_logs
       WHERE actor_user_id = $1 OR resource_id = $2
       ORDER BY created_at DESC LIMIT 80`,
      [userId, String(userId)]
    )
  ]);

  const ta = txnAggRes.rows[0] || {};
  const la = ledgerAggRes.rows[0] || {};
  const cs = commSummaryRes.rows[0] || {};
  const refunds = refundsRes.rows || [];
  const settlements = settlementsRes.rows || [];

  const totalRefundAmountPaise = refunds
    .filter((r) => r.status === 'processed')
    .reduce((acc, r) => acc + Number(r.amount_paise || 0), 0);
  const totalSettledAmountPaise = settlements
    .filter((s) => s.status === 'settled')
    .reduce((acc, s) => acc + Number(s.amount_paise || 0), 0);

  return {
    userInfo: user,
    registrationDate: user.created_at,
    accountStatus: user.is_active ? 'active' : 'suspended',
    partnerProfiles: {
      retailer: retailerRes.rows[0] || null,
      distributor: distributorRes.rows[0] || null,
      companies: companiesRes.rows || [],
      apiClients: apiClientsRes.rows || []
    },
    totalRechargeCount: Number(ta.total_recharge_count || 0),
    successfulRechargeCount: Number(ta.success_recharge_count || 0),
    failedRechargeCount: Number(ta.failed_recharge_count || 0),
    totalRechargeAmountPaise: Number(ta.total_recharge_amount_paise || 0),
    totalBillPaymentCount: Number(ta.total_bill_count || 0),
    successfulBillPaymentCount: Number(ta.success_bill_count || 0),
    failedBillPaymentCount: Number(ta.failed_bill_count || 0),
    totalBillPaymentAmountPaise: Number(ta.total_bill_amount_paise || 0),
    walletCurrentBalancePaise: Number(user.wallet_balance_paise || 0),
    totalWalletCreditPaise: Number(la.total_credit_paise || 0),
    totalWalletDebitPaise: Number(la.total_debit_paise || 0),
    totalCommissionEarnedPaise: Number(cs.total_commission_paise || 0),
    totalRefundAmountPaise,
    totalRefundCount: refunds.length,
    totalSettledAmountPaise,
    totalSettlementCount: settlements.length,
    walletLedger: ledgerRowsRes.rows || [],
    rechargeHistory: rechargeRowsRes.rows || [],
    billPaymentHistory: billRowsRes.rows || [],
    transactionHistory: txnRowsRes.rows || [],
    commissionReport: {
      summary: {
        todayPaise: Number(cs.today_commission_paise || 0),
        weekPaise: Number(cs.week_commission_paise || 0),
        monthPaise: Number(cs.month_commission_paise || 0),
        lifetimePaise: Number(cs.total_commission_paise || 0),
        payoutCount: Number(cs.payout_count || 0)
      },
      payouts: commPayoutsRes.rows || [],
      userOverrides: commOverridesRes.rows || [],
      roleRules: roleRulesRes.rows || []
    },
    refunds,
    settlements,
    dailyBusinessReport: dailyReportRes.rows || [],
    weeklyBusinessReport: weeklyReportRes.rows || [],
    monthlyBusinessReport: monthlyReportRes.rows || [],
    loginActivity: {
      devices: devicesRes.rows || [],
      sessions: sessionsRes.rows || [],
      securityLogs: securityLogsRes.rows || []
    },
    userServicePermissions: svcPermsRes.rows || [],
    userCommissionOverrides: commOverridesRes.rows || []
  };
}

const fmtInr = (paise) => (Number(paise || 0) / 100).toFixed(2);
const fmtDt = (dt) => (dt ? new Date(dt).toISOString().slice(0, 19).replace('T', ' ') : '-');

function buildUserExportPayload(report, rawSection = 'ledger') {
  const section = String(rawSection || 'ledger').toLowerCase();
  const u = report.userInfo;
  const baseSubtitle = `User: ${u.full_name} (${u.id}) | Role: ${u.role} | Status: ${report.accountStatus} | Mobile: ${u.mobile || '-'} | Reg: ${fmtDt(report.registrationDate)}`;
  const baseMeta = [
    `Balance: INR ${fmtInr(report.walletCurrentBalancePaise)} | Credit: INR ${fmtInr(report.totalWalletCreditPaise)} | Debit: INR ${fmtInr(report.totalWalletDebitPaise)}`,
    `Recharges: INR ${fmtInr(report.totalRechargeAmountPaise)} (${report.successfulRechargeCount}/${report.totalRechargeCount}) | Bills: INR ${fmtInr(report.totalBillPaymentAmountPaise)} | Comm: INR ${fmtInr(report.totalCommissionEarnedPaise)}`
  ];

  if (section === 'recharges') {
    return {
      section,
      title: `ABSPAY User Recharge History - ${u.full_name}`,
      subtitle: baseSubtitle,
      metaLines: baseMeta,
      headers: ['DateTime', 'Reference', 'Type', 'Operator', 'SubscriberNo', 'AmountINR', 'CommINR', 'Status'],
      rows: report.rechargeHistory.map((r) => [
        fmtDt(r.created_at),
        r.reference_id,
        r.recharge_service_type || r.txn_type,
        r.operator_code || '-',
        r.subscriber_number || '-',
        fmtInr(r.amount_paise),
        fmtInr(r.commission_paise),
        r.status
      ])
    };
  }

  if (section === 'bills') {
    return {
      section,
      title: `ABSPAY User Bill Payment History - ${u.full_name}`,
      subtitle: baseSubtitle,
      metaLines: baseMeta,
      headers: ['DateTime', 'Reference', 'Category', 'Biller', 'ConsumerNo', 'AmountINR', 'CommINR', 'Status'],
      rows: report.billPaymentHistory.map((b) => [
        fmtDt(b.created_at),
        b.reference_id,
        b.bill_category || '-',
        b.biller_name || b.biller_id || '-',
        b.consumer_number || '-',
        fmtInr(b.amount_paise),
        fmtInr(b.commission_paise),
        b.status
      ])
    };
  }

  if (section === 'commissions') {
    return {
      section,
      title: `ABSPAY User Commission Report - ${u.full_name}`,
      subtitle: baseSubtitle,
      metaLines: [
        `Today: INR ${fmtInr(report.commissionReport.summary.todayPaise)} | Week: INR ${fmtInr(report.commissionReport.summary.weekPaise)} | Month: INR ${fmtInr(report.commissionReport.summary.monthPaise)} | Lifetime: INR ${fmtInr(report.commissionReport.summary.lifetimePaise)}`
      ],
      headers: ['DateTime', 'CommRef', 'TxnRef', 'Service', 'Operator', 'Mode', 'Rate', 'EarnedINR'],
      rows: report.commissionReport.payouts.map((c) => [
        fmtDt(c.created_at),
        c.reference_id,
        c.txn_reference_id || '-',
        c.service_type,
        c.operator_code,
        c.commission_mode,
        String(c.rate_value),
        fmtInr(c.commission_paise)
      ])
    };
  }

  if (section === 'refunds_settlements') {
    const combined = [
      ...report.refunds.map((r) => [
        fmtDt(r.created_at),
        'REFUND',
        r.txn_reference_id || r.id,
        r.reason || '-',
        fmtInr(r.amount_paise),
        r.status
      ]),
      ...report.settlements.map((s) => [
        fmtDt(s.created_at),
        'SETTLEMENT',
        s.utr_number || s.id,
        `${s.settlement_mode} ${s.bank_account_masked} (${s.ifsc_code})`,
        fmtInr(s.amount_paise),
        s.status
      ])
    ];
    return {
      section,
      title: `ABSPAY Refunds & Settlements - ${u.full_name}`,
      subtitle: baseSubtitle,
      metaLines: [
        `Refunds Processed: INR ${fmtInr(report.totalRefundAmountPaise)} (${report.totalRefundCount}) | Settled Total: INR ${fmtInr(report.totalSettledAmountPaise)} (${report.totalSettlementCount})`
      ],
      headers: ['DateTime', 'Type', 'ReferenceOrUTR', 'Details', 'AmountINR', 'Status'],
      rows: combined
    };
  }

  if (section === 'daily' || section === 'weekly' || section === 'monthly') {
    const source =
      section === 'daily'
        ? report.dailyBusinessReport
        : section === 'weekly'
          ? report.weeklyBusinessReport
          : report.monthlyBusinessReport;
    return {
      section,
      title: `ABSPAY ${section.toUpperCase()} User Report - ${u.full_name}`,
      subtitle: baseSubtitle,
      metaLines: baseMeta,
      headers: ['Period', 'SuccessTxns', 'TotalTxns', 'RechargeVolINR', 'BillVolINR', 'TotalVolINR', 'CommINR'],
      rows: source.map((p) => [
        p.week_start ? `${p.period} (${p.week_start})` : p.period,
        String(p.success_count),
        String(p.txn_count),
        fmtInr(p.recharge_volume_paise),
        fmtInr(p.bill_volume_paise),
        fmtInr(p.volume_paise),
        fmtInr(p.commission_paise)
      ])
    };
  }

  if (section === 'security') {
    return {
      section,
      title: `ABSPAY User Login & Security Logs - ${u.full_name}`,
      subtitle: baseSubtitle,
      metaLines: [
        `Devices: ${report.loginActivity.devices.length} | Sessions: ${report.loginActivity.sessions.length} | Failed Logins: ${u.failed_login_attempts || 0}`
      ],
      headers: ['DateTime', 'EventType', 'ActionOrPlatform', 'IPAddress', 'SeverityOrStatus'],
      rows: [
        ...report.loginActivity.sessions.map((s) => [
          fmtDt(s.created_at),
          'SESSION',
          `${s.platform} - ${s.device_name || s.device_id || '-'}`,
          s.ip_address || '-',
          s.revoked_at ? `revoked (${s.revoke_reason || 'ended'})` : 'active'
        ]),
        ...report.loginActivity.securityLogs.map((l) => [
          fmtDt(l.created_at),
          'AUDIT',
          `${l.action} (${l.resource_type})`,
          l.ip_address || '-',
          l.severity
        ])
      ]
    };
  }

  // Default: 'ledger' (backward compatible columns)
  return {
    section: 'ledger',
    title: `ABSPAY User Financial Report - ${u.full_name}`,
    subtitle: baseSubtitle,
    metaLines: baseMeta,
    headers: ['DateTime', 'Reference', 'Category', 'CreditINR', 'DebitINR', 'OpeningINR', 'ClosingINR', 'Narration'],
    rows: report.walletLedger.map((r) => [
      fmtDt(r.created_at),
      r.ref_no,
      r.ledger_category,
      r.entry_type === 'credit' ? fmtInr(r.amount_paise) : '0.00',
      r.entry_type === 'debit' ? fmtInr(r.amount_paise) : '0.00',
      fmtInr(r.balance_before_paise),
      fmtInr(r.balance_after_paise),
      r.narration
    ])
  };
}

module.exports = {
  isValidUuid,
  listUsersForAdmin,
  buildUserDataReport,
  buildUserExportPayload
};
