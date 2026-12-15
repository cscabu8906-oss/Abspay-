const express = require('express');
const argon2 = require('argon2');
const { authenticator } = require('otplib');
const { pool, withTransaction } = require('../db/pool');
const { issueOtp, verifyOtp } = require('../services/otp');
const { sendNotification } = require('../services/fcm');
const {
  ADMIN_PANEL_ROLES,
  getClientIp,
  requireAuth,
  resolvePermissionsForRole,
  verifyCookieOriginOrXhr
} = require('../middleware/auth');
const {
  REFRESH_COOKIE_NAME,
  createUserSession,
  rotateRefreshSession,
  revokeAllUserSessions,
  verifyAndConsumeBackupCode,
  parseCookies,
  setRefreshCookie,
  clearRefreshCookie
} = require('../services/security');

const router = express.Router();

function formatUserSummary(user, permissions = {}) {
  return {
    id: user.id,
    fullName: user.full_name,
    mobile: user.mobile,
    email: user.email,
    role: user.role,
    kycStatus: user.kyc_status,
    preferredLanguage: user.preferred_language,
    walletBalancePaise: Number(user.wallet_balance_paise),
    totpEnabled: Boolean(user.totp_enabled),
    permissions
  };
}

router.post('/otp/send', async (req, res) => {
  try {
    const { channel = 'sms', recipient, purpose = 'login', deviceFingerprint } = req.body || {};
    if (!recipient || !['sms', 'email'].includes(channel)) {
      return res.status(400).json({ error: 'Valid channel (sms/email) and recipient are required.' });
    }
    if (!['login', 'register', 'password_reset', 'txn_verify'].includes(purpose)) {
      return res.status(400).json({ error: 'Unsupported OTP purpose.' });
    }
    const cleanRecipient = String(recipient).trim().toLowerCase();
    const result = await issueOtp({
      channel,
      recipient: cleanRecipient,
      purpose,
      ipAddress: getClientIp(req),
      deviceFingerprint
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.message,
      retryAfterSeconds: err.retryAfterSeconds
    });
  }
});

