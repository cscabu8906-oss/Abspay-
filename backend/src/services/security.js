const crypto = require('crypto');
const net = require('net');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { pool } = require('../db/pool');

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_DAYS = 14;
const REFRESH_COOKIE_NAME = 'abspay_rt';
const ADMIN_ROLES_SET = new Set(['super_admin', 'admin', 'finance_manager', 'support_manager', 'api_manager']);

function maskSecretValue(value, keepTail = 4) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (s.length <= keepTail + 2) return '****';
  return `${s.slice(0, Math.min(4, s.length - keepTail))}****${s.slice(-keepTail)}`;
}

function hashBackupCode(rawCode, userId) {
  const clean = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(`abspay_2fa_backup:${userId}:${clean}`)
    .digest('hex');
}

function generateBackupCodes(userId, count = 8) {
  const plainCodes = [];
  const hashedRecords = [];
  for (let i = 0; i < count; i += 1) {
    const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
    const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
    const code = `${partA}-${partB}`;
    plainCodes.push(code);
    hashedRecords.push({
      hash: hashBackupCode(code, userId),
      usedAt: null
    });
  }
  return { plainCodes, hashedRecords };
}

async function verifyAndConsumeBackupCode(dbOrClient, user, candidateCode) {
  const clean = String(candidateCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean || clean.length < 6) return false;
  const records = Array.isArray(user.backup_codes_hashes) ? user.backup_codes_hashes : [];
  if (records.length === 0) return false;

  const candidateHash = hashBackupCode(clean, user.id);
  const candBuf = Buffer.from(candidateHash, 'utf8');
  let matchedIdx = -1;

  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (!rec || rec.usedAt || !rec.hash) continue;
    const storedBuf = Buffer.from(String(rec.hash), 'utf8');
    if (storedBuf.length === candBuf.length && crypto.timingSafeEqual(storedBuf, candBuf)) {
      matchedIdx = i;
      break;
    }
  }

  if (matchedIdx < 0) return false;

  const updated = records.map((r, idx) => (idx === matchedIdx ? { ...r, usedAt: new Date().toISOString() } : r));
  await dbOrClient.query(
    `UPDATE customers SET backup_codes_hashes = $1::jsonb, updated_at = NOW() WHERE id = $2`,
    [JSON.stringify(updated), user.id]
  );
  return true;
}

function getEncryptionKeyBuffer() {
  if (!config.dataEncryptionKey) return null;
  return crypto.createHash('sha256').update(String(config.dataEncryptionKey)).digest();
}

function encryptSecret(plaintext) {
  if (!plaintext) return plaintext;
  const key = getEncryptionKeyBuffer();
  if (!key) return plaintext;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptSecret(stored) {
  if (!stored) return stored;
  const str = String(stored);
  if (!str.startsWith('enc:')) return str;
  const key = getEncryptionKeyBuffer();
  if (!key) throw new Error('DATA_ENCRYPTION_KEY is required to decrypt stored secret');
  const [, ivHex, tagHex, dataHex] = str.split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

function isPrivateOrLoopbackHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  const ipType = net.isIP(h);
  if (ipType === 4) {
    const parts = h.split('.').map(Number);
    const [a, b] = parts;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  } else if (ipType === 6) {
    if (h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('::ffff:127.')) {
      return true;
    }
  }
  return false;
}

function validateSafeWebhookUrl(rawUrl) {
  if (!rawUrl || !String(rawUrl).trim()) return '';
  let parsed;
  try {
    parsed = new URL(String(rawUrl).trim());
  } catch {
    throw Object.assign(new Error('Invalid webhook URL format.'), { statusCode: 400 });
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw Object.assign(new Error('Webhook URL must use https:// or http://'), { statusCode: 400 });
  }
  if (config.nodeEnv === 'production' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('Production webhook URLs must use https://'), { statusCode: 400 });
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw Object.assign(new Error('Webhook URL cannot target loopback, private network, or metadata addresses.'), { statusCode: 400 });
  }
  return parsed.toString();
}

function normalizeAndValidateIpList(list) {
  if (!Array.isArray(list)) {
    throw Object.assign(new Error('ipWhitelist must be an array of IP addresses.'), { statusCode: 400 });
  }
  const cleaned = [];
  for (const raw of list) {
    const ip = String(raw || '').trim();
    if (!ip) continue;
    if (net.isIP(ip) === 0) {
      throw Object.assign(new Error(`Invalid IP address in whitelist: ${ip}`), { statusCode: 400 });
    }
    if (!cleaned.includes(ip)) cleaned.push(ip);
  }
  return cleaned;
}

function hashRefreshToken(token) {
  return crypto.createHmac('sha256', config.jwtSecret).update(String(token)).digest('hex');
}

function signAccessToken(user, { sessionId, deviceId }) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      sid: sessionId,
      deviceId: deviceId || null,
      jti: crypto.randomBytes(12).toString('hex')
    },
    config.jwtSecret,
    { expiresIn: ACCESS_TOKEN_TTL }
  );
}

