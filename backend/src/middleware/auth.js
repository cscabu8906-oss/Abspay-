const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { pool } = require('../db/pool');
const { checkRateLimit } = require('../services/redis');

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket?.remoteAddress || '';
}

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const claims = jwt.verify(token, config.jwtSecret);
    const userRes = await pool.query(
      `SELECT id, full_name, mobile, email, role, kyc_status, preferred_language, wallet_balance_paise, is_active, totp_enabled
       FROM customers WHERE id = $1`,
      [claims.sub]
    );
    if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
      return res.status(401).json({ error: 'Account inactive or not found' });
    }

    if (claims.deviceId) {
      const devRes = await pool.query(
        `SELECT is_revoked FROM devices WHERE user_id = $1 AND device_id = $2`,
        [claims.sub, claims.deviceId]
      );
      if (devRes.rows.length > 0 && devRes.rows[0].is_revoked) {
        return res.status(401).json({ error: 'Device session was revoked. Please sign in again.' });
      }
    }

    req.user = userRes.rows[0];
    req.authClaims = claims;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions' });
    }
    next();
  };
}

async function requireMasterApiClient(req, res, next) {
  const started = Date.now();
  const requestId = `req_${crypto.randomBytes(8).toString('hex')}`;
  req.requestId = requestId;
  const ip = getClientIp(req);

  try {
    const clientId = req.headers['x-client-id'];
    const timestamp = req.headers['x-timestamp'];
    const signature = req.headers['x-signature'];

    if (!clientId || !timestamp || !signature) {
      return res.status(401).json({ error: 'Missing X-Client-Id, X-Timestamp, or X-Signature headers', requestId });
    }

    const tsNum = Number(timestamp);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 300000) {
      return res.status(401).json({ error: 'HMAC timestamp expired or invalid', requestId });
    }

    const clientRes = await pool.query(
      `SELECT ac.*, c.owner_user_id, c.approval_status, c.company_name
       FROM api_clients ac
       JOIN companies c ON c.id = ac.company_id
       WHERE ac.client_id = $1`,
      [clientId]
    );

    if (clientRes.rows.length === 0) {
      return res.status(401).json({ error: 'Unknown API client', requestId });
    }

    const apiClient = clientRes.rows[0];
    if (apiClient.status !== 'active' || apiClient.approval_status !== 'approved') {
      return res.status(403).json({ error: 'API client or company is not approved/active', requestId });
    }

    // IP Whitelisting
    if (Array.isArray(apiClient.ip_whitelist) && apiClient.ip_whitelist.length > 0) {
      const normalizedIp = ip.replace(/^::ffff:/, '');
      if (!apiClient.ip_whitelist.includes(normalizedIp) && !apiClient.ip_whitelist.includes(ip)) {
        return res.status(403).json({ error: `IP ${normalizedIp} is not whitelisted`, requestId });
      }
    }

    // Rate Limiting
    const rate = await checkRateLimit(`master_api:${apiClient.id}`, apiClient.rate_limit_per_min, 60);
    if (!rate.allowed) {
      return res.status(429).json({ error: 'API client rate limit exceeded', requestId });
    }

    // Verify HMAC-SHA256(timestamp + ":" + method + ":" + originalUrl + ":" + rawBody)
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    const message = `${timestamp}:${req.method}:${req.originalUrl}:${rawBody}`;
    const expectedSig = crypto
      .createHmac('sha256', apiClient.hmac_secret_encrypted)
      .update(message)
      .digest('hex');

    const bufA = Buffer.from(expectedSig, 'utf8');
    const bufB = Buffer.from(String(signature), 'utf8');
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      return res.status(401).json({ error: 'Invalid HMAC signature', requestId });
    }

    req.apiClient = apiClient;
    res.on('finish', () => {
      pool.query(
        `INSERT INTO api_logs (api_client_id, request_id, endpoint, http_method, ip_address, idempotency_key, status_code, latency_ms)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          apiClient.id,
          requestId,
          req.originalUrl,
          req.method,
          ip || null,
          req.headers['idempotency-key'] || null,
          res.statusCode,
          Date.now() - started
        ]
      ).catch(() => {});
    });

    next();
  } catch (err) {
    return res.status(500).json({ error: err.message, requestId });
  }
}

module.exports = { getClientIp, requireAuth, requireRole, requireMasterApiClient };
