const crypto = require('crypto');
const config = require('../config/env');
const { pool } = require('../db/pool');
const { decryptSecret } = require('./security');

// IMPORTANT:
// Never mark any recharge, bill payment, or gateway top-up as successful without verified upstream confirmation.
// Provider credentials stored in DB are AES-256-GCM encrypted and decrypted server-side only.

async function resolveProviderRuntime(providerCode) {
  let row = null;
  try {
    const res = await pool.query(
      `SELECT provider_code, provider_name, category, base_url, is_sandbox, is_active, timeout_ms, retry_count, credentials_encrypted, webhook_secret_encrypted, config_json
       FROM provider_settings WHERE provider_code = $1 LIMIT 1`,
      [providerCode]
    );
    row = res.rows[0] || null;
  } catch {
    row = null;
  }

  const creds = row?.credentials_encrypted || {};
  let apiKey = '';
  let apiSecret = '';
  let webhookSecret = '';
  try {
    if (creds.apiKey) apiKey = decryptSecret(creds.apiKey);
    if (creds.apiSecret) apiSecret = decryptSecret(creds.apiSecret);
    if (row?.webhook_secret_encrypted) webhookSecret = decryptSecret(row.webhook_secret_encrypted);
  } catch {}

  if (providerCode === 'recharge_provider_primary') {
    return {
      providerCode,
      baseUrl: row?.base_url || config.rechargeProvider.url || '',
      apiKey: apiKey || config.rechargeProvider.apiKey || '',
      webhookSecret: webhookSecret || config.rechargeProvider.webhookSecret || '',
      timeoutMs: Number(row?.timeout_ms || 15000)
    };
  }
  if (providerCode === 'bbps_provider_primary') {
    return {
      providerCode,
      baseUrl: row?.base_url || config.bbpsProvider.url || '',
      apiKey: apiKey || config.bbpsProvider.apiKey || '',
      agentId: creds.agentId || config.bbpsProvider.agentId || '',
      timeoutMs: Number(row?.timeout_ms || 15000)
    };
  }
  if (providerCode === 'payment_gateway_primary') {
    return {
      providerCode,
      provider: row?.config_json?.provider || config.paymentGateway.provider || 'razorpay',
      baseUrl: row?.base_url || config.paymentGateway.baseUrl || 'https://api.razorpay.com/v1',
      keyId: creds.keyId || config.paymentGateway.keyId || '',
      keySecret: apiSecret || config.paymentGateway.keySecret || '',
      webhookSecret: webhookSecret || config.paymentGateway.webhookSecret || '',
      timeoutMs: Number(row?.timeout_ms || 15000)
    };
  }
  return {
    providerCode,
    baseUrl: row?.base_url || '',
    apiKey,
    apiSecret,
    webhookSecret,
    timeoutMs: Number(row?.timeout_ms || 15000),
    isActive: Boolean(row?.is_active)
  };
}

