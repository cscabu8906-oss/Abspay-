const express = require('express');
const jwt = require('jsonwebtoken');
const argon2 = require('argon2');
const { authenticator } = require('otplib');
const config = require('../config/env');
const { pool, withTransaction } = require('../db/pool');
const { issueOtp, verifyOtp } = require('../services/otp');
const { sendNotification } = require('../services/fcm');
const { getClientIp, requireAuth } = require('../middleware/auth');

const router = express.Router();

function signSessionToken(user, deviceId) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      deviceId: deviceId || null
    },
    config.jwtSecret,
    { expiresIn: '7d' }
  );
}

router.post('/otp/send', async (req, res) => {
  try {
    const { channel = 'sms', recipient, purpose = 'login', deviceFingerprint } = req.body || {};
    if (!recipient || !['sms', 'email'].includes(channel)) {
      return res.status(400).json({ error: 'Valid channel (sms/email) and recipient are required.' });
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

    await verifyOtp({
      recipient: cleanRecipient,
      purpose,
      otp,
      ipAddress: ip
    });

    const user = await withTransaction(async (client) => {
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

      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, severity)
         VALUES ($1, $2, 'otp_login_success', 'customer', $3, $4, 'info')`,
        [account.id, account.role, account.id, ip || null]
      );

      return account;
    });

    const token = signSessionToken(user, deviceId);

    // Async security alert via FCM + PostgreSQL notifications
    sendNotification({
      userId: user.id,
      eventType: 'account_alert',
      title: 'New Sign-In Detected',
      body: `Signed in on ${deviceName} from ${ip || 'verified IP'}.`,
      dataPayload: { deviceId }
    }).catch(() => {});

    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        fullName: user.full_name,
        mobile: user.mobile,
        email: user.email,
        role: user.role,
        kycStatus: user.kyc_status,
        preferredLanguage: user.preferred_language,
        walletBalancePaise: Number(user.wallet_balance_paise)
      }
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

    const user = await withTransaction(async (client) => {
      const dup = await client.query(
        'SELECT id, mobile, email FROM customers WHERE mobile = $1 OR email = $2',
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

      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, severity)
         VALUES ($1, $2, 'user_signup_password', 'customer', $3, $4, 'info')`,
        [created.id, targetRole, created.id, ip || null]
      );

      return created;
    });

    const token = signSessionToken(user, deviceId);
    res.status(201).json({
      success: true,
      token,
      user: {
        id: user.id,
        fullName: user.full_name,
        mobile: user.mobile,
        email: user.email,
        role: user.role,
        kycStatus: user.kyc_status,
        preferredLanguage: user.preferred_language,
        walletBalancePaise: Number(user.wallet_balance_paise)
      }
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
             locked_until = CASE WHEN failed_login_attempts + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END
         WHERE id = $1`,
        [user.id]
      );
      return res.status(401).json({ error: 'Invalid mobile/email or password.' });
    }

    await pool.query(
      `UPDATE customers SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [user.id]
    );

    await pool.query(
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

    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, severity)
       VALUES ($1, $2, 'user_login_password', 'customer', $3, $4, 'info')`,
      [user.id, user.role, user.id, ip || null]
    );

    const token = signSessionToken(user, deviceId);
    sendNotification({
      userId: user.id,
      eventType: 'account_alert',
      title: 'Sign-In Detected',
      body: `Signed in on ${deviceName} from ${ip || 'verified IP'}.`,
      dataPayload: { deviceId }
    }).catch(() => {});

    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        fullName: user.full_name,
        mobile: user.mobile,
        email: user.email,
        role: user.role,
        kycStatus: user.kyc_status,
        preferredLanguage: user.preferred_language,
        walletBalancePaise: Number(user.wallet_balance_paise)
      }
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/admin/login', async (req, res) => {
  try {
    const { email, password, totpCode } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const ip = getClientIp(req);

    const resUser = await pool.query(
      `SELECT * FROM customers WHERE email = $1 AND role IN ('super_admin', 'company_admin')`,
      [String(email).trim().toLowerCase()]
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

    if (user.totp_enabled && user.totp_secret_encrypted) {
      if (!totpCode || !authenticator.check(String(totpCode).trim(), user.totp_secret_encrypted)) {
        return res.status(401).json({ error: 'Valid 2FA Authenticator code required.', requires2fa: true });
      }
    }

    await pool.query(
      `UPDATE customers SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = $1`,
      [user.id]
    );
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, severity)
       VALUES ($1, $2, $3, 'customer', $4, $5, 'info')`,
      [user.id, user.role, user.totp_enabled ? 'admin_login_2fa' : 'admin_login', user.id, ip || null]
    );

    const token = signSessionToken(user, 'admin-web');
    res.json({
      success: true,
      token,
      requires2faSetup: !user.totp_enabled,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        preferredLanguage: user.preferred_language,
        totpEnabled: Boolean(user.totp_enabled)
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/b2b/register', requireAuth, async (req, res) => {
  try {
    const { accountType, companyName, gstin, pan, shopName, territory, city, state, pincode } = req.body || {};
    if (!['company_admin', 'distributor', 'retailer'].includes(accountType)) {
      return res.status(400).json({ error: 'accountType must be company_admin, distributor, or retailer.' });
    }

    const result = await withTransaction(async (client) => {
      await client.query(`UPDATE customers SET role = $1, updated_at = NOW() WHERE id = $2`, [
        accountType,
        req.user.id
      ]);

      if (accountType === 'company_admin') {
        if (!companyName) throw Object.assign(new Error('companyName is required'), { statusCode: 400 });
        const comp = await client.query(
          `INSERT INTO companies (owner_user_id, company_name, gstin, pan, approval_status)
           VALUES ($1, $2, $3, $4, 'pending') RETURNING *`,
          [req.user.id, companyName, gstin || null, pan || null]
        );
        return { role: accountType, company: comp.rows[0] };
      }

      if (accountType === 'distributor') {
        const dist = await client.query(
          `INSERT INTO distributors (user_id, territory, status)
           VALUES ($1, $2, 'pending')
           ON CONFLICT (user_id) DO UPDATE SET territory = EXCLUDED.territory
           RETURNING *`,
          [req.user.id, territory || 'India']
        );
        return { role: accountType, distributor: dist.rows[0] };
      }

      const ret = await client.query(
        `INSERT INTO retailers (user_id, shop_name, city, state, pincode, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')
         ON CONFLICT (user_id) DO UPDATE SET shop_name = EXCLUDED.shop_name
         RETURNING *`,
        [req.user.id, shopName || 'Retail Outlet', city || '', state || '', pincode || '']
      );
      return { role: accountType, retailer: ret.rows[0] };
    });

    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  try {
    if (req.authClaims?.deviceId) {
      await pool.query(
        `UPDATE devices SET is_revoked = TRUE WHERE user_id = $1 AND device_id = $2`,
        [req.user.id, req.authClaims.deviceId]
      );
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/devices', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT id, device_id, device_name, platform, os_version, app_version, last_ip, is_revoked, last_active_at
     FROM devices WHERE user_id = $1 ORDER BY last_active_at DESC`,
    [req.user.id]
  );
  res.json({ devices: result.rows });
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
  await pool.query(
    `UPDATE devices SET is_revoked = TRUE WHERE id = $1 AND user_id = $2`,
    [req.params.id, req.user.id]
  );
  res.json({ success: true });
});

module.exports = router;
