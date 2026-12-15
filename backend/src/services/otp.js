const crypto = require('crypto');
const nodemailer = require('nodemailer');
const config = require('../config/env');
const { pool } = require('../db/pool');
const { checkRateLimit } = require('./redis');
const { decryptSecret } = require('./security');

const DEFAULT_OTP_TTL_SECONDS = 300;
const DEFAULT_RESEND_COOLDOWN_SECONDS = 45;
const DEFAULT_MAX_ATTEMPTS = 5;

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(otp, salt) {
  return crypto
    .createHmac('sha256', config.otpHmacSecret)
    .update(`${salt}:${otp}`)
    .digest('hex');
}

function timingSafeHexEquals(a, b) {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function maskRecipient(channel, recipient) {
  const clean = String(recipient || '').trim();
  if (channel === 'email') {
    const [local, domain] = clean.split('@');
    if (!domain) return '***';
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***@${domain}`;
  }
  const digits = clean.replace(/\D/g, '');
  if (digits.length <= 4) return '****';
  return `${digits.slice(0, 2)}****${digits.slice(-4)}`;
}

async function getOtpRuntimeConfig() {
  let settingsMap = {};
  let providersMap = {};
  try {
    const [sysRes, provRes] = await Promise.all([
      pool.query(`SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('email_otp_config', 'sms_otp_config', 'otp_policy')`),
      pool.query(`SELECT provider_code, base_url, is_active, credentials_encrypted, config_json FROM provider_settings WHERE provider_code IN ('hostinger_smtp', 'dlt_sms_primary')`)
    ]);
    settingsMap = Object.fromEntries(sysRes.rows.map((r) => [r.setting_key, r.setting_value || {}]));
    providersMap = Object.fromEntries(provRes.rows.map((r) => [r.provider_code, r]));
  } catch {
    // fallback cleanly to env.js
  }

  const emailCfg = settingsMap.email_otp_config || {};
  const smsCfg = settingsMap.sms_otp_config || {};
  const otpPolicy = settingsMap.otp_policy || {};
  const smtpProv = providersMap.hostinger_smtp || {};
  const smsProv = providersMap.dlt_sms_primary || {};

  const smtpCreds = smtpProv.credentials_encrypted || {};
  const smsCreds = smsProv.credentials_encrypted || {};

  let smtpPass = config.smtp.pass;
  try {
    if (smtpCreds.password) smtpPass = decryptSecret(smtpCreds.password);
  } catch {}

  let smsAuthKey = config.sms.authKey;
  try {
    if (smsCreds.authKey) smsAuthKey = decryptSecret(smsCreds.authKey);
  } catch {}

  return {
    smtp: {
      host: emailCfg.host || config.smtp.host || 'smtp.hostinger.com',
      port: Number(emailCfg.port || config.smtp.port || 465),
      secure: emailCfg.secure !== undefined ? Boolean(emailCfg.secure) : Boolean(config.smtp.secure),
      user: emailCfg.username || smtpCreds.username || config.smtp.user || '',
      pass: smtpPass || '',
      senderName: emailCfg.senderName || 'ABSPAY Security',
      senderEmail: emailCfg.senderEmail || emailCfg.username || config.smtp.user || '',
      otpExpirySeconds: Number(emailCfg.otpExpirySeconds || otpPolicy.ttlSeconds || DEFAULT_OTP_TTL_SECONDS),
      resendCooldownSeconds: Number(emailCfg.resendCooldownSeconds || otpPolicy.resendCooldownSeconds || DEFAULT_RESEND_COOLDOWN_SECONDS),
      maxAttempts: Number(emailCfg.maxAttempts || otpPolicy.maxAttempts || DEFAULT_MAX_ATTEMPTS),
      templates: emailCfg.templates || {}
    },
    sms: {
      url: smsCfg.providerUrl || smsProv.base_url || config.sms.url || '',
      authKey: smsAuthKey || '',
      entityId: smsCfg.entityId || config.sms.entityId || '',
      senderId: smsCfg.senderId || config.sms.senderId || 'ABSPAY',
      templateId: smsCfg.templateId || config.sms.templateId || '',
      otpExpirySeconds: Number(smsCfg.otpExpirySeconds || otpPolicy.ttlSeconds || DEFAULT_OTP_TTL_SECONDS),
      resendCooldownSeconds: Number(smsCfg.resendCooldownSeconds || otpPolicy.resendCooldownSeconds || DEFAULT_RESEND_COOLDOWN_SECONDS),
      rateLimitPerHour: Number(smsCfg.rateLimitPerHour || otpPolicy.rateLimitPerHour || 8),
      templates: smsCfg.templates || {}
    }
  };
}

async function logOtpDelivery({ channel, recipient, purpose, providerCode, status, providerMessageId = null, errorMessage = null, ipAddress = null }) {
  try {
    await pool.query(
      `INSERT INTO otp_delivery_logs (channel, recipient_masked, purpose, provider_code, status, provider_message_id, error_message, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        channel,
        maskRecipient(channel, recipient),
        purpose,
        providerCode,
        status,
        providerMessageId,
        errorMessage ? String(errorMessage).slice(0, 300) : null,
        ipAddress || null
      ]
    );
  } catch {
    // non-fatal logging guard
  }
}

