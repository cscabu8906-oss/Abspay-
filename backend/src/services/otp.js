const crypto = require('crypto');
const nodemailer = require('nodemailer');
const config = require('../config/env');
const { pool } = require('../db/pool');
const { checkRateLimit } = require('./redis');

const OTP_TTL_SECONDS = 300; // 5 minutes
const RESEND_COOLDOWN_SECONDS = 45;
const MAX_ATTEMPTS = 5;

function generateSixDigitOtp() {
  // CSPRNG 6-digit OTP between 100000 and 999999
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

async function sendViaIndianDltSms({ mobile, otp, purpose }) {
  if (!config.sms.url || !config.sms.authKey || !config.sms.templateId) {
    throw new Error('DLT SMS gateway credentials are not configured on Hostinger VPS (.env)');
  }

  const response = await fetch(config.sms.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authkey: config.sms.authKey
    },
    body: JSON.stringify({
      template_id: config.sms.templateId,
      sender: config.sms.senderId,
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

async function sendViaHostingerSmtp({ email, otp, purpose }) {
  if (!config.smtp.user || !config.smtp.pass) {
    throw new Error('Hostinger SMTP credentials are not configured on VPS (.env)');
  }

  const transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass
    }
  });

  const info = await transporter.sendMail({
    from: `"ABSPAY Security" <${config.smtp.user}>`,
    to: email,
    subject: `Your ABSPAY Verification Code (${purpose.toUpperCase()})`,
    text: `Your ABSPAY 6-digit OTP is ${otp}. Valid for 5 minutes. Never share this code with anyone.`,
    html: `<div style="font-family:sans-serif;padding:24px;background:#f4f8ff;border-radius:12px;">
      <h2 style="color:#0A2472;margin:0 0 12px;">ABSPAY Verification</h2>
      <p>Use this one-time password to complete <strong>${purpose}</strong>:</p>
      <div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#1E6BFF;margin:16px 0;">${otp}</div>
      <p style="color:#475569;font-size:13px;">Expires in 5 minutes. Never share your OTP with anyone.</p>
    </div>`
  });

  return info.messageId || 'smtp_sent';
}

async function issueOtp({ channel, recipient, purpose, ipAddress, deviceFingerprint }) {
  const rate = await checkRateLimit(`otp_rate:${recipient}`, 8, 3600);
  if (!rate.allowed) {
    const err = new Error('Too many OTP requests. Please try again after 1 hour.');
    err.statusCode = 429;
    throw err;
  }

  // Enforce resend cooldown via PostgreSQL truth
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

  // Invalidate prior unused OTPs for same recipient & purpose (single-use enforcement)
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
    [channel, recipient, purpose, otpHash, salt, MAX_ATTEMPTS, OTP_TTL_SECONDS, RESEND_COOLDOWN_SECONDS, ipAddress || null, deviceFingerprint || null]
  );

  let providerMsgId = null;
  try {
    if (channel === 'sms') {
      providerMsgId = await sendViaIndianDltSms({ mobile: recipient, otp, purpose });
    } else {
      providerMsgId = await sendViaHostingerSmtp({ email: recipient, otp, purpose });
    }
    await pool.query('UPDATE otp_records SET provider_message_id = $1 WHERE id = $2', [
      providerMsgId,
      inserted.rows[0].id
    ]);
  } catch (deliveryErr) {
    // Mark unused record expired if gateway failed so user isn't stuck
    await pool.query('UPDATE otp_records SET used_at = NOW() WHERE id = $1', [inserted.rows[0].id]);
    deliveryErr.statusCode = 502;
    throw deliveryErr;
  }

  return {
    otpId: inserted.rows[0].id,
    channel,
    expiresInSeconds: OTP_TTL_SECONDS,
    resendCooldownSeconds: RESEND_COOLDOWN_SECONDS
  };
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

  // Single-use consumption
  await pool.query('UPDATE otp_records SET used_at = NOW() WHERE id = $1', [record.id]);
  return { verified: true, otpId: record.id };
}

async function cleanupExpiredOtps() {
  const result = await pool.query(
    `DELETE FROM otp_records WHERE expires_at < NOW() - INTERVAL '7 days'`
  );
  return result.rowCount;
}

module.exports = { issueOtp, verifyOtp, cleanupExpiredOtps };
