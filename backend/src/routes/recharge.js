const crypto = require('crypto');
const express = require('express');
const { pool, withTransaction } = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const {
  debitWalletAtomic,
  creditWalletAtomic,
  awardCommissionIfVerifiedSuccess
} = require('../services/ledger');
const {
  mapRechargeServiceCode,
  getAvailableServicesForUser,
  assertServiceExecutionAllowed
} = require('../services/serviceGate');
const {
  resolveProviderRuntime,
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

// Authenticated only: returns enabled services backed by active providers & operators
router.get('/operators', requireAuth, async (req, res) => {
  try {
    const services = await getAvailableServicesForUser(req.user.id);
    const mobile = [];
    const dth = [];
    const bbpsCategories = [];
    for (const s of services) {
      if (s.serviceCode === 'mobile_prepaid' || s.serviceCode === 'mobile_postpaid') {
        for (const op of s.operators) {
          mobile.push({
            code: op.operatorCode,
            name: op.operatorName,
            serviceType: s.serviceCode === 'mobile_postpaid' ? 'postpaid' : 'prepaid'
          });
        }
      } else if (s.serviceCode === 'dth') {
        for (const op of s.operators) {
          dth.push({ code: op.operatorCode, name: op.operatorName, serviceType: 'dth' });
        }
      } else if (s.category === 'bbps') {
        bbpsCategories.push({
          code: s.serviceCode,
          name: s.displayName,
          billFetchSupported: s.billFetchSupported,
          minAmountPaise: s.minAmountPaise,
          maxAmountPaise: s.maxAmountPaise
        });
      }
    }
    res.json({ services, mobile, dth, bbpsCategories });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function handleRechargeTransaction({ user, serviceType, subscriberNumber, operatorCode, circleCode, amountRupees, planId, idempotencyKey }) {
  const amountPaise = Math.round(Number(amountRupees) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    throw Object.assign(new Error('Valid recharge amount is required'), { statusCode: 400 });
  }
  if (!idempotencyKey) {
    throw Object.assign(new Error('Idempotency-Key header is required'), { statusCode: 400 });
  }

  // Duplicate recharge idempotency check
  const existing = await pool.query('SELECT * FROM transactions WHERE idempotency_key = $1 AND user_id = $2', [idempotencyKey, user.id]);
  if (existing.rows.length > 0) {
    return { duplicate: true, transaction: existing.rows[0] };
  }

  const serviceCode = mapRechargeServiceCode(serviceType);
  const referenceId = `ABS${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const txnType = serviceType === 'dth' ? 'dth_recharge' : 'mobile_recharge';

  // Phase 1: Enforce Admin Service/Operator/Provider/User Limits + Atomic Wallet Debit
  const txn = await withTransaction(async (client) => {
    await assertServiceExecutionAllowed(client, {
      userId: user.id,
      serviceCode,
      operatorCode,
      amountPaise
    });

    const inserted = await client.query(
      `INSERT INTO transactions
        (reference_id, idempotency_key, user_id, actor_role, txn_type, service_code, amount_paise, commission_paise, net_amount_paise, status, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $7, 'processing', $8::jsonb)
       RETURNING *`,
      [
        referenceId,
        idempotencyKey,
        user.id,
        user.role,
        txnType,
        serviceCode,
        amountPaise,
        JSON.stringify({ subscriberNumber, operatorCode, circleCode })
      ]
    );
    const createdTxn = inserted.rows[0];

    await debitWalletAtomic(client, {
      userId: user.id,
      transactionId: createdTxn.id,
      amountPaise,
      narration: `${txnType} for ${subscriberNumber} (${operatorCode}) [${referenceId}]`,
      ledgerCategory: 'recharge_debit',
      referenceNumber: referenceId,
      status: 'processing'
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

    const { finalTxn, commissionCreditedPaise } = await withTransaction(async (client) => {
      if (providerRes.status === 'failed') {
        await creditWalletAtomic(client, {
          userId: user.id,
          transactionId: txn.id,
          amountPaise,
          narration: `Auto-refund for failed recharge ${referenceId}`,
          ledgerCategory: 'refund_credit',
          referenceNumber: `RFD_${referenceId}`,
          status: 'success'
        });
      }

      const updated = await client.query(
        `UPDATE transactions
         SET status = $1, provider_code = $2, provider_txn_id = $3, operator_ref = $4,
             provider_charge_paise = $5,
             verified_at = CASE WHEN $1 = 'success' THEN NOW() ELSE NULL END, updated_at = NOW()
         WHERE id = $6 RETURNING *`,
        [
          providerRes.status,
          providerRes.providerCode,
          providerRes.providerTxnId,
          providerRes.operatorRef,
          providerRes.providerChargePaise || 0,
          txn.id
        ]
      );

      let updatedTxn = updated.rows[0];
      let commPaise = 0;
      if (updatedTxn.status === 'success') {
        const commResult = await awardCommissionIfVerifiedSuccess(client, updatedTxn, {
          serviceType: serviceCode,
          operatorCode
        });
        commPaise = commResult.commissionPaise || 0;
        if (commPaise > 0) {
          updatedTxn = { ...updatedTxn, commission_paise: commPaise };
        }
      }

      await client.query(
        `UPDATE recharge_records
         SET provider_order_id = $1, provider_status = $2, provider_response = $3::jsonb, updated_at = NOW()
         WHERE transaction_id = $4`,
        [providerRes.providerTxnId, providerRes.status, JSON.stringify(providerRes.raw || {}), txn.id]
      );

      return { finalTxn: updatedTxn, commissionCreditedPaise: commPaise };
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
      dataPayload: { transactionId: finalTxn.id, referenceId, status: finalTxn.status, commissionPaise: String(commissionCreditedPaise) }
    }).catch(() => {});

    broadcastEvent({ type: 'transaction_update', userId: user.id, transaction: finalTxn });
    return { duplicate: false, transaction: finalTxn };
  } catch (providerErr) {
    // Immediate reversal when upstream call errors before acceptance
    await withTransaction(async (client) => {
      await creditWalletAtomic(client, {
        userId: user.id,
        transactionId: txn.id,
        amountPaise,
        narration: `Reversal due to upstream unavailability (${referenceId})`,
        ledgerCategory: 'reversal',
        referenceNumber: `REV_${referenceId}`,
        status: 'success'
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
    const cleanNumber = String(subscriberNumber).replace(/\D/g, '');
    if (cleanNumber.length !== 10) {
      return res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
    }
    const result = await handleRechargeTransaction({
      user: req.user,
      serviceType: serviceType === 'postpaid' ? 'postpaid' : 'prepaid',
      subscriberNumber: cleanNumber,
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
    const cleanSub = String(subscriberId).trim();
    if (cleanSub.length < 6) {
      return res.status(400).json({ error: 'Enter a valid DTH Subscriber ID.' });
    }
    const result = await handleRechargeTransaction({
      user: req.user,
      serviceType: 'dth',
      subscriberNumber: cleanSub,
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
    await assertServiceExecutionAllowed(pool, {
      userId: req.user.id,
      serviceCode: String(category).trim().toLowerCase(),
      amountPaise: null
    });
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
    const cleanCategory = String(category || '').trim().toLowerCase();
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!cleanCategory || !billerId || !consumerNumber || !Number.isFinite(amountPaise) || amountPaise <= 0 || !idempotencyKey) {
      return res.status(400).json({ error: 'Missing required bill payment fields or Idempotency-Key.' });
    }

    const existing = await pool.query('SELECT * FROM transactions WHERE idempotency_key = $1 AND user_id = $2', [idempotencyKey, req.user.id]);
    if (existing.rows.length > 0) {
      return res.json({ success: true, duplicate: true, transaction: existing.rows[0] });
    }

    const referenceId = `BILL${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const txn = await withTransaction(async (client) => {
      await assertServiceExecutionAllowed(client, {
        userId: req.user.id,
        serviceCode: cleanCategory,
        amountPaise
      });

      const inserted = await client.query(
        `INSERT INTO transactions (reference_id, idempotency_key, user_id, actor_role, txn_type, service_code, amount_paise, commission_paise, net_amount_paise, status, metadata)
         VALUES ($1, $2, $3, $4, 'bill_payment', $5, $6, 0, $6, 'processing', $7::jsonb) RETURNING *`,
        [referenceId, idempotencyKey, req.user.id, req.user.role, cleanCategory, amountPaise, JSON.stringify({ category: cleanCategory, billerId, consumerNumber })]
      );
      const created = inserted.rows[0];
      await debitWalletAtomic(client, {
        userId: req.user.id,
        transactionId: created.id,
        amountPaise,
        narration: `BBPS ${cleanCategory} bill payment (${consumerNumber}) [${referenceId}]`,
        ledgerCategory: 'bill_payment_debit',
        referenceNumber: referenceId,
        status: 'processing'
      });
      await client.query(
        `INSERT INTO bill_payment_records (transaction_id, category, biller_id, biller_name, consumer_number, bbps_ref_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [created.id, cleanCategory, billerId, billerName || billerId, consumerNumber, bbpsRefId || null]
      );
      return created;
    });

    try {
      const bbpsRes = await executeBbpsPayment({ category: cleanCategory, billerId, consumerNumber, amountPaise, referenceId, bbpsRefId });
      const updated = await withTransaction(async (client) => {
        if (bbpsRes.status === 'failed') {
          await creditWalletAtomic(client, {
            userId: req.user.id,
            transactionId: txn.id,
            amountPaise,
            narration: `Auto-refund for failed BBPS bill ${referenceId}`,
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
        let finalRow = upd.rows[0];
        if (finalRow.status === 'success') {
          const comm = await awardCommissionIfVerifiedSuccess(client, finalRow, {
            serviceType: cleanCategory,
            operatorCode: billerId
          });
          if (comm.commissionPaise > 0) {
            finalRow = { ...finalRow, commission_paise: comm.commissionPaise };
          }
        }
        return finalRow;
      });
      broadcastEvent({ type: 'transaction_update', userId: req.user.id, transaction: updated });
      res.json({ success: true, transaction: updated });
    } catch (err) {
      await withTransaction(async (client) => {
        await creditWalletAtomic(client, {
          userId: req.user.id,
          transactionId: txn.id,
          amountPaise,
          narration: `Reversal for failed BBPS call ${referenceId}`,
          ledgerCategory: 'reversal',
          referenceNumber: `REV_${referenceId}`,
          status: 'success'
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
    const { amountRupees, paymentMethod = 'upi' } = req.body || {};
    const idempotencyKey = req.headers['idempotency-key'] || `PG_${req.user.id}_${Date.now()}`;
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 1000) {
      return res.status(400).json({ error: 'Minimum wallet top-up is ₹10.00' });
    }

    const pgRuntime = await resolveProviderRuntime('payment_gateway_primary');
    if (pgRuntime.isActive === false) {
      return res.status(503).json({ error: 'Payment Gateway is currently disabled by Administrator.' });
    }
    const cleanMethod = String(paymentMethod || 'upi').trim().toLowerCase();
    if (Array.isArray(pgRuntime.supportedMethods) && pgRuntime.supportedMethods.length > 0 && !pgRuntime.supportedMethods.includes(cleanMethod)) {
      return res.status(403).json({ error: `Payment method '${cleanMethod}' is currently disabled by Administrator.` });
    }

    const referenceId = `TOP${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const order = await createPaymentGatewayOrder({ amountPaise, referenceId, customer: req.user });

    const created = await withTransaction(async (client) => {
      const txnRes = await client.query(
        `INSERT INTO transactions (reference_id, idempotency_key, user_id, actor_role, txn_type, service_code, amount_paise, net_amount_paise, status, provider_code, provider_txn_id)
         VALUES ($1, $2, $3, $4, 'wallet_topup', 'wallet_deposit', $5, $5, 'initiated', $6, $7) RETURNING *`,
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
    const pgRuntime = await resolveProviderRuntime('payment_gateway_primary');
    const valid = verifyGatewayPaymentSignature({
      orderId: gatewayOrderId,
      paymentId: gatewayPaymentId,
      signature: gatewaySignature,
      keySecretOverride: pgRuntime.keySecret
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
        narration: `Wallet Top-up via ${pay.gateway_code} (${gatewayPaymentId})`,
        ledgerCategory: 'wallet_deposit',
        referenceNumber: gatewayPaymentId,
        status: 'success'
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
  const pgRuntime = await resolveProviderRuntime('payment_gateway_primary');
  if (!verifyGatewayWebhookSignature(req.rawBody || Buffer.from(''), sig, pgRuntime.webhookSecret)) {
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
          narration: `Webhook-verified wallet top-up (${payment.id})`,
          ledgerCategory: 'wallet_deposit',
          referenceNumber: payment.id,
          status: 'success'
        });
      }
    }).catch(() => {});
  }
  res.json({ received: true });
});

module.exports = router;
