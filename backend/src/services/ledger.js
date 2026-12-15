const { pool } = require('../db/pool');

async function computeCommissionPaise(client, { role, serviceType, operatorCode, amountPaise }) {
  const res = await client.query(
    `SELECT commission_mode, rate_value
     FROM commissions
     WHERE is_active = TRUE
       AND target_role = $1
       AND service_type = $2
       AND (operator_code = $3 OR operator_code = 'ALL')
       AND min_amount_paise <= $4
       AND max_amount_paise >= $4
     ORDER BY CASE WHEN operator_code = $3 THEN 0 ELSE 1 END
     LIMIT 1`,
    [role, serviceType, operatorCode || 'ALL', amountPaise]
  );
  if (res.rows.length === 0) return 0;
  const rule = res.rows[0];
  if (rule.commission_mode === 'flat') {
    return Math.round(Number(rule.rate_value) * 100);
  }
  return Math.round((amountPaise * Number(rule.rate_value)) / 100);
}

async function debitWalletAtomic(client, { userId, transactionId, amountPaise, narration }) {
  const userRes = await client.query(
    `SELECT wallet_balance_paise FROM customers WHERE id = $1 FOR UPDATE`,
    [userId]
  );
  if (userRes.rows.length === 0) {
    const err = new Error('Account not found');
    err.statusCode = 404;
    throw err;
  }

  const before = Number(userRes.rows[0].wallet_balance_paise);
  if (before < amountPaise) {
    const err = new Error('Insufficient wallet balance');
    err.statusCode = 402;
    throw err;
  }

  const after = before - amountPaise;
  await client.query(
    `UPDATE customers SET wallet_balance_paise = $1, updated_at = NOW() WHERE id = $2`,
    [after, userId]
  );

  await client.query(
    `INSERT INTO wallet_ledger
      (user_id, transaction_id, entry_type, amount_paise, balance_before_paise, balance_after_paise, narration)
     VALUES ($1, $2, 'debit', $3, $4, $5, $6)`,
    [userId, transactionId, amountPaise, before, after, narration]
  );

  return { balanceBeforePaise: before, balanceAfterPaise: after };
}

async function creditWalletAtomic(client, { userId, transactionId, amountPaise, narration }) {
  const userRes = await client.query(
    `SELECT wallet_balance_paise FROM customers WHERE id = $1 FOR UPDATE`,
    [userId]
  );
  if (userRes.rows.length === 0) {
    const err = new Error('Account not found');
    err.statusCode = 404;
    throw err;
  }

  const before = Number(userRes.rows[0].wallet_balance_paise);
  const after = before + amountPaise;

  await client.query(
    `UPDATE customers SET wallet_balance_paise = $1, updated_at = NOW() WHERE id = $2`,
    [after, userId]
  );

  await client.query(
    `INSERT INTO wallet_ledger
      (user_id, transaction_id, entry_type, amount_paise, balance_before_paise, balance_after_paise, narration)
     VALUES ($1, $2, 'credit', $3, $4, $5, $6)`,
    [userId, transactionId, amountPaise, before, after, narration]
  );

  return { balanceBeforePaise: before, balanceAfterPaise: after };
}

module.exports = { computeCommissionPaise, debitWalletAtomic, creditWalletAtomic };
