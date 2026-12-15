const crypto = require('crypto');
const express = require('express');
const { pool, withTransaction } = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { computeCommissionPaise, debitWalletAtomic, creditWalletAtomic } = require('../services/ledger');
const {
  executeUpstreamRecharge,
  fetchBbpsBill,
  executeBbpsPayment,
  createPaymentGatewayOrder,
  verifyGatewayPaymentSignature,
  verifyGatewayWebhookSignature
} = require('../services/providers');
const { sendNotification } = require('../services/fcm');
const { broadcastEvent } = require('../services/websocket');

const router = express.Router();

const OPERATORS_CATALOG = {
  mobile: [
    { code: 'JIO', name: 'Reliance Jio', serviceType: 'prepaid' },
    { code: 'AIRTEL', name: 'Airtel', serviceType: 'prepaid' },
    { code: 'VI', name: 'Vodafone Idea (Vi)', serviceType: 'prepaid' },
    { code: 'BSNL', name: 'BSNL TopUp', serviceType: 'prepaid' }
  ],
  dth: [
    { code: 'TATASKY', name: 'Tata Play', serviceType: 'dth' },
    { code: 'AIRTELDTH', name: 'Airtel Digital TV', serviceType: 'dth' },
    { code: 'DISHTV', name: 'Dish TV', serviceType: 'dth' },
    { code: 'SUNDIRECT', name: 'Sun Direct', serviceType: 'dth' },
    { code: 'D2H', name: 'Videocon D2H', serviceType: 'dth' }
  ],
  bbpsCategories: [
    { code: 'electricity', name: 'Electricity Bill' },
    { code: 'gas', name: 'Piped Gas / Cylinder' },
    { code: 'water', name: 'Water Bill' },
    { code: 'broadband', name: 'Broadband / Fiber' },
    { code: 'fastag', name: 'FASTag Recharge' },
    { code: 'insurance', name: 'Insurance Premium' },
    { code: 'loan', name: 'Loan EMI Repayment' }
  ]
};

router.get('/operators', (_req, res) => {
  res.json(OPERATORS_CATALOG);
});