async function sendViaIndianDltSms({ mobile, otp, purpose, smsRuntime }) {
  const sms = smsRuntime || (await getOtpRuntimeConfig()).sms;
  if (!sms.url || !sms.authKey || !sms.templateId) {
    throw new Error('DLT SMS gateway credentials are not configured on Hostinger VPS');
  }

  const response = await fetch(sms.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authkey: sms.authKey
    },
    body: JSON.stringify({
      template_id: sms.templateId,
      sender: sms.senderId,
      entity_id: sms.entityId || undefined,
      short_url: '0',
      mobiles: mobile.startsWith('91') ? mobile : `91${mobile}`,
      OTP: otp,
      PURPOSE: purpose
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`DLT SMS gateway failed (${response.status}): ${errText}`);
  }
  const payload = await response.json().catch(() => ({}));
  return payload.request_id || payload.id || 'dlt_accepted';
}

async function sendViaHostingerSmtp({ email, otp, purpose, smtpRuntime }) {
  const smtp = smtpRuntime || (await getOtpRuntimeConfig()).smtp;
  if (!smtp.user || !smtp.pass) {
    throw new Error('Hostinger SMTP credentials are not configured on VPS');
  }

  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: {
      user: smtp.user,
      pass: smtp.pass
    }
  });

  const tpl = smtp.templates?.[purpose];
  const bodyMsg = tpl ? String(tpl).replace(/\{\{OTP\}\}/g, otp) : `Use this one-time password to complete ${purpose}: ${otp}. Valid for 5 minutes.`;

  const info = await transporter.sendMail({
    from: `"${smtp.senderName}" <${smtp.senderEmail || smtp.user}>`,
    to: email,
    subject: `Your ABSPAY Verification Code (${purpose.toUpperCase()})`,
    text: `${bodyMsg} Never share this code with anyone.`,
    html: `<div style="font-family:sans-serif;padding:24px;background:#f4f8ff;border-radius:12px;">
      <h2 style="color:#0A2472;margin:0 0 12px;">ABSPAY Verification</h2>
      <p>${bodyMsg}</p>
      <div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#1E6BFF;margin:16px 0;">${otp}</div>
      <p style="color:#475569;font-size:13px;">Expires in ${Math.round((smtp.otpExpirySeconds || 300) / 60)} minutes. Never share your OTP with anyone.</p>
    </div>`
  });

  return info.messageId || 'smtp_sent';
}

