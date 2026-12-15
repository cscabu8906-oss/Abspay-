async function resolveCommissionRule(client, { userId, role, serviceType, operatorCode, amountPaise }) {
  // 1. User-specific commission override takes precedence (respecting optional effective_from/effective_to)
  if (userId) {
    const userRuleRes = await client.query(
      `SELECT commission_mode, rate_value, COALESCE(parent_share_percent, 0) AS parent_share_percent
       FROM user_commission_overrides
       WHERE is_active = TRUE
         AND user_id = $1
         AND service_type = $2
         AND (operator_code = $3 OR operator_code = 'ALL')
         AND (effective_from IS NULL OR effective_from <= NOW())
         AND (effective_to IS NULL OR effective_to >= NOW())
       ORDER BY CASE WHEN operator_code = $3 THEN 0 ELSE 1 END
       LIMIT 1`,
      [userId, serviceType, operatorCode || 'ALL']
    );
    if (userRuleRes.rows.length > 0) {
      const rule = userRuleRes.rows[0];
      const commissionPaise = rule.commission_mode === 'flat'
        ? Math.round(Number(rule.rate_value) * 100)
        : Math.round((amountPaise * Number(rule.rate_value)) / 100);
      return {
        commissionPaise: Math.max(0, commissionPaise),
        commissionMode: rule.commission_mode,
        rateValue: Number(rule.rate_value),
        parentSharePercent: Number(rule.parent_share_percent || 0),
        source: 'user_override'
      };
    }
  }

  // 2. Role-level rule fallback -> 'global' fallback
  const targetRole = role === 'company_admin' ? 'company' : role;
  const res = await client.query(
    `SELECT target_role, commission_mode, rate_value, COALESCE(surcharge_value, 0) AS surcharge_value,
            COALESCE(distributor_share_percent, 0) AS distributor_share_percent,
            COALESCE(super_distributor_share_percent, 0) AS super_distributor_share_percent
     FROM commissions
     WHERE is_active = TRUE
       AND (target_role = $1 OR ($1 = 'company' AND target_role = 'api_client') OR ($1 = 'sub_api_partner' AND target_role = 'api_client') OR target_role = 'global')
       AND service_type = $2
       AND (operator_code = $3 OR operator_code = 'ALL')
       AND min_amount_paise <= $4
       AND max_amount_paise >= $4
       AND (effective_from IS NULL OR effective_from <= NOW())
       AND (effective_to IS NULL OR effective_to >= NOW())
     ORDER BY CASE WHEN target_role = $1 THEN 0 WHEN target_role = 'global' THEN 2 ELSE 1 END,
              CASE WHEN operator_code = $3 THEN 0 ELSE 1 END,
              created_at DESC
     LIMIT 1`,
    [targetRole, serviceType, operatorCode || 'ALL', amountPaise]
  );
  if (res.rows.length === 0) {
    return {
      commissionPaise: 0,
      surchargePaise: 0,
      commissionMode: 'percent',
      rateValue: 0,
      distributorSharePaise: 0,
      superDistributorSharePaise: 0,
      source: 'none'
    };
  }
  const rule = res.rows[0];
  const commissionPaise = rule.commission_mode === 'flat'
    ? Math.round(Number(rule.rate_value) * 100)
    : Math.round((amountPaise * Number(rule.rate_value)) / 100);
  const surchargePaise = rule.commission_mode === 'flat'
    ? Math.round(Number(rule.surcharge_value || 0) * 100)
    : Math.round((amountPaise * Number(rule.surcharge_value || 0)) / 100);
  const distributorSharePaise = Math.round((amountPaise * Number(rule.distributor_share_percent || 0)) / 100);
  const superDistributorSharePaise = Math.round((amountPaise * Number(rule.super_distributor_share_percent || 0)) / 100);
  return {
    commissionPaise: Math.max(0, commissionPaise),
    surchargePaise: Math.max(0, surchargePaise),
    commissionMode: rule.commission_mode,
    rateValue: Number(rule.rate_value),
    distributorSharePaise: Math.max(0, distributorSharePaise),
    superDistributorSharePaise: Math.max(0, superDistributorSharePaise),
    source: rule.target_role === 'global' ? 'global_rule' : 'role_rule'
  };
}

async function computeCommissionPaise(client, args) {
  const { commissionPaise } = await resolveCommissionRule(client, args);
  return commissionPaise;
}

async function previewCommissionCalculation(client, { userId = null, role = 'retailer', serviceType, operatorCode = 'ALL', amountRupees }) {
  const amountPaise = Math.max(0, Math.round(Number(amountRupees || 0) * 100));
  let resolvedRole = role;
  if (userId && !role) {
    const u = await client.query(`SELECT role FROM customers WHERE id = $1 LIMIT 1`, [userId]);
    resolvedRole = u.rows[0]?.role || 'retailer';
  }
  const resolved = await resolveCommissionRule(client, {
    userId,
    role: resolvedRole,
    serviceType,
    operatorCode: String(operatorCode || 'ALL').toUpperCase(),
    amountPaise
  });
  return {
    amountPaise,
    amountRupees: Number((amountPaise / 100).toFixed(2)),
    ...resolved,
    commissionRupees: Number((resolved.commissionPaise / 100).toFixed(2)),
    surchargeRupees: Number(((resolved.surchargePaise || 0) / 100).toFixed(2)),
    distributorShareRupees: Number(((resolved.distributorSharePaise || 0) / 100).toFixed(2)),
    superDistributorShareRupees: Number(((resolved.superDistributorSharePaise || 0) / 100).toFixed(2)),
    netPayableRupees: Number(((amountPaise - resolved.commissionPaise + (resolved.surchargePaise || 0)) / 100).toFixed(2))
  };
}

