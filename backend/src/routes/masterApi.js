const crypto = require('crypto');
const express = require('express');
const { pool, withTransaction } = require('../db/pool');
const { requireMasterApiClient } = require('../middleware/auth');
const { debitWalletAtomic, creditWalletAtomic, awardCommissionIfVerifiedSuccess } = require('../services/ledger');
const { mapRechargeServiceCode, assertServiceExecutionAllowed } = require('../services/serviceGate');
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

    const existing = await pool.query(
      'SELECT * FROM transactions WHERE idempotency_key = $1 AND api_client_id = $2',
      [idempotencyKey, req.apiClient.id]
    );
    if (existing.rows.length > 0) {
      return res.json({ duplicate: true, requestId: req.requestId, transaction: existing.rows[0] });
    }

    const amountPaise = Math.round(Number(amountRupees) * 100);
    const serviceCode = mapRechargeServiceCode(serviceType);
    const allowedServices = Array.isArray(req.apiClient.allowed_services) ? req.apiClient.allowed_services : null;
    if (allowedServices && allowedServices.length > 0 && !allowedServices.includes(serviceCode)) {
      return res.status(403).json({ error: `Service '${serviceCode}' is not enabled for this Sub API Partner.`, requestId: req.requestId });
    }
    const cleanOperator = String(operatorCode).trim().toUpperCase();
    const referenceId = `MAPI${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const txn = await withTransaction(async (client) => {
      await assertServiceExecutionAllowed(client, {
        userId: req.apiClient.owner_user_id,
        serviceCode,
        operatorCode: cleanOperator,
        amountPaise,
        isB2bApi: true,
        allowSandbox: useSandbox
      });

      const ins = await client.query(
        `INSERT INTO transactions
          (reference_id, idempotency_key, user_id, actor_role, api_client_id, txn_type, service_code, amount_paise, commission_paise, net_amount_paise, status, metadata)
         VALUES ($1, $2, $3, 'company', $4, $5, $6, $7, 0, $7, 'processing', $8::jsonb)
         RETURNING *`,
        [
          referenceId,
          idempotencyKey,
          req.apiClient.owner_user_id,
          req.apiClient.id,
          serviceType === 'dth' ? 'dth_recharge' : 'mobile_recharge',
          serviceCode,
          amountPaise,
          JSON.stringify({ subscriberNumber, operatorCode: cleanOperator, circleCode, sandbox: useSandbox })
        ]
      );

      if (!useSandbox) {
        await debitWalletAtomic(client, {
          userId: req.apiClient.owner_user_id,
          transactionId: ins.rows[0].id,
          amountPaise,
          narration: `Master API Recharge ${subscriberNumber} [${referenceId}]`,
          ledgerCategory: 'recharge_debit',
          referenceNumber: referenceId,
          status: 'processing'
        });
      }

      await client.query(
        `INSERT INTO recharge_records (transaction_id, service_type, subscriber_number, operator_code, circle_code)
         VALUES ($1, $2, $3, $4, $5)`,
        [ins.rows[0].id, serviceType, subscriberNumber, cleanOperator, circleCode]
      );
      return ins.rows[0];
    });

    try {
      const providerRes = await executeUpstreamRecharge({
        serviceType,
        subscriberNumber,
        operatorCode: cleanOperator,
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
            amountPaise,
            narration: `Master API auto-refund ${referenceId}`,
            ledgerCategory: 'refund_credit',
            referenceNumber: `RFD_${referenceId}`,
            status: 'success'
          });
        }
        const upd = await client.query(
          `UPDATE transactions SET status = $1, provider_code = $2, provider_txn_id = $3, operator_ref = $4,
           provider_charge_paise = $5,
           verified_at = CASE WHEN $1 = 'success' THEN NOW() ELSE NULL END, updated_at = NOW()
           WHERE id = $6 RETURNING *`,
          [providerRes.status, providerRes.providerCode, providerRes.providerTxnId, providerRes.operatorRef, providerRes.providerChargePaise || 0, txn.id]
        );
        let updatedRow = upd.rows[0];
        if (!useSandbox && updatedRow.status === 'success') {
          const comm = await awardCommissionIfVerifiedSuccess(client, updatedRow, {
            serviceType: serviceCode,
            operatorCode: cleanOperator
          });
          if (comm.commissionPaise > 0) updatedRow = { ...updatedRow, commission_paise: comm.commissionPaise };
        }
        return updatedRow;
      });

      res.json({ success: true, requestId: req.requestId, transaction: finalTxn });
    } catch (err) {
      if (!useSandbox) {
        await withTransaction(async (client) => {
          await creditWalletAtomic(client, {
            userId: req.apiClient.owner_user_id,
            transactionId: txn.id,
            amountPaise,
            narration: `Master API reversal ${referenceId}`,
            ledgerCategory: 'reversal',
            referenceNumber: `REV_${referenceId}`,
            status: 'success'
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
    const { category, billerId, billerName, consumerNumber, amountRupees, bbpsRefId } = req.body || {};
    const idempotencyKey = req.headers['idempotency-key'];
    const cleanCategory = String(category || '').trim().toLowerCase();
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!idempotencyKey || !cleanCategory || !billerId || !consumerNumber || !Number.isFinite(amountPaise) || amountPaise <= 0) {
      return res.status(400).json({ error: 'Missing required fields or Idempotency-Key', requestId: req.requestId });
    }
    if (!req.apiClient.live_enabled) {
      return res.status(403).json({ error: 'Live BBPS API access requires Admin approval', requestId: req.requestId });
    }
    const allowedServices = Array.isArray(req.apiClient.allowed_services) ? req.apiClient.allowed_services : null;
    if (allowedServices && allowedServices.length > 0 && !allowedServices.includes(cleanCategory)) {
      return res.status(403).json({ error: `Service '${cleanCategory}' is not enabled for this Sub API Partner.`, requestId: req.requestId });
    }

    const existing = await pool.query(
      'SELECT * FROM transactions WHERE idempotency_key = $1 AND api_client_id = $2',
      [idempotencyKey, req.apiClient.id]
    );
    if (existing.rows.length > 0) {
      return res.json({ duplicate: true, requestId: req.requestId, transaction: existing.rows[0] });
    }

    const referenceId = `MBIL${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const txn = await withTransaction(async (client) => {
      await assertServiceExecutionAllowed(client, {
        userId: req.apiClient.owner_user_id,
        serviceCode: cleanCategory,
        amountPaise,
        isB2bApi: true
      });
      const ins = await client.query(
        `INSERT INTO transactions
          (reference_id, idempotency_key, user_id, actor_role, api_client_id, txn_type, service_code, amount_paise, commission_paise, net_amount_paise, status, metadata)
         VALUES ($1, $2, $3, 'company', $4, 'bill_payment', $5, $6, 0, $6, 'processing', $7::jsonb)
         RETURNING *`,
        [referenceId, idempotencyKey, req.apiClient.owner_user_id, req.apiClient.id, cleanCategory, amountPaise, JSON.stringify({ category: cleanCategory, billerId, consumerNumber })]
      );
      await debitWalletAtomic(client, {
        userId: req.apiClient.owner_user_id,
        transactionId: ins.rows[0].id,
        amountPaise,
        narration: `Master API BBPS ${cleanCategory} (${consumerNumber}) [${referenceId}]`,
        ledgerCategory: 'bill_payment_debit',
        referenceNumber: referenceId,
        status: 'processing'
      });
      await client.query(
        `INSERT INTO bill_payment_records (transaction_id, category, biller_id, biller_name, consumer_number, bbps_ref_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [ins.rows[0].id, cleanCategory, billerId, billerName || billerId, consumerNumber, bbpsRefId || null]
      );
      return ins.rows[0];
    });

    try {
      const bbpsRes = await executeBbpsPayment({ category: cleanCategory, billerId, consumerNumber, amountPaise, referenceId, bbpsRefId });
      const finalTxn = await withTransaction(async (client) => {
        if (bbpsRes.status === 'failed') {
          await creditWalletAtomic(client, {
            userId: req.apiClient.owner_user_id,
            transactionId: txn.id,
            amountPaise,
            narration: `Master API BBPS auto-refund ${referenceId}`,
            ledgerCategory: 'refund_credit',
            referenceNumber: `RFD_${referenceId}`,
            status: 'success'
          });
        }
        const upd = await client.query(
          `UPDATE transactions SET status = $1, provider_code = $2, provider_txn_id = $3, operator_ref = $4,
           provider_charge_paise = $5,
           verified_at = CASE WHEN $1 = 'success' THEN NOW() ELSE NULL END, updated_at = NOW()
           WHERE id = $6 RETURNING *`,
          [bbpsRes.status, bbpsRes.providerCode, bbpsRes.providerTxnId, bbpsRes.operatorRef, bbpsRes.providerChargePaise || 0, txn.id]
        );
        let row = upd.rows[0];
        if (row.status === 'success') {
          const comm = await awardCommissionIfVerifiedSuccess(client, row, {
            serviceType: cleanCategory,
            operatorCode: billerId
          });
          if (comm.commissionPaise > 0) row = { ...row, commission_paise: comm.commissionPaise };
        }
        return row;
      });
      res.json({ success: true, requestId: req.requestId, transaction: finalTxn });
    } catch (err) {
      await withTransaction(async (client) => {
        await creditWalletAtomic(client, {
          userId: req.apiClient.owner_user_id,
          transactionId: txn.id,
          amountPaise,
          narration: `Master API BBPS reversal ${referenceId}`,
          ledgerCategory: 'reversal',
          referenceNumber: `REV_${referenceId}`,
          status: 'success'
        });
        await client.query(
          `UPDATE transactions SET status = 'failed', failure_reason = $1, updated_at = NOW() WHERE id = $2`,
          [err.message, txn.id]
        );
      });
      res.status(err.statusCode || 502).json({ error: err.message, requestId: req.requestId });
    }
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message, requestId: req.requestId });
  }
});

router.get('/transactions/:referenceId', async (req, res) => {
  const txn = await pool.query(
    `SELECT reference_id, txn_type, service_code, amount_paise, commission_paise, net_amount_paise, status, operator_ref, provider_txn_id, created_at, verified_at
     FROM transactions WHERE reference_id = $1 AND api_client_id = $2`,
    [req.params.referenceId, req.apiClient.id]
  );
  if (txn.rows.length === 0) {
    return res.status(404).json({ error: 'Transaction not found', requestId: req.requestId });
  }
  res.json({ requestId: req.requestId, transaction: txn.rows[0] });
});

module.exports = router;
