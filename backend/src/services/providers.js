const crypto = require('crypto');
const config = require('../config/env');

// IMPORTANT:
// Never mark any recharge, bill payment, or gateway top-up as successful without verified upstream confirmation.
// If upstream credentials are not configured in Hostinger VPS .env, these adapters return an explicit configuration error.

async function executeUpstreamRecharge({ serviceType, subscriberNumber, operatorCode, circleCode, amountPaise, referenceId, sandbox = false }) {
  if (sandbox) {
    return {
      status: 'pending',
      providerCode: 'abspay_sandbox',
      providerTxnId: `SBX_${referenceId}`,
      operatorRef: null,
      providerChargePaise: 0,
      sandbox: true,
      raw: { message: 'Accepted in sandbox queue; awaiting webhook simulation' }
    };
  }

  if (!config.rechargeProvider.url || !config.rechargeProvider.apiKey) {
    const err = new Error('Authorized upstream Recharge Provider credentials are not configured on the Hostinger VPS.');
    err.statusCode = 503;
    throw err;
  }

  const response = await fetch(`${config.rechargeProvider.url.replace(/\/$/, '')}/recharge`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.rechargeProvider.apiKey}`,
      'X-Idempotency-Key': referenceId
    },
    body: JSON.stringify({
      serviceType,
      number: subscriberNumber,
      operatorCode,
      circleCode,
      amount: (amountPaise / 100).toFixed(2),
      clientRefId: referenceId
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `Recharge provider error (${response.status})`);
  }

  // Strictly interpret upstream status: only 'SUCCESS' becomes 'success'
  const normalized = String(data.status || '').toUpperCase();
  const mappedStatus = normalized === 'SUCCESS'
    ? 'success'
    : normalized === 'FAILED'
      ? 'failed'
      : 'pending';

  return {
    status: mappedStatus,
    providerCode: data.providerCode || 'recharge_provider_primary',
    providerTxnId: data.txnId || data.orderId || referenceId,
    operatorRef: data.operatorRef || null,
    providerChargePaise: Math.max(0, Math.round(Number(data.providerCharge || 0) * 100)),
    raw: data
  };
}

async function fetchBbpsBill({ category, billerId, consumerNumber }) {
  if (!config.bbpsProvider.url || !config.bbpsProvider.apiKey) {
    const err = new Error('Authorized NPCI BBPS provider credentials are not configured on the Hostinger VPS.');
    err.statusCode = 503;
    throw err;
  }

  const response = await fetch(`${config.bbpsProvider.url.replace(/\/$/, '')}/bill/fetch`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.bbpsProvider.apiKey}`,
      'X-BBPS-Agent-Id': config.bbpsProvider.agentId
    },
    body: JSON.stringify({ category, billerId, consumerNumber })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `BBPS bill fetch failed (${response.status})`);
  }
  return data;
}

async function executeBbpsPayment({ category, billerId, consumerNumber, amountPaise, referenceId, bbpsRefId }) {
  if (!config.bbpsProvider.url || !config.bbpsProvider.apiKey) {
    const err = new Error('Authorized NPCI BBPS provider credentials are not configured on the Hostinger VPS.');
    err.statusCode = 503;
    throw err;
  }

  const response = await fetch(`${config.bbpsProvider.url.replace(/\/$/, '')}/bill/pay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.bbpsProvider.apiKey}`,
      'X-BBPS-Agent-Id': config.bbpsProvider.agentId,
      'X-Idempotency-Key': referenceId
    },
    body: JSON.stringify({
      category,
      billerId,
      consumerNumber,
      amount: (amountPaise / 100).toFixed(2),
      bbpsRefId,
      clientRefId: referenceId
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `BBPS payment failed (${response.status})`);
  }

  const normalized = String(data.status || '').toUpperCase();
  const mappedStatus = normalized === 'SUCCESS'
    ? 'success'
    : normalized === 'FAILED'
      ? 'failed'
      : 'pending';

  return {
    status: mappedStatus,
    providerCode: 'bbps_provider_primary',
    providerTxnId: data.txnId || referenceId,
    operatorRef: data.bbpsRefId || bbpsRefId || null,
    providerChargePaise: Math.max(0, Math.round(Number(data.providerCharge || 0) * 100)),
    raw: data
  };
}

/**
 * Strictly checks upstream provider status before allowing Admin reconciliation
 * to mark a pending/uncertain transaction as success or failed.
 */
async function verifyUpstreamTransactionStatus(txn) {
  const isBill = txn.txn_type === 'bill_payment';
  const baseUrl = isBill ? config.bbpsProvider.url : config.rechargeProvider.url;
  const apiKey = isBill ? config.bbpsProvider.apiKey : config.rechargeProvider.apiKey;

  if (!baseUrl || !apiKey) {
    const err = new Error('Upstream provider verification credentials are not configured. Cannot mark transaction successful without provider confirmation.');
    err.statusCode = 503;
    throw err;
  }

  const response = await fetch(
    `${baseUrl.replace(/\/$/, '')}/status?clientRefId=${encodeURIComponent(txn.reference_id)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(isBill && config.bbpsProvider.agentId ? { 'X-BBPS-Agent-Id': config.bbpsProvider.agentId } : {})
      }
    }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.message || `Provider status check failed (${response.status})`), { statusCode: 502 });
  }

  const normalized = String(data.status || '').toUpperCase();
  const verifiedStatus = normalized === 'SUCCESS'
    ? 'success'
    : normalized === 'FAILED'
      ? 'failed'
      : 'pending';

  return {
    verifiedStatus,
    providerTxnId: data.txnId || txn.provider_txn_id || null,
    operatorRef: data.operatorRef || data.bbpsRefId || txn.operator_ref || null,
    providerChargePaise: Math.max(0, Math.round(Number(data.providerCharge || 0) * 100)),
    raw: data
  };
}

async function createPaymentGatewayOrder({ amountPaise, referenceId, customer }) {
  if (!config.paymentGateway.keyId || !config.paymentGateway.keySecret) {
    const err = new Error('Payment Gateway credentials (PG_KEY_ID / PG_KEY_SECRET) are not configured on Hostinger VPS.');
    err.statusCode = 503;
    throw err;
  }

  const auth = Buffer.from(`${config.paymentGateway.keyId}:${config.paymentGateway.keySecret}`).toString('base64');
  const response = await fetch(`${config.paymentGateway.baseUrl.replace(/\/$/, '')}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${auth}`
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt: referenceId,
      notes: {
        userId: customer.id,
        mobile: customer.mobile || ''
      }
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error?.description || `Payment Gateway order error (${response.status})`);
  }

  return {
    gatewayCode: config.paymentGateway.provider,
    gatewayOrderId: data.id,
    keyId: config.paymentGateway.keyId,
    amountPaise: data.amount,
    currency: data.currency || 'INR'
  };
}

function verifyGatewayPaymentSignature({ orderId, paymentId, signature }) {
  if (!config.paymentGateway.keySecret) return false;
  const expected = crypto
    .createHmac('sha256', config.paymentGateway.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyGatewayWebhookSignature(rawBody, signatureHeader) {
  if (!config.paymentGateway.webhookSecret) return false;
  const expected = crypto
    .createHmac('sha256', config.paymentGateway.webhookSecret)
    .update(rawBody)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signatureHeader || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  executeUpstreamRecharge,
  fetchBbpsBill,
  executeBbpsPayment,
  verifyUpstreamTransactionStatus,
  createPaymentGatewayOrder,
  verifyGatewayPaymentSignature,
  verifyGatewayWebhookSignature
};