async function handleRechargeTransaction({ user, serviceType, subscriberNumber, operatorCode, circleCode, amountRupees, planId, idempotencyKey }) {
  const amountPaise = Math.round(Number(amountRupees) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise < 1000) {
    throw Object.assign(new Error('Minimum recharge amount is ₹10.00'), { statusCode: 400 });
  }
  if (!idempotencyKey) {
    throw Object.assign(new Error('Idempotency-Key header is required'), { statusCode: 400 });
  }

  // Idempotency check
  const existing = await pool.query('SELECT * FROM transactions WHERE idempotency_key = $1', [idempotencyKey]);
  if (existing.rows.length > 0) {
    return { duplicate: true, transaction: existing.rows[0] };
  }

  const referenceId = `ABS${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const txnType = serviceType === 'dth' ? 'dth_recharge' : 'mobile_recharge';

  // Phase 1: Atomic wallet debit & pending transaction insert
  const txn = await withTransaction(async (client) => {
    const commissionPaise = await computeCommissionPaise(client, {
      role: user.role,
      serviceType: txnType,
      operatorCode,
      amountPaise
    });
    const netAmountPaise = Math.max(0, amountPaise - commissionPaise);

    const inserted = await client.query(
      `INSERT INTO transactions
        (reference_id, idempotency_key, user_id, actor_role, txn_type, amount_paise, commission_paise, net_amount_paise, status, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'processing', $9::jsonb)
       RETURNING *`,
      [
        referenceId,
        idempotencyKey,
        user.id,
        user.role,
        txnType,
        amountPaise,
        commissionPaise,
        netAmountPaise,
        JSON.stringify({ subscriberNumber, operatorCode, circleCode })
      ]
    );
    const createdTxn = inserted.rows[0];

    await debitWalletAtomic(client, {
      userId: user.id,
      transactionId: createdTxn.id,
      amountPaise: netAmountPaise,
      narration: `${txnType} for ${subscriberNumber} (${operatorCode}) [${referenceId}]`
    });

    await client.query(
      `INSERT INTO recharge_records (transaction_id, service_type, subscriber_number, operator_code, circle_code, plan_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [createdTxn.id, serviceType, subscriberNumber, operatorCode, circleCode || null, planId || null]
    );

    return createdTxn;
  });

  // Phase 2: Call authorized upstream provider (outside DB lock)
  try {
    const providerRes = await executeUpstreamRecharge({
      serviceType,
      subscriberNumber,
      operatorCode,
      circleCode,
      amountPaise,
      referenceId,
      sandbox: false
    });

    const finalTxn = await withTransaction(async (client) => {
      if (providerRes.status === 'failed') {
        await creditWalletAtomic(client, {
          userId: user.id,
          transactionId: txn.id,
          amountPaise: Number(txn.net_amount_paise),
          narration: `Auto-refund for failed recharge ${referenceId}`
        });
      }

      const updated = await client.query(
        `UPDATE transactions
         SET status = $1, provider_code = $2, provider_txn_id = $3, operator_ref = $4,
             verified_at = CASE WHEN $1 = 'success' THEN NOW() ELSE NULL END, updated_at = NOW()
         WHERE id = $5 RETURNING *`,
        [providerRes.status, providerRes.providerCode, providerRes.providerTxnId, providerRes.operatorRef, txn.id]
      );

      await client.query(
        `UPDATE recharge_records
         SET provider_order_id = $1, provider_status = $2, provider_response = $3::jsonb, updated_at = NOW()
         WHERE transaction_id = $4`,
        [providerRes.providerTxnId, providerRes.status, JSON.stringify(providerRes.raw || {}), txn.id]
      );

      return updated.rows[0];
    });

    const eventType = finalTxn.status === 'success'
      ? 'recharge_success'
      : finalTxn.status === 'failed'
        ? 'recharge_failed'
        : 'transaction_pending';

    sendNotification({
      userId: user.id,
      eventType,
      title: finalTxn.status === 'success'
        ? 'Recharge Successful'
        : finalTxn.status === 'failed'
          ? 'Recharge Failed & Refunded'
          : 'Recharge Pending Confirmation',
      body: `₹${(amountPaise / 100).toFixed(2)} for ${subscriberNumber} (${operatorCode}) — Ref: ${referenceId}`,
      dataPayload: { transactionId: finalTxn.id, referenceId, status: finalTxn.status }
    }).catch(() => {});

    broadcastEvent({ type: 'transaction_update', userId: user.id, transaction: finalTxn });
    return { duplicate: false, transaction: finalTxn };
  } catch (providerErr) {
    // Refund immediately when upstream call errors before acceptance
    await withTransaction(async (client) => {
      await creditWalletAtomic(client, {
        userId: user.id,
        transactionId: txn.id,
        amountPaise: Number(txn.net_amount_paise),
        narration: `Reversal due to upstream unavailability (${referenceId})`
      });
      await client.query(
        `UPDATE transactions SET status = 'failed', failure_reason = $1, updated_at = NOW() WHERE id = $2`,
        [providerErr.message, txn.id]
      );
    });
    throw providerErr;
  }
}

