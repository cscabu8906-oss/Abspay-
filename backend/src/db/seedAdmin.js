const argon2 = require('argon2');
const { authenticator } = require('otplib');
const { pool } = require('../db/pool');

async function seedMasterAdmin() {
  const mobile = process.env.ADMIN_MOBILE ? String(process.env.ADMIN_MOBILE).trim() : null;
  const email = process.env.ADMIN_EMAIL ? String(process.env.ADMIN_EMAIL).trim().toLowerCase() : '';
  const password = process.env.ADMIN_PASSWORD || '';
  const enable2fa = process.env.ADMIN_ENABLE_2FA === 'true';
  const forceUpdate = process.env.ADMIN_FORCE_UPDATE === 'true';

  if (!email || !password) {
    console.error('Provide ADMIN_EMAIL and ADMIN_PASSWORD env vars (and optional ADMIN_MOBILE) to bootstrap Super Admin.');
    process.exit(1);
  }

  if (password.length < 8) {
    console.error('ADMIN_PASSWORD must be at least 8 characters long.');
    process.exit(1);
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const totpSecret = authenticator.generateSecret();

  const existing = await pool.query(
    'SELECT id, email, mobile FROM customers WHERE email = $1 OR ($2::text IS NOT NULL AND mobile = $2)',
    [email, mobile]
  );

  if (existing.rows.length > 0) {
    if (!forceUpdate) {
      console.log('Admin account already exists; preserving existing record. Set ADMIN_FORCE_UPDATE=true to rotate password/role.');
      process.exit(0);
    }
    await pool.query(
      `UPDATE customers
       SET password_hash = $1,
           role = 'super_admin',
           kyc_status = 'verified',
           is_active = TRUE,
           failed_login_attempts = 0,
           locked_until = NULL,
           updated_at = NOW()
       WHERE id = $2`,
      [passwordHash, existing.rows[0].id]
    );
    console.log(`Updated Super Admin credentials for ${email}.`);
    process.exit(0);
  }

  await pool.query(
    `INSERT INTO customers (full_name, mobile, email, password_hash, role, kyc_status, totp_secret_encrypted, totp_enabled, is_active)
     VALUES ('ABSPAY Master Admin', $1, $2, $3, 'super_admin', 'verified', $4, $5, TRUE)`,
    [mobile, email, passwordHash, totpSecret, enable2fa]
  );

  console.log(`Master Super Admin created successfully for ${email}.`);
  if (enable2fa) {
    console.log('Authenticator 2FA TOTP Secret (store in Authenticator app):', totpSecret);
  } else {
    console.log('2FA is currently optional at first sign-in and can be enabled anytime inside /admin -> Security.');
  }
  process.exit(0);
}

seedMasterAdmin().catch((err) => {
  console.error(err);
  process.exit(1);
});