async function createUserSession(dbOrClient, { user, deviceId, deviceName, platform, ipAddress, userAgent, familyId = null }) {
  const rawRefreshToken = `abrt_${crypto.randomBytes(40).toString('hex')}`;
  const refreshHash = hashRefreshToken(rawRefreshToken);
  const fam = familyId || crypto.randomUUID();
  const res = await dbOrClient.query(
    `INSERT INTO user_sessions
      (user_id, family_id, refresh_token_hash, device_id, device_name, platform, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW() + ($9 || ' days')::interval)
     RETURNING id, family_id, expires_at`,
    [
      user.id,
      fam,
      refreshHash,
      deviceId || null,
      deviceName || 'ABSPAY Client',
      platform || 'web',
      ipAddress || null,
      userAgent ? String(userAgent).slice(0, 300) : null,
      REFRESH_TOKEN_TTL_DAYS
    ]
  );
  const session = res.rows[0];
  const accessToken = signAccessToken(user, { sessionId: session.id, deviceId });
  return {
    sessionId: session.id,
    familyId: session.family_id,
    accessToken,
    refreshToken: rawRefreshToken,
    expiresInSeconds: 900
  };
}

async function rotateRefreshSession(rawRefreshToken, { ipAddress, userAgent, platform }) {
  if (!rawRefreshToken) {
    throw Object.assign(new Error('Refresh token is required.'), { statusCode: 401 });
  }
  const hash = hashRefreshToken(rawRefreshToken);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const sessRes = await client.query(
      `SELECT * FROM user_sessions WHERE refresh_token_hash = $1 FOR UPDATE`,
      [hash]
    );
    if (sessRes.rows.length === 0) {
      await client.query('ROLLBACK');
      throw Object.assign(new Error('Invalid refresh session.'), { statusCode: 401 });
    }

    const sess = sessRes.rows[0];
    // Replay detection: if already rotated or revoked, revoke entire family immediately
    if (sess.rotated_at || sess.revoked_at) {
      await client.query(
        `UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, NOW()), revoke_reason = 'refresh_token_reuse_detected'
         WHERE family_id = $1`,
        [sess.family_id]
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, ip_address, severity, after_state)
         VALUES ($1, 'refresh_token_reuse_detected', 'user_session', $2, $3, 'critical', $4::jsonb)`,
        [sess.user_id, sess.family_id, ipAddress || null, JSON.stringify({ revokedFamily: true })]
      );
      await client.query('COMMIT');
      throw Object.assign(new Error('Session invalidated due to token reuse. Please sign in again.'), { statusCode: 401 });
    }

    if (new Date(sess.expires_at) <= new Date()) {
      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'expired' WHERE id = $1`,
        [sess.id]
      );
      await client.query('COMMIT');
      throw Object.assign(new Error('Refresh token expired. Please sign in again.'), { statusCode: 401 });
    }

    const userRes = await client.query(
      `SELECT id, full_name, mobile, email, role, kyc_status, preferred_language, wallet_balance_paise, is_active, totp_enabled
       FROM customers WHERE id = $1`,
      [sess.user_id]
    );
    if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'account_inactive' WHERE family_id = $1`,
        [sess.family_id]
      );
      await client.query('COMMIT');
      throw Object.assign(new Error('Account inactive or suspended.'), { statusCode: 403 });
    }

    const user = userRes.rows[0];
    const reqPlatform = platform || sess.platform || 'web';
    if (reqPlatform === 'android' && user.role !== 'retailer' && !ADMIN_ROLES_SET.has(user.role)) {
      await client.query('COMMIT');
      throw Object.assign(new Error('ABSPAY Android app is restricted to Retailer and Admin Control sessions.'), { statusCode: 403 });
    }

    if (sess.device_id) {
      const devRes = await client.query(
        `SELECT is_revoked FROM devices WHERE user_id = $1 AND device_id = $2`,
        [user.id, sess.device_id]
      );
      if (devRes.rows.length > 0 && devRes.rows[0].is_revoked) {
        await client.query(
          `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'device_revoked' WHERE id = $1`,
          [sess.id]
        );
        await client.query('COMMIT');
        throw Object.assign(new Error('Device session was revoked. Please sign in again.'), { statusCode: 401 });
      }
    }

    await client.query(
      `UPDATE user_sessions SET rotated_at = NOW(), last_used_at = NOW() WHERE id = $1`,
      [sess.id]
    );

    const nextTokens = await createUserSession(client, {
      user,
      deviceId: sess.device_id,
      deviceName: sess.device_name,
      platform: sess.platform,
      ipAddress,
      userAgent,
      familyId: sess.family_id
    });

    await client.query('COMMIT');
    return { user, ...nextTokens };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function revokeAllUserSessions(userId, reason = 'security_reset') {
  await pool.query(
    `UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, NOW()), revoke_reason = COALESCE(revoke_reason, $2)
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId, reason]
  );
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

function setRefreshCookie(res, req, refreshToken) {
  const isSecure = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || config.nodeEnv === 'production');
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite: isSecure ? 'none' : 'lax',
    path: '/api/v1/auth',
    maxAge: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
  });
}

function clearRefreshCookie(res, req) {
  const isSecure = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || config.nodeEnv === 'production');
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isSecure,
    sameSite: isSecure ? 'none' : 'lax',
    path: '/api/v1/auth'
  });
}

module.exports = {
  REFRESH_COOKIE_NAME,
  encryptSecret,
  decryptSecret,
  maskSecretValue,
  hashBackupCode,
  generateBackupCodes,
  verifyAndConsumeBackupCode,
  validateSafeWebhookUrl,
  normalizeAndValidateIpList,
  hashRefreshToken,
  signAccessToken,
  createUserSession,
  rotateRefreshSession,
  revokeAllUserSessions,
  parseCookies,
  setRefreshCookie,
  clearRefreshCookie
};