async function debitWalletAtomic(client, {
  userId,
  transactionId = null,
  amountPaise,
  narration,
  ledgerCategory = 'recharge_debit',
  referenceNumber = null,
  status = 'success',
  auditReason = null,
  createdBy = null
}) {
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    throw Object.assign(new Error('Debit amount must be greater than zero.'), { statusCode: 400 });
  }
  const userRes = await client.query(
    `SELECT wallet_balance_paise FROM customers WHERE id = $1 FOR UPDATE`,
    [userId]
  );
  if (userRes.rows.length === 0) {
    throw Object.assign(new Error('Account not found'), { statusCode: 404 });
  }

  const before = Number(userRes.rows[0].wallet_balance_paise);
  if (before < amountPaise) {
    throw Object.assign(new Error('Insufficient wallet balance'), { statusCode: 402 });
  }

  const after = before - amountPaise;
  await client.query(
    `UPDATE customers SET wallet_balance_paise = $1, updated_at = NOW() WHERE id = $2`,
    [after, userId]
  );

  const ins = await client.query(
    `INSERT INTO wallet_ledger
      (user_id, transaction_id, entry_type, ledger_category, amount_paise, balance_before_paise, balance_after_paise, narration, reference_number, status, audit_reason, created_by)
     VALUES ($1, $2, 'debit', $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [userId, transactionId, ledgerCategory, amountPaise, before, after, narration, referenceNumber, status, auditReason, createdBy]
  );

  return { balanceBeforePaise: before, balanceAfterPaise: after, ledgerEntry: ins.rows[0] };
}

async function creditWalletAtomic(client, {
  userId,
  transactionId = null,
  amountPaise,
  narration,
  ledgerCategory = 'wallet_deposit',
  referenceNumber = null,
  status = 'success',
  auditReason = null,
  createdBy = null
}) {
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    throw Object.assign(new Error('Credit amount must be greater than zero.'), { statusCode: 400 });
  }
  const userRes = await client.query(
    `SELECT wallet_balance_paise FROM customers WHERE id = $1 FOR UPDATE`,
    [userId]
  );
  if (userRes.rows.length === 0) {
    throw Object.assign(new Error('Account not found'), { statusCode: 404 });
  }

  const before = Number(userRes.rows[0].wallet_balance_paise);
  const after = before + amountPaise;

  await client.query(
    `UPDATE customers SET wallet_balance_paise = $1, updated_at = NOW() WHERE id = $2`,
    [after, userId]
  );

  const ins = await client.query(
    `INSERT INTO wallet_ledger
      (user_id, transaction_id, entry_type, ledger_category, amount_paise, balance_before_paise, balance_after_paise, narration, reference_number, status, audit_reason, created_by)
     VALUES ($1, $2, 'credit', $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [userId, transactionId, ledgerCategory, amountPaise, before, after, narration, referenceNumber, status, auditReason, createdBy]
  );

  return { balanceBeforePaise: before, balanceAfterPaise: after, ledgerEntry: ins.rows[0] };
}

/**
 * Duplicate-proof commission credit executed ONLY after a verified successful transaction.
 * Uses UNIQUE(source_transaction_id, recipient_user_id) in commission_payouts to block duplicate credits.
 */
async function awardCommissionIfVerifiedSuccess(client, txn, { serviceType, operatorCode }) {
  if (!txn || txn.status !== 'success') {
    return { credited: false, commissionPaise: 0 };
  }

  const roleForRule = txn.api_client_id ? 'api_client' : txn.actor_role;
  const resolved = await resolveCommissionRule(client, {
    userId: txn.user_id,
    role: roleForRule,
    serviceType: serviceType || txn.service_code || txn.txn_type,
    operatorCode: operatorCode || 'ALL',
    amountPaise: Number(txn.amount_paise)
  });

  if (resolved.commissionPaise <= 0) {
    return { credited: false, commissionPaise: 0 };
  }

  const commRef = `COMM_${txn.reference_id}`;
  const insPayout = await client.query(
    `INSERT INTO commission_payouts
      (source_transaction_id, recipient_user_id, reference_id, service_type, operator_code, commission_mode, rate_value, commission_paise)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (source_transaction_id, recipient_user_id) DO NOTHING
     RETURNING *`,
    [
      txn.id,
      txn.user_id,
      commRef,
      serviceType || txn.service_code || txn.txn_type,
      operatorCode || 'ALL',
      resolved.commissionMode,
      resolved.rateValue,
      resolved.commissionPaise
    ]
  );

  // If already awarded for this transaction, never credit twice
  if (insPayout.rows.length === 0) {
    return { credited: false, duplicateBlocked: true, commissionPaise: 0 };
  }

  const creditRes = await creditWalletAtomic(client, {
    userId: txn.user_id,
    transactionId: txn.id,
    amountPaise: resolved.commissionPaise,
    narration: `Commission Credit (${resolved.rateValue}${resolved.commissionMode === 'percent' ? '%' : ' flat'}) for ${txn.reference_id}`,
    ledgerCategory: 'commission_credit',
    referenceNumber: commRef,
    status: 'success'
  });

  await client.query(
    `UPDATE commission_payouts SET ledger_entry_id = $1 WHERE id = $2`,
    [creditRes.ledgerEntry.id, insPayout.rows[0].id]
  );

  await client.query(
    `UPDATE transactions SET commission_paise = $1, updated_at = NOW() WHERE id = $2`,
    [resolved.commissionPaise, txn.id]
  );

  return {
    credited: true,
    commissionPaise: resolved.commissionPaise,
    payout: insPayout.rows[0]
  };
}

module.exports = {
  resolveCommissionRule,
  computeCommissionPaise,
  previewCommissionCalculation,
  debitWalletAtomic,
  creditWalletAtomic,
  awardCommissionIfVerifiedSuccess
};