router.post('/mobile', requireAuth, async (req, res) => {
  try {
    const { subscriberNumber, operatorCode, circleCode = 'IN', amountRupees, serviceType = 'prepaid', planId } = req.body || {};
    if (!subscriberNumber || !operatorCode || !amountRupees) {
      return res.status(400).json({ error: 'subscriberNumber, operatorCode, and amountRupees are required.' });
    }
    const result = await handleRechargeTransaction({
      user: req.user,
      serviceType,
      subscriberNumber: String(subscriberNumber).trim(),
      operatorCode: String(operatorCode).trim().toUpperCase(),
      circleCode,
      amountRupees,
      planId,
      idempotencyKey: req.headers['idempotency-key']
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/dth', requireAuth, async (req, res) => {
  try {
    const { subscriberId, operatorCode, amountRupees } = req.body || {};
    if (!subscriberId || !operatorCode || !amountRupees) {
      return res.status(400).json({ error: 'subscriberId, operatorCode, and amountRupees are required.' });
    }
    const result = await handleRechargeTransaction({
      user: req.user,
      serviceType: 'dth',
      subscriberNumber: String(subscriberId).trim(),
      operatorCode: String(operatorCode).trim().toUpperCase(),
      circleCode: 'DTH',
      amountRupees,
      planId: null,
      idempotencyKey: req.headers['idempotency-key']
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/bills/fetch', requireAuth, async (req, res) => {
  try {
    const { category, billerId, consumerNumber } = req.body || {};
    if (!category || !billerId || !consumerNumber) {
      return res.status(400).json({ error: 'category, billerId, and consumerNumber are required.' });
    }
    const bill = await fetchBbpsBill({ category, billerId, consumerNumber });
    res.json({ success: true, bill });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/bills/pay', requireAuth, async (req, res) => {
  try {
    const { category, billerId, billerName, consumerNumber, amountRupees, bbpsRefId } = req.body || {};
    const idempotencyKey = req.headers['idempotency-key'];
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!category || !billerId || !consumerNumber || !amountPaise || !idempotencyKey) {
      return res.status(400).json({ error: 'Missing required bill payment fields or Idempotency-Key.' });
    }

    const existing = await pool.query('SELECT * FROM transactions WHERE idempotency_key = $1', [idempotencyKey]);
    if (existing.rows.length > 0) {
      return res.json({ success: true, duplicate: true, transaction: existing.rows[0] });
    }

    const referenceId = `BILL${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const txn = await withTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO transactions (reference_id, idempotency_key, user_id, actor_role, txn_type, amount_paise, net_amount_paise, status, metadata)
         VALUES ($1, $2, $3, $4, 'bill_payment', $5, $5, 'processing', $6::jsonb) RETURNING *`,
        [referenceId, idempotencyKey, req.user.id, req.user.role, amountPaise, JSON.stringify({ category, billerId, consumerNumber })]
      );
      const created = inserted.rows[0];
      await debitWalletAtomic(client, {
        userId: req.user.id,
        transactionId: created.id,
        amountPaise,
        narration: `BBPS ${category} bill payment (${consumerNumber}) [${referenceId}]`
      });
      await client.query(
        `INSERT INTO bill_payment_records (transaction_id, category, biller_id, biller_name, consumer_number, bbps_ref_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [created.id, category, billerId, billerName || billerId, consumerNumber, bbpsRefId || null]
      );
      return created;
    });

    try {
      const bbpsRes = await executeBbpsPayment({ category, billerId, consumerNumber, amountPaise, referenceId, bbpsRefId });
      const updated = await withTransaction(async (client) => {
        if (bbpsRes.status === 'failed') {
          await creditWalletAtomic(client, {
            userId: req.user.id,
            transactionId: txn.id,
            amountPaise,
            narration: `Auto-refund for failed BBPS bill ${referenceId}`
          });
        }
        const upd = await client.query(
          `UPDATE transactions SET status = $1, provider_code = $2, provider_txn_id = $3, operator_ref = $4,
           verified_at = CASE WHEN $1 = 'success' THEN NOW() ELSE NULL END, updated_at = NOW()
           WHERE id = $5 RETURNING *`,
          [bbpsRes.status, bbpsRes.providerCode, bbpsRes.providerTxnId, bbpsRes.operatorRef, txn.id]
        );
        return upd.rows[0];
      });
      res.json({ success: true, transaction: updated });
    } catch (err) {
      await withTransaction(async (client) => {
        await creditWalletAtomic(client, {
          userId: req.user.id,
          transactionId: txn.id,
          amountPaise,
          narration: `Reversal for failed BBPS call ${referenceId}`
        });
        await client.query(
          `UPDATE transactions SET status = 'failed', failure_reason = $1, updated_at = NOW() WHERE id = $2`,
          [err.message, txn.id]
        );
      });
      throw err;
    }
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/payments/initiate', requireAuth, async (req, res) => {
  try {
    const { amountRupees } = req.body || {};
    const idempotencyKey = req.headers['idempotency-key'] || `PG_${req.user.id}_${Date.now()}`;
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 1000) {
      return res.status(400).json({ error: 'Minimum wallet top-up is ₹10.00' });
    }

    const referenceId = `TOP${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const order = await createPaymentGatewayOrder({ amountPaise, referenceId, customer: req.user });

    const created = await withTransaction(async (client) => {
      const txnRes = await client.query(
        `INSERT INTO transactions (reference_id, idempotency_key, user_id, actor_role, txn_type, amount_paise, net_amount_paise, status, provider_code, provider_txn_id)
         VALUES ($1, $2, $3, $4, 'wallet_topup', $5, $5, 'initiated', $6, $7) RETURNING *`,
        [referenceId, idempotencyKey, req.user.id, req.user.role, amountPaise, order.gatewayCode, order.gatewayOrderId]
      );
      await client.query(
        `INSERT INTO payment_records (transaction_id, user_id, gateway_code, gateway_order_id, amount_paise, status)
         VALUES ($1, $2, $3, $4, $5, 'created')`,
        [txnRes.rows[0].id, req.user.id, order.gatewayCode, order.gatewayOrderId, amountPaise]
      );
      return txnRes.rows[0];
    });

    res.json({ success: true, order, transaction: created });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/payments/verify', requireAuth, async (req, res) => {
  try {
    const { gatewayOrderId, gatewayPaymentId, gatewaySignature } = req.body || {};
    if (!gatewayOrderId || !gatewayPaymentId || !gatewaySignature) {
      return res.status(400).json({ error: 'gatewayOrderId, gatewayPaymentId, and gatewaySignature are required.' });
    }
    const valid = verifyGatewayPaymentSignature({
      orderId: gatewayOrderId,
      paymentId: gatewayPaymentId,
      signature: gatewaySignature
    });
    if (!valid) {
      return res.status(400).json({ error: 'Invalid payment gateway signature' });
    }

    const result = await withTransaction(async (client) => {
      const payRes = await client.query(
        `SELECT * FROM payment_records WHERE gateway_order_id = $1 AND user_id = $2 FOR UPDATE`,
        [gatewayOrderId, req.user.id]
      );
      if (payRes.rows.length === 0) {
        throw Object.assign(new Error('Payment order not found'), { statusCode: 404 });
      }
      const pay = payRes.rows[0];
      if (pay.status === 'captured') {
        return { alreadyCaptured: true, amountPaise: Number(pay.amount_paise) };
      }

      await client.query(
        `UPDATE payment_records SET gateway_payment_id = $1, signature_verified = TRUE, status = 'captured', updated_at = NOW() WHERE id = $2`,
        [gatewayPaymentId, pay.id]
      );
      await client.query(
        `UPDATE transactions SET status = 'success', operator_ref = $1, verified_at = NOW(), updated_at = NOW() WHERE id = $2`,
        [gatewayPaymentId, pay.transaction_id]
      );
      await creditWalletAtomic(client, {
        userId: req.user.id,
        transactionId: pay.transaction_id,
        amountPaise: Number(pay.amount_paise),
        narration: `Wallet Top-up via ${pay.gateway_code} (${gatewayPaymentId})`
      });

      return { alreadyCaptured: false, amountPaise: Number(pay.amount_paise) };
    });

    sendNotification({
      userId: req.user.id,
      eventType: 'wallet_update',
      title: 'Wallet Credited',
      body: `₹${(result.amountPaise / 100).toFixed(2)} added to your ABSPAY wallet.`
    }).catch(() => {});

    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/payments/webhook', async (req, res) => {
  const sig = req.headers['x-razorpay-signature'] || req.headers['x-webhook-signature'];
  if (!verifyGatewayWebhookSignature(req.rawBody || Buffer.from(''), sig)) {
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }
  const event = req.body?.event;
  const payment = req.body?.payload?.payment?.entity;
  if (event === 'payment.captured' && payment?.order_id) {
    await withTransaction(async (client) => {
      const payRes = await client.query(
        `SELECT * FROM payment_records WHERE gateway_order_id = $1 FOR UPDATE`,
        [payment.order_id]
      );
      if (payRes.rows.length > 0 && payRes.rows[0].status !== 'captured') {
        const pay = payRes.rows[0];
        await client.query(
          `UPDATE payment_records SET gateway_payment_id = $1, webhook_verified = TRUE, status = 'captured', raw_webhook = $2::jsonb, updated_at = NOW() WHERE id = $3`,
          [payment.id, JSON.stringify(req.body), pay.id]
        );
        await client.query(
          `UPDATE transactions SET status = 'success', operator_ref = $1, verified_at = NOW(), updated_at = NOW() WHERE id = $2`,
          [payment.id, pay.transaction_id]
        );
        await creditWalletAtomic(client, {
          userId: pay.user_id,
          transactionId: pay.transaction_id,
          amountPaise: Number(pay.amount_paise),
          narration: `Webhook-verified wallet top-up (${payment.id})`
        });
      }
    }).catch(() => {});
  }
  res.json({ received: true });
});

module.exports = router;