async function issueOtp({ channel, recipient, purpose, ipAddress, deviceFingerprint }) {
  const runtime = await getOtpRuntimeConfig();
  const chanCfg = channel === 'sms' ? runtime.sms : runtime.smtp;
  const maxPerHour = channel === 'sms' ? (runtime.sms.rateLimitPerHour || 8) : 12;
  const ttlSec = chanCfg.otpExpirySeconds || DEFAULT_OTP_TTL_SECONDS;
  const cooldownSec = chanCfg.resendCooldownSeconds || DEFAULT_RESEND_COOLDOWN_SECONDS;
  const maxAttempts = runtime.smtp.maxAttempts || DEFAULT_MAX_ATTEMPTS;

  const rate = await checkRateLimit(`otp_rate:${recipient}`, maxPerHour, 3600);
  if (!rate.allowed) {
    const err = new Error('Too many OTP requests. Please try again after 1 hour.');
    err.statusCode = 429;
    throw err;
  }

  const recent = await pool.query(
    `SELECT resend_available_at FROM otp_records
     WHERE recipient = $1 AND purpose = $2 AND used_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [recipient, purpose]
  );

  if (recent.rows.length > 0 && new Date(recent.rows[0].resend_available_at) > new Date()) {
    const waitSec = Math.ceil((new Date(recent.rows[0].resend_available_at).getTime() - Date.now()) / 1000);
    const err = new Error(`Please wait ${waitSec}s before requesting another OTP.`);
    err.statusCode = 429;
    err.retryAfterSeconds = waitSec;
    throw err;
  }

  const otp = generateSixDigitOtp();
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(otp, salt);

  await pool.query(
    `UPDATE otp_records SET used_at = NOW()
     WHERE recipient = $1 AND purpose = $2 AND used_at IS NULL`,
    [recipient, purpose]
  );

  const inserted = await pool.query(
    `INSERT INTO otp_records
      (channel, recipient, purpose, otp_hash, otp_salt, max_attempts, expires_at, resend_available_at, ip_address, device_fingerprint)
     VALUES ($1, $2, $3, $4, $5, $6, NOW() + ($7 || ' seconds')::interval, NOW() + ($8 || ' seconds')::interval, $9, $10)
     RETURNING id, expires_at, resend_available_at`,
    [channel, recipient, purpose, otpHash, salt, maxAttempts, ttlSec, cooldownSec, ipAddress || null, deviceFingerprint || null]
  );

  const providerCode = channel === 'sms' ? 'dlt_sms_primary' : 'hostinger_smtp';
  try {
    const providerMsgId = channel === 'sms'
      ? await sendViaIndianDltSms({ mobile: recipient, otp, purpose, smsRuntime: runtime.sms })
      : await sendViaHostingerSmtp({ email: recipient, otp, purpose, smtpRuntime: runtime.smtp });

    await pool.query('UPDATE otp_records SET provider_message_id = $1 WHERE id = $2', [
      providerMsgId,
      inserted.rows[0].id
    ]);
    await logOtpDelivery({ channel, recipient, purpose, providerCode, status: 'sent', providerMessageId: providerMsgId, ipAddress });
  } catch (deliveryErr) {
    await pool.query('UPDATE otp_records SET used_at = NOW() WHERE id = $1', [inserted.rows[0].id]);
    await logOtpDelivery({ channel, recipient, purpose, providerCode, status: 'failed', errorMessage: deliveryErr.message, ipAddress });
    deliveryErr.statusCode = 502;
    throw deliveryErr;
  }

  return {
    otpId: inserted.rows[0].id,
    channel,
    expiresInSeconds: ttlSec,
    resendCooldownSeconds: cooldownSec
  };
}

async function sendTestEmailOtp({ email, ipAddress }) {
  const runtime = await getOtpRuntimeConfig();
  const testCode = generateSixDigitOtp();
  try {
    const messageId = await sendViaHostingerSmtp({ email, otp: testCode, purpose: 'admin_test', smtpRuntime: runtime.smtp });
    await logOtpDelivery({ channel: 'email', recipient: email, purpose: 'admin_test', providerCode: 'hostinger_smtp', status: 'sent', providerMessageId: messageId, ipAddress });
    return { sent: true, messageId };
  } catch (err) {
    await logOtpDelivery({ channel: 'email', recipient: email, purpose: 'admin_test', providerCode: 'hostinger_smtp', status: 'failed', errorMessage: err.message, ipAddress });
    err.statusCode = 502;
    throw err;
  }
}

async function sendTestSmsOtp({ mobile, ipAddress }) {
  const runtime = await getOtpRuntimeConfig();
  const testCode = generateSixDigitOtp();
  try {
    const messageId = await sendViaIndianDltSms({ mobile, otp: testCode, purpose: 'admin_test', smsRuntime: runtime.sms });
    await logOtpDelivery({ channel: 'sms', recipient: mobile, purpose: 'admin_test', providerCode: 'dlt_sms_primary', status: 'sent', providerMessageId: messageId, ipAddress });
    return { sent: true, messageId };
  } catch (err) {
    await logOtpDelivery({ channel: 'sms', recipient: mobile, purpose: 'admin_test', providerCode: 'dlt_sms_primary', status: 'failed', errorMessage: err.message, ipAddress });
    err.statusCode = 502;
    throw err;
  }
}

async function verifyOtp({ recipient, purpose, otp, ipAddress }) {
  const rate = await checkRateLimit(`otp_verify_ip:${ipAddress || 'unknown'}`, 30, 900);
  if (!rate.allowed) {
    const err = new Error('Brute-force protection triggered. Try again later.');
    err.statusCode = 429;
    throw err;
  }

  const res = await pool.query(
    `SELECT * FROM otp_records
     WHERE recipient = $1 AND purpose = $2 AND used_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [recipient, purpose]
  );

  if (res.rows.length === 0) {
    const err = new Error('No active OTP found. Please request a new OTP.');
    err.statusCode = 400;
    throw err;
  }

  const record = res.rows[0];
  if (new Date(record.expires_at) <= new Date()) {
    await pool.query('UPDATE otp_records SET used_at = NOW() WHERE id = $1', [record.id]);
    const err = new Error('OTP has expired. Please request a new one.');
    err.statusCode = 400;
    throw err;
  }

  if (record.attempts >= record.max_attempts) {
    await pool.query('UPDATE otp_records SET used_at = NOW() WHERE id = $1', [record.id]);
    const err = new Error('Maximum OTP verification attempts exceeded.');
    err.statusCode = 429;
    throw err;
  }

  const candidateHash = hashOtp(String(otp).trim(), record.otp_salt);
  const valid = timingSafeHexEquals(candidateHash, record.otp_hash);

  if (!valid) {
    await pool.query('UPDATE otp_records SET attempts = attempts + 1 WHERE id = $1', [record.id]);
    const remaining = record.max_attempts - (record.attempts + 1);
    const err = new Error(`Invalid OTP. ${Math.max(0, remaining)} attempt(s) remaining.`);
    err.statusCode = 401;
    throw err;
  }

  await pool.query('UPDATE otp_records SET used_at = NOW() WHERE id = $1', [record.id]);
  return { verified: true, otpId: record.id };
}

async function cleanupExpiredOtps() {
  const result = await pool.query(
    `DELETE FROM otp_records WHERE expires_at < NOW() - INTERVAL '7 days'`
  );
  return result.rowCount;
}

module.exports = {
  maskRecipient,
  getOtpRuntimeConfig,
  issueOtp,
  verifyOtp,
  sendTestEmailOtp,
  sendTestSmsOtp,
  cleanupExpiredOtps
};