async function pingProviderHealth(provider) {
  const start = Date.now();
  const baseUrl = String(provider.base_url || '').trim();
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    const status = 'unconfigured';
    await pool.query(
      `UPDATE provider_settings SET last_health_check_at = NOW(), last_health_status = $1, last_latency_ms = NULL WHERE provider_code = $2`,
      [status, provider.provider_code]
    ).catch(() => {});
    return { status, latencyMs: null, message: 'No HTTPS endpoint URL configured' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(Number(provider.timeout_ms || 6000), 8000));
    const resp = await fetch(baseUrl, { method: 'HEAD', signal: controller.signal }).catch(() => null);
    clearTimeout(timer);
    const latencyMs = Date.now() - start;
    const status = resp && resp.status < 500 ? 'healthy' : 'degraded';
    await pool.query(
      `UPDATE provider_settings SET last_health_check_at = NOW(), last_health_status = $1, last_latency_ms = $2 WHERE provider_code = $3`,
      [status, latencyMs, provider.provider_code]
    ).catch(() => {});
    return { status, latencyMs, httpStatus: resp?.status || null };
  } catch (err) {
    const latencyMs = Date.now() - start;
    await pool.query(
      `UPDATE provider_settings SET last_health_check_at = NOW(), last_health_status = 'unreachable', last_latency_ms = $1 WHERE provider_code = $2`,
      [latencyMs, provider.provider_code]
    ).catch(() => {});
    return { status: 'unreachable', latencyMs, message: err.message };
  }
}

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

  const runtime = await resolveProviderRuntime('recharge_provider_primary');
  if (!runtime.baseUrl || !runtime.apiKey) {
    const err = new Error('Authorized upstream Recharge Provider credentials are not configured on the Hostinger VPS.');
    err.statusCode = 503;
    throw err;
  }

  const response = await fetch(`${runtime.baseUrl.replace(/\/$/, '')}/recharge`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${runtime.apiKey}`,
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
  const runtime = await resolveProviderRuntime('bbps_provider_primary');
  if (!runtime.baseUrl || !runtime.apiKey) {
    const err = new Error('Authorized NPCI BBPS provider credentials are not configured on the Hostinger VPS.');
    err.statusCode = 503;
    throw err;
  }

  const response = await fetch(`${runtime.baseUrl.replace(/\/$/, '')}/bill/fetch`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${runtime.apiKey}`,
      'X-BBPS-Agent-Id': runtime.agentId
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
  const runtime = await resolveProviderRuntime('bbps_provider_primary');
  if (!runtime.baseUrl || !runtime.apiKey) {
    const err = new Error('Authorized NPCI BBPS provider credentials are not configured on the Hostinger VPS.');
    err.statusCode = 503;
    throw err;
  }

  const response = await fetch(`${runtime.baseUrl.replace(/\/$/, '')}/bill/pay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${runtime.apiKey}`,
      'X-BBPS-Agent-Id': runtime.agentId,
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

async function verifyUpstreamTransactionStatus(txn) {
  const isBill = txn.txn_type === 'bill_payment';
  const runtime = await resolveProviderRuntime(isBill ? 'bbps_provider_primary' : 'recharge_provider_primary');

  if (!runtime.baseUrl || !runtime.apiKey) {
    const err = new Error('Upstream provider verification credentials are not configured. Cannot mark transaction successful without provider confirmation.');
    err.statusCode = 503;
    throw err;
  }

  const response = await fetch(
    `${runtime.baseUrl.replace(/\/$/, '')}/status?clientRefId=${encodeURIComponent(txn.reference_id)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${runtime.apiKey}`,
        ...(isBill && runtime.agentId ? { 'X-BBPS-Agent-Id': runtime.agentId } : {})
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
  const pg = await resolveProviderRuntime('payment_gateway_primary');
  if (!pg.keyId || !pg.keySecret) {
    const err = new Error('Payment Gateway credentials (PG_KEY_ID / PG_KEY_SECRET) are not configured on Hostinger VPS.');
    err.statusCode = 503;
    throw err;
  }

  const auth = Buffer.from(`${pg.keyId}:${pg.keySecret}`).toString('base64');
  const response = await fetch(`${pg.baseUrl.replace(/\/$/, '')}/orders`, {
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
    gatewayCode: pg.provider,
    gatewayOrderId: data.id,
    keyId: pg.keyId,
    amountPaise: data.amount,
    currency: data.currency || 'INR'
  };
}

function verifyGatewayPaymentSignature({ orderId, paymentId, signature, keySecretOverride = null }) {
  const secret = keySecretOverride || config.paymentGateway.keySecret;
  if (!secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyGatewayWebhookSignature(rawBody, signatureHeader, webhookSecretOverride = null) {
  const secret = webhookSecretOverride || config.paymentGateway.webhookSecret;
  if (!secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signatureHeader || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  resolveProviderRuntime,
  pingProviderHealth,
  executeUpstreamRecharge,
  fetchBbpsBill,
  executeBbpsPayment,
  verifyUpstreamTransactionStatus,
  createPaymentGatewayOrder,
  verifyGatewayPaymentSignature,
  verifyGatewayWebhookSignature
};
