const crypto = require('crypto');
const express = require('express');
const { pool, withTransaction } = require('../db/pool');
const { requireMasterApiClient } = require('../middleware/auth');
const { computeCommissionPaise, debitWalletAtomic, creditWalletAtomic } = require('../services/ledger');
const { executeUpstreamRecharge, executeBbpsPayment } = require('../services/providers');

const router = express.Router();

router.use(requireMasterApiClient);

router.get('/status', (req, res) => {
  res.json({
    service: 'ABSPAY Master Recharge API',
    version: '1.0',
    requestId: req.requestId,
    clientName: req.apiClient.client_name,
    company: req.apiClient.company_name,
    sandboxEnabled: req.apiClient.sandbox_enabled,
    liveEnabled: req.apiClient.live_enabled,
    permissions: req.apiClient.permissions
  });
});

router.get('/wallet/balance', async (req, res) => {
  const userRes = await pool.query(
    'SELECT wallet_balance_paise FROM customers WHERE id = $1',
    [req.apiClient.owner_user_id]
  );
  const bal = Number(userRes.rows[0]?.wallet_balance_paise || 0);
  res.json({
    requestId: req.requestId,
    balancePaise: bal,
    balanceRupees: (bal / 100).toFixed(2)
  });
});

router.post('/recharge', async (req, res) => {
  try {
    const { serviceType = 'prepaid', subscriberNumber, operatorCode, circleCode = 'IN', amountRupees, sandbox = false } = req.body || {};
    const idempotencyKey = req.headers['idempotency-key'];
    if (!idempotencyKey || !subscriberNumber || !operatorCode || !amountRupees) {
      return res.status(400).json({ error: 'Idempotency-Key, subscriberNumber, operatorCode, and amountRupees are required.', requestId: req.requestId });
    }

    const useSandbox = Boolean(sandbox);
    if (useSandbox && !req.apiClient.sandbox_enabled) {
      return res.status(403).json({ error: 'Sandbox access disabled for this API client', requestId: req.requestId });
    }
    if (!useSandbox && !req.apiClient.live_enabled) {
      return res.status(403).json({ error: 'Live API access is pending Admin approval', requestId: req.requestId });
    }

    const existing = await pool.query('SELECT * FROM transactions WHERE idempotency_key = $1', [idempotencyKey]);
    if (existing.rows.length > 0) {
      return res.json({ duplicate: true, requestId: req.requestId, transaction: existing.rows[0] });
    }

    const amountPaise = Math.round(Number(amountRupees) * 100);
    const referenceId = `MAPI${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const txn = await withTransaction(async (client) => {
      const commissionPaise = await computeCommissionPaise(client, {
        role: 'api_client',
        serviceType: serviceType === 'dth' ? 'dth_recharge' : 'mobile_recharge',
        operatorCode,
        amountPaise
      });
      const netAmountPaise = Math.max(0, amountPaise - commissionPaise);

      const ins = await client.query(
        `INSERT INTO transactions
          (reference_id, idempotency_key, user_id, actor_role, api_client_id, txn_type, amount_paise, commission_paise, net_amount_paise, status, metadata)
         VALUES ($1, $2, $3, 'company_admin', $4, $5, $6, $7, $8, 'processing', $9::jsonb)
         RETURNING *`,
        [
          referenceId,
          idempotencyKey,
          req.apiClient.owner_user_id,
          req.apiClient.id,
          serviceType === 'dth' ? 'dth_recharge' : 'mobile_recharge',
          amountPaise,
          commissionPaise,
          netAmountPaise,
          JSON.stringify({ subscriberNumber, operatorCode, circleCode, sandbox: useSandbox })
        ]
      );

      if (!useSandbox) {
        await debitWalletAtomic(client, {
          userId: req.apiClient.owner_user_id,
          transactionId: ins.rows[0].id,
          amountPaise: netAmountPaise,
          narration: `Master API Recharge ${subscriberNumber} [${referenceId}]`
        });
      }

      await client.query(
        `INSERT INTO recharge_records (transaction_id, service_type, subscriber_number, operator_code, circle_code)
         VALUES ($1, $2, $3, $4, $5)`,
        [ins.rows[0].id, serviceType, subscriberNumber, operatorCode, circleCode]
      );
      return ins.rows[0];
    });

    try {
      const providerRes = await executeUpstreamRecharge({
        serviceType,
        subscriberNumber,
        operatorCode,
        circleCode,
        amountPaise,
        referenceId,
        sandbox: useSandbox
      });

      const finalTxn = await withTransaction(async (client) => {
        if (!useSandbox && providerRes.status === 'failed') {
          await creditWalletAtomic(client, {
            userId: req.apiClient.owner_user_id,
            transactionId: txn.id,
            amountPaise: Number(txn.net_amount_paise),
            narration: `Master API auto-refund ${referenceId}`
          });
        }
        const upd = await client.query(
          `UPDATE transactions SET status = $1, provider_code = $2, provider_txn_id = $3, operator_ref = $4,
           verified_at = CASE WHEN $1 = 'success' THEN NOW() ELSE NULL END, updated_at = NOW()
           WHERE id = $5 RETURNING *`,
          [providerRes.status, providerRes.providerCode, providerRes.providerTxnId, providerRes.operatorRef, txn.id]
        );
        return upd.rows[0];
      });

      res.json({ success: true, requestId: req.requestId, transaction: finalTxn });
    } catch (err) {
      if (!useSandbox) {
        await withTransaction(async (client) => {
          await creditWalletAtomic(client, {
            userId: req.apiClient.owner_user_id,
            transactionId: txn.id,
            amountPaise: Number(txn.net_amount_paise),
            narration: `Master API reversal ${referenceId}`
          });
          await client.query(
            `UPDATE transactions SET status = 'failed', failure_reason = $1, updated_at = NOW() WHERE id = $2`,
            [err.message, txn.id]
          );
        });
      }
      res.status(err.statusCode || 502).json({ error: err.message, requestId: req.requestId });
    }
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message, requestId: req.requestId });
  }
});

router.post('/bills/pay', async (req, res) => {
  try {
    const { category, billerId, consumerNumber, amountRupees, bbpsRefId } = req.body || {};
    const idempotencyKey = req.headers['idempotency-key'];
    if (!idempotencyKey || !category || !billerId || !consumerNumber || !amountRupees) {
      return res.status(400).json({ error: 'Missing required fields or Idempotency-Key', requestId: req.requestId });
    }
    if (!req.apiClient.live_enabled) {
      return res.status(403).json({ error: 'Live BBPS API access requires Admin approval', requestId: req.requestId });
    }
    const amountPaise = Math.round(Number(amountRupees) * 100);
    const referenceId = `MBIL${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const bbpsRes = await executeBbpsPayment({ category, billerId, consumerNumber, amountPaise, referenceId, bbpsRefId });
    res.json({ success: true, requestId: req.requestId, referenceId, bbps: bbpsRes });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message, requestId: req.requestId });
  }
});

router.get('/transactions/:referenceId', async (req, res) => {
  const txn = await pool.query(
    `SELECT reference_id, txn_type, amount_paise, commission_paise, net_amount_paise, status, operator_ref, provider_txn_id, created_at, verified_at
     FROM transactions WHERE reference_id = $1 AND api_client_id = $2`,
    [req.params.referenceId, req.apiClient.id]
  );
  if (txn.rows.length === 0) {
    return res.status(404).json({ error: 'Transaction not found', requestId: req.requestId });
  }
  res.json({ requestId: req.requestId, transaction: txn.rows[0] });
});

module.exports = router;
