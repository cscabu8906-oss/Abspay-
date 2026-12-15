const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { pool } = require('../db/pool');
const { checkRateLimit } = require('../services/redis');
const { decryptSecret } = require('../services/security');

const ADMIN_PANEL_ROLES = ['super_admin', 'admin', 'finance_manager', 'support_manager', 'api_manager'];

const DEFAULT_ROLE_PERMISSIONS = {
  super_admin: {
    'admin.dashboard.view': true,
    'admin.users.view': true,
    'admin.users.manage': true,
    'admin.distributors.view': true,
    'admin.distributors.manage': true,
    'admin.super_distributors.view': true,
    'admin.super_distributors.manage': true,
    'admin.partners.view': true,
    'admin.partners.manage': true,
    'admin.services.manage': true,
    'admin.wallet.view': true,
    'admin.wallet.adjust': true,
    'admin.transactions.view': true,
    'admin.transactions.reconcile': true,
    'admin.refunds.process': true,
    'admin.settlements.process': true,
    'admin.commissions.manage': true,
    'admin.api.manage': true,
    'admin.gateways.manage': true,
    'admin.otp.manage': true,
    'admin.security.2fa.manage': true,
    'admin.support.manage': true,
    'admin.roles.manage': true,
    'admin.audit.view': true,
    'admin.db.monitor': true,
    'admin.reports.export': true,
    'portal.recharge': true,
    'portal.bbps': true,
    'portal.wallet': true,
    'portal.reports': true,
    'portal.api_dashboard': true
  },
  admin: {
    'admin.dashboard.view': true,
    'admin.users.view': true,
    'admin.users.manage': true,
    'admin.distributors.view': true,
    'admin.distributors.manage': true,
    'admin.super_distributors.view': true,
    'admin.super_distributors.manage': true,
    'admin.partners.view': true,
    'admin.partners.manage': true,
    'admin.services.manage': true,
    'admin.wallet.view': true,
    'admin.wallet.adjust': true,
    'admin.transactions.view': true,
    'admin.transactions.reconcile': true,
    'admin.refunds.process': true,
    'admin.settlements.process': true,
    'admin.commissions.manage': true,
    'admin.api.manage': true,
    'admin.gateways.manage': true,
    'admin.otp.manage': true,
    'admin.security.2fa.manage': true,
    'admin.support.manage': true,
    'admin.roles.manage': false,
    'admin.audit.view': true,
    'admin.db.monitor': true,
    'admin.reports.export': true,
    'portal.recharge': true,
    'portal.bbps': true,
    'portal.wallet': true,
    'portal.reports': true
  },
  finance_manager: {
    'admin.dashboard.view': true,
    'admin.users.view': true,
    'admin.distributors.view': true,
    'admin.super_distributors.view': true,
    'admin.wallet.view': true,
    'admin.wallet.adjust': true,
    'admin.transactions.view': true,
    'admin.transactions.reconcile': true,
    'admin.refunds.process': true,
    'admin.settlements.process': true,
    'admin.commissions.manage': true,
    'admin.gateways.manage': true,
    'admin.audit.view': true,
    'admin.db.monitor': true,
    'admin.reports.export': true
  },
  support_manager: {
    'admin.dashboard.view': true,
    'admin.users.view': true,
    'admin.transactions.view': true,
    'admin.support.manage': true
  },
  api_manager: {
    'admin.dashboard.view': true,
    'admin.users.view': true,
    'admin.partners.view': true,
    'admin.partners.manage': true,
    'admin.services.manage': true,
    'admin.api.manage': true,
    'admin.transactions.view': true,
    'admin.audit.view': true,
    'admin.db.monitor': true
  },
  company: {
    'portal.recharge': true,
    'portal.bbps': true,
    'portal.wallet': true,
    'portal.reports': true,
    'portal.api_dashboard': true,
    'portal.settlements': true
  },
  company_admin: {
    'portal.recharge': true,
    'portal.bbps': true,
    'portal.wallet': true,
    'portal.reports': true,
    'portal.api_dashboard': true,
    'portal.settlements': true
  },
  super_distributor: {
    'portal.recharge': true,
    'portal.bbps': true,
    'portal.wallet': true,
    'portal.reports': true,
    'portal.settlements': true
  },
  distributor: {
    'portal.recharge': true,
    'portal.bbps': true,
    'portal.wallet': true,
    'portal.reports': true,
    'portal.settlements': true
  },
  sub_api_partner: {
    'portal.recharge': true,
    'portal.bbps': true,
    'portal.wallet': true,
    'portal.reports': true,
    'portal.api_dashboard': true,
    'portal.settlements': true
  },
  retailer: {
    'portal.recharge': true,
    'portal.bbps': true,
    'portal.wallet': true,
    'portal.reports': true,
    'portal.settlements': true
  },
  customer: {
    'portal.recharge': true,
    'portal.bbps': true,
    'portal.wallet': true,
    'portal.reports': true
  }
};

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket?.remoteAddress || '';
}

