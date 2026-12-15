const { pool } = require('../db/pool');

function mapRechargeServiceCode(serviceType) {
  if (serviceType === 'dth') return 'dth';
  if (serviceType === 'postpaid') return 'mobile_postpaid';
  return 'mobile_prepaid';
}

async function getAvailableServicesForUser(userId, { b2bOnly = false } = {}) {
  const [svcRes, opRes, userPermRes] = await Promise.all([
    pool.query(
      `SELECT sc.*, ps.is_active AS provider_active, ps.provider_name
       FROM service_configs sc
       LEFT JOIN provider_settings ps ON ps.provider_code = sc.provider_code
       ORDER BY sc.category DESC, sc.display_name ASC`
    ),
    pool.query(
      `SELECT * FROM operator_configs WHERE is_enabled = TRUE ORDER BY service_code, operator_name`
    ),
    userId
      ? pool.query(`SELECT * FROM user_service_permissions WHERE user_id = $1`, [userId])
      : Promise.resolve({ rows: [] })
  ]);

  const userPermsByService = new Map(userPermRes.rows.map((r) => [r.service_code, r]));
  const opsByService = new Map();
  for (const op of opRes.rows) {
    if (!opsByService.has(op.service_code)) opsByService.set(op.service_code, []);
    opsByService.get(op.service_code).push(op);
  }

  const available = [];
  for (const svc of svcRes.rows) {
    if (!svc.is_enabled || svc.maintenance_mode) continue;
    if (b2bOnly && !svc.b2b_api_enabled) continue;
    if (!svc.provider_active) continue;

    const uPerm = userPermsByService.get(svc.service_code);
    if (uPerm && uPerm.is_enabled === false) continue;

    const ops = opsByService.get(svc.service_code) || [];
    if (svc.category === 'recharge' && ops.length === 0) continue;

    available.push({
      serviceCode: svc.service_code,
      displayName: svc.display_name,
      category: svc.category,
      providerCode: svc.provider_code,
      providerName: svc.provider_name || svc.provider_code,
      billFetchSupported: Boolean(svc.bill_fetch_supported),
      b2bApiEnabled: Boolean(svc.b2b_api_enabled),
      minAmountPaise: Number(uPerm?.custom_min_amount_paise ?? svc.min_amount_paise),
      maxAmountPaise: Number(uPerm?.custom_max_amount_paise ?? svc.max_amount_paise),
      dailyLimitPaise: Number(uPerm?.custom_daily_limit_paise ?? svc.daily_limit_paise),
      operators: ops.map((o) => ({
        operatorCode: o.operator_code,
        operatorName: o.operator_name,
        minAmountPaise: Number(o.min_amount_paise),
        maxAmountPaise: Number(o.max_amount_paise)
      }))
    });
  }

  return available;
}

async function assertServiceExecutionAllowed(dbOrClient, {
  userId,
  serviceCode,
  operatorCode = null,
  amountPaise,
  isB2bApi = false,
  allowSandbox = false
}) {
  const svcRes = await dbOrClient.query(
    `SELECT sc.*, ps.is_active AS provider_active, ps.provider_name
     FROM service_configs sc
     LEFT JOIN provider_settings ps ON ps.provider_code = sc.provider_code
     WHERE sc.service_code = $1 LIMIT 1`,
    [serviceCode]
  );

  if (svcRes.rows.length === 0) {
    throw Object.assign(new Error(`Unsupported service: ${serviceCode}`), { statusCode: 400 });
  }
  const svc = svcRes.rows[0];

  if (!svc.is_enabled) {
    throw Object.assign(new Error(`${svc.display_name} is currently disabled by Admin.`), { statusCode: 403 });
  }
  if (svc.maintenance_mode) {
    throw Object.assign(new Error(`${svc.display_name} is under scheduled maintenance.`), { statusCode: 503 });
  }
  if (isB2bApi && !svc.b2b_api_enabled) {
    throw Object.assign(new Error(`${svc.display_name} is disabled for B2B API access.`), { statusCode: 403 });
  }
  if (!allowSandbox && !svc.provider_active) {
    throw Object.assign(new Error(`Active authorized provider is not enabled for ${svc.display_name}.`), { statusCode: 503 });
  }

  // Operator check
  let opRow = null;
  if (operatorCode) {
    const opRes = await dbOrClient.query(
      `SELECT * FROM operator_configs WHERE operator_code = $1 AND service_code = $2 LIMIT 1`,
      [operatorCode, serviceCode]
    );
    if (opRes.rows.length > 0) {
      opRow = opRes.rows[0];
      if (!opRow.is_enabled) {
        throw Object.assign(new Error(`Operator ${opRow.operator_name} is currently disabled by Admin.`), { statusCode: 403 });
      }
    } else if (svc.category === 'recharge') {
      throw Object.assign(new Error(`Operator ${operatorCode} is not configured for ${svc.display_name}.`), { statusCode: 400 });
    }
  }

  // User-wise access & limits
  const [userRes, uPermRes, todaySumRes] = await Promise.all([
    dbOrClient.query(`SELECT daily_txn_limit_paise, per_txn_limit_paise, is_active FROM customers WHERE id = $1`, [userId]),
    dbOrClient.query(`SELECT * FROM user_service_permissions WHERE user_id = $1 AND service_code = $2`, [userId, serviceCode]),
    dbOrClient.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS spent_today
       FROM transactions
       WHERE user_id = $1
         AND txn_type IN ('mobile_recharge', 'dth_recharge', 'bill_payment')
         AND status IN ('initiated', 'pending', 'processing', 'success')
         AND created_at >= CURRENT_DATE`,
      [userId]
    )
  ]);

  if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
    throw Object.assign(new Error('Account is suspended or inactive.'), { statusCode: 403 });
  }
  const userLimits = userRes.rows[0];
  const uPerm = uPermRes.rows[0];
  if (uPerm && uPerm.is_enabled === false) {
    throw Object.assign(new Error(`${svc.display_name} access has been restricted on your account.`), { statusCode: 403 });
  }

  if (amountPaise != null) {
    const minPaise = Math.max(
      Number(uPerm?.custom_min_amount_paise ?? svc.min_amount_paise),
      Number(opRow?.min_amount_paise ?? 0)
    );
    const maxPaise = Math.min(
      Number(uPerm?.custom_max_amount_paise ?? svc.max_amount_paise),
      Number(opRow?.max_amount_paise ?? Number.MAX_SAFE_INTEGER),
      Number(userLimits.per_txn_limit_paise || Number.MAX_SAFE_INTEGER)
    );

    if (amountPaise < minPaise || amountPaise > maxPaise) {
      throw Object.assign(
        new Error(`Amount must be between ₹${(minPaise / 100).toFixed(2)} and ₹${(maxPaise / 100).toFixed(2)} for ${svc.display_name}.`),
        { statusCode: 400 }
      );
    }

    const effectiveDailyLimit = Math.min(
      Number(uPerm?.custom_daily_limit_paise ?? svc.daily_limit_paise),
      Number(userLimits.daily_txn_limit_paise || Number.MAX_SAFE_INTEGER)
    );
    const spentToday = Number(todaySumRes.rows[0].spent_today || 0);
    if (spentToday + amountPaise > effectiveDailyLimit) {
      throw Object.assign(
        new Error(`Daily transaction limit (₹${(effectiveDailyLimit / 100).toFixed(2)}) exceeded.`),
        { statusCode: 403 }
      );
    }
  }

  return svc;
}

module.exports = {
  mapRechargeServiceCode,
  getAvailableServicesForUser,
  assertServiceExecutionAllowed
};