router.post('/otp/verify', async (req, res) => {
  try {
    const {
      channel = 'sms',
      recipient,
      otp,
      purpose = 'login',
      fullName = '',
      preferredLanguage = 'en',
      deviceId = 'web-browser',
      deviceName = 'ABSPAY Client',
      platform = 'android',
      osVersion = '',
      appVersion = '',
      fcmToken = null
    } = req.body || {};

    if (!recipient || !otp) {
      return res.status(400).json({ error: 'Recipient and 6-digit OTP are required.' });
    }

    const cleanRecipient = String(recipient).trim().toLowerCase();
    const ip = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';

    await verifyOtp({
      recipient: cleanRecipient,
      purpose,
      otp,
      ipAddress: ip
    });

    const { user, session } = await withTransaction(async (client) => {
      const existing = await client.query(
        channel === 'sms'
          ? 'SELECT * FROM customers WHERE mobile = $1'
          : 'SELECT * FROM customers WHERE email = $1',
        [cleanRecipient]
      );

      let account;
      if (existing.rows.length > 0) {
        account = existing.rows[0];
        if (!account.is_active) {
          const err = new Error('Account is suspended. Contact ABSPAY support.');
          err.statusCode = 403;
          throw err;
        }
        if (platform === 'android' && account.role !== 'retailer') {
          const err = new Error('ABSPAY Android app is strictly for Retailer accounts. Please sign in on https://www.abspay.tech.');
          err.statusCode = 403;
          throw err;
        }
        await client.query(
          'UPDATE customers SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1',
          [account.id]
        );
      } else {
        const lang = ['en', 'bn', 'hi'].includes(preferredLanguage) ? preferredLanguage : 'en';
        const initialRole = platform === 'android' ? 'retailer' : 'customer';
        const cleanFullName = String(fullName || '').trim() || (initialRole === 'retailer' ? 'ABSPAY Retailer' : 'ABSPAY User');
        const inserted = await client.query(
          `INSERT INTO customers (full_name, mobile, email, role, preferred_language, last_login_at)
           VALUES ($1, $2, $3, $4, $5, NOW())
           RETURNING *`,
          [
            cleanFullName,
            channel === 'sms' ? cleanRecipient : null,
            channel === 'email' ? cleanRecipient : null,
            initialRole,
            lang
          ]
        );
        account = inserted.rows[0];
        if (initialRole === 'retailer') {
          await client.query(
            `INSERT INTO retailers (user_id, shop_name, status)
             VALUES ($1, $2, 'pending')
             ON CONFLICT (user_id) DO NOTHING`,
            [account.id, `${cleanFullName} Outlet`]
          );
        }
      }

      await client.query(
        `INSERT INTO devices (user_id, device_id, device_name, platform, os_version, app_version, fcm_token, last_ip, is_revoked, last_active_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE, NOW())
         ON CONFLICT (user_id, device_id) DO UPDATE SET
           device_name = EXCLUDED.device_name,
           os_version = EXCLUDED.os_version,
           app_version = EXCLUDED.app_version,
           fcm_token = COALESCE(EXCLUDED.fcm_token, devices.fcm_token),
           last_ip = EXCLUDED.last_ip,
           is_revoked = FALSE,
           last_active_at = NOW()`,
        [account.id, deviceId, deviceName, platform, osVersion, appVersion, fcmToken, ip || null]
      );

      const createdSession = await createUserSession(client, {
        user: account,
        deviceId,
        deviceName,
        platform,
        ipAddress: ip,
        userAgent
      });

      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, severity)
         VALUES ($1, $2, 'otp_login_success', 'customer', $3, $4, $5, 'info')`,
        [account.id, account.role, account.id, ip || null, userAgent]
      );

      return { user: account, session: createdSession };
    });

    const permissions = await resolvePermissionsForRole(user.role);
    if (platform === 'web') {
      setRefreshCookie(res, req, session.refreshToken);
    }

    sendNotification({
      userId: user.id,
      eventType: 'account_alert',
      title: 'New Sign-In Detected',
      body: `Signed in on ${deviceName} from ${ip || 'verified IP'}.`,
      dataPayload: { deviceId }
    }).catch(() => {});

    res.json({
      success: true,
      token: session.accessToken,
      refreshToken: session.refreshToken,
      expiresInSeconds: session.expiresInSeconds,
      user: formatUserSummary(user, permissions)
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/register', async (req, res) => {
  try {
    const {
      fullName = '',
      shopName = '',
      city = '',
      state = '',
      pincode = '',
      accountType = '',
      mobile = '',
      email = '',
      password = '',
      preferredLanguage = 'en',
      deviceId = 'web-browser',
      deviceName = 'ABSPAY Client',
      platform = 'android',
      osVersion = '',
      appVersion = '',
      fcmToken = null
    } = req.body || {};

    const cleanName = String(fullName).trim();
    const cleanShop = String(shopName).trim();
    const cleanMobile = String(mobile).replace(/\D/g, '').slice(-10);
    const cleanEmail = String(email).trim().toLowerCase();
    const rawPassword = String(password);
    // Strict anti-escalation: public registration can ONLY create 'retailer' (on Android or explicit retailer) or 'customer'
    const targetRole = (platform === 'android' || accountType === 'retailer') ? 'retailer' : 'customer';

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Full name is required (at least 2 characters).' });
    }
    if (cleanMobile.length !== 10) {
      return res.status(400).json({ error: 'Valid 10-digit mobile number is required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Valid email ID is required.' });
    }
    if (rawPassword.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const passwordHash = await argon2.hash(rawPassword, { type: argon2.argon2id });
    const lang = ['en', 'bn', 'hi'].includes(preferredLanguage) ? preferredLanguage : 'en';
    const ip = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';

    const { user, session } = await withTransaction(async (client) => {
      const dup = await client.query(
        'SELECT id FROM customers WHERE mobile = $1 OR email = $2',
        [cleanMobile, cleanEmail]
      );
      if (dup.rows.length > 0) {
        const err = new Error('An account with this mobile number or email ID already exists. Please sign in.');
        err.statusCode = 409;
        throw err;
      }

      const inserted = await client.query(
        `INSERT INTO customers (full_name, mobile, email, password_hash, role, preferred_language, last_login_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         RETURNING *`,
        [cleanName, cleanMobile, cleanEmail, passwordHash, targetRole, lang]
      );
      const created = inserted.rows[0];

      if (targetRole === 'retailer') {
        await client.query(
          `INSERT INTO retailers (user_id, shop_name, city, state, pincode, status)
           VALUES ($1, $2, $3, $4, $5, 'pending')
           ON CONFLICT (user_id) DO NOTHING`,
          [created.id, cleanShop || `${cleanName} Outlet`, String(city).trim(), String(state).trim(), String(pincode).trim()]
        );
      }

      await client.query(
        `INSERT INTO devices (user_id, device_id, device_name, platform, os_version, app_version, fcm_token, last_ip, is_revoked, last_active_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE, NOW())
         ON CONFLICT (user_id, device_id) DO UPDATE SET
           device_name = EXCLUDED.device_name,
           fcm_token = COALESCE(EXCLUDED.fcm_token, devices.fcm_token),
           last_ip = EXCLUDED.last_ip,
           is_revoked = FALSE,
           last_active_at = NOW()`,
        [created.id, deviceId, deviceName, platform, osVersion, appVersion, fcmToken, ip || null]
      );

      const createdSession = await createUserSession(client, {
        user: created,
        deviceId,
        deviceName,
        platform,
        ipAddress: ip,
        userAgent
      });

      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, severity)
         VALUES ($1, $2, 'user_signup_password', 'customer', $3, $4, $5, 'info')`,
        [created.id, targetRole, created.id, ip || null, userAgent]
      );

      return { user: created, session: createdSession };
    });

    const permissions = await resolvePermissionsForRole(user.role);
    if (platform === 'web') {
      setRefreshCookie(res, req, session.refreshToken);
    }

    res.status(201).json({
      success: true,
      token: session.accessToken,
      refreshToken: session.refreshToken,
      expiresInSeconds: session.expiresInSeconds,
      user: formatUserSummary(user, permissions)
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const {
      identifier = '',
      password = '',
      deviceId = 'web-browser',
      deviceName = 'ABSPAY Client',
      platform = 'android',
      osVersion = '',
      appVersion = '',
      fcmToken = null
    } = req.body || {};

    const rawId = String(identifier).trim().toLowerCase();
    const rawPass = String(password);
    if (!rawId || !rawPass) {
      return res.status(400).json({ error: 'Mobile number or email ID and password are required.' });
    }

    const digits = rawId.replace(/\D/g, '').slice(-10);
    const ip = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';

    const resUser = await pool.query(
      `SELECT * FROM customers WHERE email = $1 OR ($2 <> '' AND mobile = $2) LIMIT 1`,
      [rawId, digits]
    );
    if (resUser.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid mobile/email or password.' });
    }

    const user = resUser.rows[0];
    if (!user.is_active) {
      return res.status(403).json({ error: 'Account is suspended. Contact ABSPAY support.' });
    }
    if (platform === 'android' && user.role !== 'retailer') {
      return res.status(403).json({ error: 'ABSPAY Android app is strictly for Retailer accounts. Use https://www.abspay.tech for Customer, Distributor, or Admin access.' });
    }
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      return res.status(423).json({ error: 'Account temporarily locked after repeated failed attempts. Try again in 15 minutes.' });
    }

    const valid = user.password_hash ? await argon2.verify(user.password_hash, rawPass) : false;
    if (!valid) {
      await pool.query(
        `UPDATE customers
         SET failed_login_attempts = failed_login_attempts + 1,
             locked_until = CASE WHEN failed_login_attempts + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END,
             suspicious_flag = CASE WHEN failed_login_attempts + 1 >= 5 THEN TRUE ELSE suspicious_flag END,
             suspicious_reason = CASE WHEN failed_login_attempts + 1 >= 5 THEN 'Repeated failed password login attempts' ELSE suspicious_reason END
         WHERE id = $1`,
        [user.id]
      );
      await pool.query(
        `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, severity)
         VALUES ($1, $2, 'login_failed_password', 'customer', $3, $4, $5, 'warning')`,
        [user.id, user.role, user.id, ip || null, userAgent]
      );
      return res.status(401).json({ error: 'Invalid mobile/email or password.' });
    }

    const session = await withTransaction(async (client) => {
      await client.query(
        `UPDATE customers SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [user.id]
      );

      await client.query(
        `INSERT INTO devices (user_id, device_id, device_name, platform, os_version, app_version, fcm_token, last_ip, is_revoked, last_active_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE, NOW())
         ON CONFLICT (user_id, device_id) DO UPDATE SET
           device_name = EXCLUDED.device_name,
           os_version = EXCLUDED.os_version,
           app_version = EXCLUDED.app_version,
           fcm_token = COALESCE(EXCLUDED.fcm_token, devices.fcm_token),
           last_ip = EXCLUDED.last_ip,
           is_revoked = FALSE,
           last_active_at = NOW()`,
        [user.id, deviceId, deviceName, platform, osVersion, appVersion, fcmToken, ip || null]
      );

      const s = await createUserSession(client, {
        user,
        deviceId,
        deviceName,
        platform,
        ipAddress: ip,
        userAgent
      });

      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, severity)
         VALUES ($1, $2, 'user_login_password', 'customer', $3, $4, $5, 'info')`,
        [user.id, user.role, user.id, ip || null, userAgent]
      );
      return s;
    });

    const permissions = await resolvePermissionsForRole(user.role);
    if (platform === 'web') {
      setRefreshCookie(res, req, session.refreshToken);
    }

    sendNotification({
      userId: user.id,
      eventType: 'account_alert',
      title: 'Sign-In Detected',
      body: `Signed in on ${deviceName} from ${ip || 'verified IP'}.`,
      dataPayload: { deviceId }
    }).catch(() => {});

    res.json({
      success: true,
      token: session.accessToken,
      refreshToken: session.refreshToken,
      expiresInSeconds: session.expiresInSeconds,
      user: formatUserSummary(user, permissions)
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Forgot Password - Request OTP (Hostinger VPS DLT SMS or SMTP)
router.post('/forgot-password', async (req, res) => {
  try {
    const { channel = 'sms', recipient } = req.body || {};
    if (!recipient || !['sms', 'email'].includes(channel)) {
      return res.status(400).json({ error: 'Valid channel (sms/email) and registered mobile/email are required.' });
    }
    const cleanRecipient = String(recipient).trim().toLowerCase();
    const userRes = await pool.query(
      channel === 'sms'
        ? `SELECT id, is_active FROM customers WHERE mobile = $1`
        : `SELECT id, is_active FROM customers WHERE email = $1`,
      [channel === 'sms' ? cleanRecipient.replace(/\D/g, '').slice(-10) : cleanRecipient]
    );
    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'No ABSPAY account found for this mobile number or email ID.' });
    }
    if (!userRes.rows[0].is_active) {
      return res.status(403).json({ error: 'Account is suspended. Contact ABSPAY support.' });
    }

    const normalizedRec = channel === 'sms' ? cleanRecipient.replace(/\D/g, '').slice(-10) : cleanRecipient;
    const result = await issueOtp({
      channel,
      recipient: normalizedRec,
      purpose: 'password_reset',
      ipAddress: getClientIp(req),
      deviceFingerprint: req.headers['user-agent'] || ''
    });

    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.message,
      retryAfterSeconds: err.retryAfterSeconds
    });
  }
});