function normalizeRoleAlias(role) {
  return role === 'company_admin' ? 'company' : role;
}

async function resolvePermissionsForRole(role) {
  const base = { ...(DEFAULT_ROLE_PERMISSIONS[role] || DEFAULT_ROLE_PERMISSIONS.customer) };
  try {
    const res = await pool.query(`SELECT permissions FROM role_permissions WHERE role = $1 LIMIT 1`, [role]);
    if (res.rows.length > 0 && res.rows[0].permissions && typeof res.rows[0].permissions === 'object') {
      return { ...base, ...res.rows[0].permissions };
    }
  } catch {
    // fallback safely if table not migrated yet
  }
  return base;
}

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const claims = jwt.verify(token, config.jwtSecret);
    const userRes = await pool.query(
      `SELECT id, full_name, mobile, email, role, kyc_status, preferred_language, wallet_balance_paise,
              is_active, totp_enabled, daily_txn_limit_paise, per_txn_limit_paise, suspicious_flag, created_at
       FROM customers WHERE id = $1`,
      [claims.sub]
    );
    if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
      return res.status(401).json({ error: 'Account inactive, suspended, or not found' });
    }

    // Immediate revocation check against user_sessions when sid is present
    if (claims.sid) {
      const sessRes = await pool.query(
        `SELECT revoked_at, expires_at FROM user_sessions WHERE id = $1 AND user_id = $2`,
        [claims.sid, claims.sub]
      );
      if (sessRes.rows.length === 0 || sessRes.rows[0].revoked_at || new Date(sessRes.rows[0].expires_at) <= new Date()) {
        return res.status(401).json({ error: 'Session revoked or expired. Please sign in again.' });
      }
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

    const user = userRes.rows[0];
    req.user = user;
    req.authClaims = claims;
    req.permissions = await resolvePermissionsForRole(user.role);
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const normalizedAllowed = new Set(allowedRoles.map(normalizeRoleAlias));
    const userRole = normalizeRoleAlias(req.user.role);
    if (!allowedRoles.includes(req.user.role) && !normalizedAllowed.has(userRole)) {
      return res.status(403).json({ error: 'Insufficient role permissions' });
    }
    next();
  };
}

function requirePermission(...anyOfPermissions) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.user.role === 'super_admin') {
      return next();
    }
    const perms = req.permissions || {};
    const granted = anyOfPermissions.some((p) => perms[p] === true);
    if (!granted) {
      return res.status(403).json({ error: `Permission denied: requires ${anyOfPermissions.join(' or ')}` });
    }
    next();
  };
}

function verifyCookieOriginOrXhr(req, res, next) {
  const hasXhr = req.headers['x-requested-with'] === 'XMLHttpRequest';
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (hasXhr) return next();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return next();
    } catch {}
  }
  // Allow mobile/API clients sending JSON refreshToken explicitly in body without cookie auth
  if (req.body && req.body.refreshToken && !req.headers.cookie) {
    return next();
  }
  return res.status(403).json({ error: 'CSRF check failed: missing X-Requested-With or matching Origin' });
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
      `SELECT ac.*, c.owner_user_id, c.approval_status, c.company_name, u.is_active AS owner_active
       FROM api_clients ac
       JOIN companies c ON c.id = ac.company_id
       JOIN customers u ON u.id = c.owner_user_id
       WHERE ac.client_id = $1`,
      [clientId]
    );

    if (clientRes.rows.length === 0) {
      return res.status(401).json({ error: 'Unknown API client', requestId });
    }

    const apiClient = clientRes.rows[0];
    if (apiClient.status !== 'active' || apiClient.approval_status !== 'approved' || !apiClient.owner_active) {
      return res.status(403).json({ error: 'API client, company, or owner account is not approved/active', requestId });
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

    const hmacKey = decryptSecret(apiClient.hmac_secret_encrypted);
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    const message = `${timestamp}:${req.method}:${req.originalUrl}:${rawBody}`;
    const expectedSig = crypto
      .createHmac('sha256', hmacKey)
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

module.exports = {
  ADMIN_PANEL_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  getClientIp,
  normalizeRoleAlias,
  resolvePermissionsForRole,
  requireAuth,
  requireRole,
  requirePermission,
  verifyCookieOriginOrXhr,
  requireMasterApiClient
};