// Reset Password with Verified OTP + Revoke All Prior Sessions
router.post('/reset-password', async (req, res) => {
  try {
    const { channel = 'sms', recipient, otp, newPassword } = req.body || {};
    if (!recipient || !otp || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'Recipient, 6-digit OTP, and new password (min 8 characters) are required.' });
    }
    const cleanRecipient = channel === 'sms'
      ? String(recipient).replace(/\D/g, '').slice(-10)
      : String(recipient).trim().toLowerCase();
    const ip = getClientIp(req);

    await verifyOtp({
      recipient: cleanRecipient,
      purpose: 'password_reset',
      otp,
      ipAddress: ip
    });

    const userRes = await pool.query(
      channel === 'sms'
        ? `SELECT id FROM customers WHERE mobile = $1`
        : `SELECT id FROM customers WHERE email = $1`,
      [cleanRecipient]
    );
    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const userId = userRes.rows[0].id;
    const newHash = await argon2.hash(String(newPassword), { type: argon2.argon2id });
    await pool.query(
      `UPDATE customers SET password_hash = $1, failed_login_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE id = $2`,
      [newHash, userId]
    );
    await revokeAllUserSessions(userId, 'password_reset');
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, ip_address, severity)
       VALUES ($1, 'password_reset_otp', 'customer', $1, $2, 'warning')`,
      [userId, ip || null]
    );

    res.json({ success: true, message: 'Password updated and all prior sessions revoked. Please sign in.' });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Refresh Token Rotation (web cookie or mobile JSON refreshToken)
router.post('/refresh', verifyCookieOriginOrXhr, async (req, res) => {
  try {
    const cookies = parseCookies(req);
    const rawRefreshToken = req.body?.refreshToken || cookies[REFRESH_COOKIE_NAME];
    if (!rawRefreshToken) {
      return res.status(401).json({ error: 'No active refresh session.' });
    }

    const rotated = await rotateRefreshSession(rawRefreshToken, {
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'] || '',
      platform: req.body?.platform || (req.body?.refreshToken ? 'android' : 'web')
    });

    const permissions = await resolvePermissionsForRole(rotated.user.role);
    if (!req.body?.refreshToken) {
      setRefreshCookie(res, req, rotated.refreshToken);
    }

    res.json({
      success: true,
      token: rotated.accessToken,
      refreshToken: rotated.refreshToken,
      expiresInSeconds: rotated.expiresInSeconds,
      user: formatUserSummary(rotated.user, permissions)
    });
  } catch (err) {
    clearRefreshCookie(res, req);
    res.status(err.statusCode || 401).json({ error: err.message });
  }
});

router.post('/admin/login', async (req, res) => {
  try {
    const {
      email,
      password,
      totpCode,
      backupCode,
      deviceId = 'admin-web',
      deviceName = 'Admin Console',
      platform = 'web',
      osVersion = '',
      appVersion = '',
      fcmToken = null
    } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const cleanPlatform = platform === 'android' ? 'android' : 'web';
    const ip = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';

    const resUser = await pool.query(
      `SELECT * FROM customers WHERE email = $1 AND role = ANY($2::text[])`,
      [String(email).trim().toLowerCase(), ADMIN_PANEL_ROLES]
    );
    if (resUser.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid admin credentials.' });
    }
    const user = resUser.rows[0];
    if (!user.is_active) {
      return res.status(403).json({ error: 'Admin account is suspended.' });
    }
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      return res.status(423).json({ error: 'Admin account temporarily locked due to failed attempts.' });
    }

    const passwordValid = user.password_hash ? await argon2.verify(user.password_hash, password) : false;
    if (!passwordValid) {
      await pool.query(
        `UPDATE customers
         SET failed_login_attempts = failed_login_attempts + 1,
             locked_until = CASE WHEN failed_login_attempts + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END
         WHERE id = $1`,
        [user.id]
      );
      return res.status(401).json({ error: 'Invalid admin credentials.' });
    }

    let usedBackupCode = false;
    if (user.totp_enabled && user.totp_secret_encrypted) {
      const codeInput = String(totpCode || '').trim();
      const backupInput = String(backupCode || (codeInput.includes('-') || codeInput.length >= 8 ? codeInput : '')).trim();
      const totpOk = codeInput.length === 6 && authenticator.check(codeInput, user.totp_secret_encrypted);
      if (!totpOk) {
        if (backupInput) {
          usedBackupCode = await verifyAndConsumeBackupCode(pool, user, backupInput);
        }
        if (!usedBackupCode) {
          return res.status(401).json({ error: 'Valid 2FA Authenticator code or single-use backup code required.', requires2fa: true });
        }
      }
    }

    const session = await withTransaction(async (client) => {
      await client.query(
        `UPDATE customers SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = $1`,
        [user.id]
      );
      if (cleanPlatform === 'android') {
        await client.query(
          `INSERT INTO devices (user_id, device_id, device_name, platform, os_version, app_version, fcm_token, last_ip, is_revoked, last_active_at)
           VALUES ($1, $2, $3, 'android', $4, $5, $6, $7, FALSE, NOW())
           ON CONFLICT (user_id, device_id) DO UPDATE SET
             device_name = EXCLUDED.device_name,
             os_version = EXCLUDED.os_version,
             app_version = EXCLUDED.app_version,
             fcm_token = COALESCE(EXCLUDED.fcm_token, devices.fcm_token),
             last_ip = EXCLUDED.last_ip,
             is_revoked = FALSE,
             last_active_at = NOW()`,
          [user.id, deviceId, deviceName, osVersion, appVersion, fcmToken, ip || null]
        );
      }
      const s = await createUserSession(client, {
        user,
        deviceId: cleanPlatform === 'android' ? deviceId : 'admin-web',
        deviceName: cleanPlatform === 'android' ? deviceName : 'Admin Web Console',
        platform: cleanPlatform,
        ipAddress: ip,
        userAgent
      });
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, severity)
         VALUES ($1, $2, $3, 'customer', $4, $5, $6, $7)`,
        [
          user.id,
          user.role,
          usedBackupCode ? 'admin_login_backup_code' : (user.totp_enabled ? 'admin_login_2fa' : 'admin_login'),
          user.id,
          ip || null,
          userAgent,
          usedBackupCode ? 'warning' : 'info'
        ]
      );
      return s;
    });

    const permissions = await resolvePermissionsForRole(user.role);
    if (cleanPlatform === 'web') {
      setRefreshCookie(res, req, session.refreshToken);
    }

    res.json({
      success: true,
      token: session.accessToken,
      refreshToken: session.refreshToken,
      expiresInSeconds: session.expiresInSeconds,
      requires2faSetup: !user.totp_enabled,
      user: formatUserSummary(user, permissions)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/b2b/register', requireAuth, async (req, res) => {
  try {
    const { accountType, companyName, gstin, pan, shopName, territory, city, state, pincode } = req.body || {};
    const normalizedType = accountType === 'company_admin' ? 'company' : accountType;
    if (!['company', 'distributor', 'retailer'].includes(normalizedType)) {
      return res.status(400).json({ error: 'accountType must be company, distributor, or retailer.' });
    }
    // Block self-escalation from admin roles or replacing admin roles
    if (ADMIN_PANEL_ROLES.includes(req.user.role)) {
      return res.status(403).json({ error: 'Admin panel accounts cannot downgrade via B2B onboarding.' });
    }

    const result = await withTransaction(async (client) => {
      if (normalizedType === 'company') {
        if (!companyName) throw Object.assign(new Error('companyName is required'), { statusCode: 400 });
        await client.query(`UPDATE customers SET role = 'company', updated_at = NOW() WHERE id = $1`, [req.user.id]);
        const comp = await client.query(
          `INSERT INTO companies (owner_user_id, company_name, gstin, pan, approval_status)
           VALUES ($1, $2, $3, $4, 'pending') RETURNING *`,
          [req.user.id, companyName, gstin || null, pan || null]
        );
        return { role: 'company', company: comp.rows[0] };
      }

      if (normalizedType === 'distributor') {
        await client.query(`UPDATE customers SET role = 'distributor', updated_at = NOW() WHERE id = $1`, [req.user.id]);
        const dist = await client.query(
          `INSERT INTO distributors (user_id, territory, status)
           VALUES ($1, $2, 'pending')
           ON CONFLICT (user_id) DO UPDATE SET territory = EXCLUDED.territory
           RETURNING *`,
          [req.user.id, territory || 'India']
        );
        return { role: 'distributor', distributor: dist.rows[0] };
      }

      await client.query(`UPDATE customers SET role = 'retailer', updated_at = NOW() WHERE id = $1`, [req.user.id]);
      const ret = await client.query(
        `INSERT INTO retailers (user_id, shop_name, city, state, pincode, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')
         ON CONFLICT (user_id) DO UPDATE SET
           shop_name = COALESCE(NULLIF(EXCLUDED.shop_name, ''), retailers.shop_name),
           city = COALESCE(NULLIF(EXCLUDED.city, ''), retailers.city),
           state = COALESCE(NULLIF(EXCLUDED.state, ''), retailers.state),
           pincode = COALESCE(NULLIF(EXCLUDED.pincode, ''), retailers.pincode),
           updated_at = NOW()
         RETURNING *`,
        [req.user.id, shopName || 'Retail Outlet', city || '', state || '', pincode || '']
      );
      return { role: 'retailer', retailer: ret.rows[0] };
    });

    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  try {
    if (req.authClaims?.sid) {
      await pool.query(
        `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'user_logout' WHERE id = $1 AND user_id = $2`,
        [req.authClaims.sid, req.user.id]
      );
    }
    if (req.authClaims?.deviceId) {
      await pool.query(
        `UPDATE devices SET is_revoked = TRUE WHERE user_id = $1 AND device_id = $2`,
        [req.user.id, req.authClaims.deviceId]
      );
    }
    clearRefreshCookie(res, req);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/devices', requireAuth, async (req, res) => {
  const [devicesRes, sessionsRes] = await Promise.all([
    pool.query(
      `SELECT id, device_id, device_name, platform, os_version, app_version, last_ip, is_revoked, last_active_at
       FROM devices WHERE user_id = $1 ORDER BY last_active_at DESC`,
      [req.user.id]
    ),
    pool.query(
      `SELECT id, device_name, platform, ip_address, last_used_at, created_at, revoked_at
       FROM user_sessions WHERE user_id = $1 AND rotated_at IS NULL ORDER BY created_at DESC LIMIT 20`,
      [req.user.id]
    )
  ]);
  res.json({ devices: devicesRes.rows, activeSessions: sessionsRes.rows });
});

router.post('/devices/fcm-token', requireAuth, async (req, res) => {
  const { deviceId, fcmToken, deviceName = 'Android Device' } = req.body || {};
  if (!deviceId || !fcmToken) {
    return res.status(400).json({ error: 'deviceId and fcmToken are required.' });
  }
  await pool.query(
    `INSERT INTO devices (user_id, device_id, device_name, platform, fcm_token, last_ip, is_revoked, last_active_at)
     VALUES ($1, $2, $3, 'android', $4, $5, FALSE, NOW())
     ON CONFLICT (user_id, device_id) DO UPDATE SET
       fcm_token = EXCLUDED.fcm_token,
       last_active_at = NOW(),
       is_revoked = FALSE`,
    [req.user.id, deviceId, deviceName, fcmToken, getClientIp(req) || null]
  );
  res.json({ success: true });
});

router.delete('/devices/:id', requireAuth, async (req, res) => {
  const updated = await pool.query(
    `UPDATE devices SET is_revoked = TRUE WHERE id = $1 AND user_id = $2 RETURNING device_id`,
    [req.params.id, req.user.id]
  );
  if (updated.rows.length > 0) {
    await pool.query(
      `UPDATE user_sessions SET revoked_at = NOW(), revoke_reason = 'device_revoked'
       WHERE user_id = $1 AND device_id = $2 AND revoked_at IS NULL`,
      [req.user.id, updated.rows[0].device_id]
    );
  }
  res.json({ success: true });
});

module.exports = router;
