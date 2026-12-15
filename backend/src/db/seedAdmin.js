const argon2 = require('argon2');
const { authenticator } = require('otplib');
const { pool } = require('../db/pool');

async function seedMasterAdmin() {
  const mobile = process.env.ADMIN_MOBILE;
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!mobile || !email || !password) {
    console.error('Provide ADMIN_MOBILE, ADMIN_EMAIL, and ADMIN_PASSWORD env vars to bootstrap Super Admin.');
    process.exit(1);
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const totpSecret = authenticator.generateSecret();

  const existing = await pool.query(
    'SELECT id FROM customers WHERE email = $1 OR mobile = $2',
    [email, mobile]
  );

  if (existing.rows.length > 0) {
    console.log('Admin account already exists; preserving existing record.');
    process.exit(0);
  }

  await pool.query(
    `INSERT INTO customers (full_name, mobile, email, password_hash, role, kyc_status, totp_secret_encrypted, totp_enabled, is_active)
     VALUES ('ABSPAY Master Admin', $1, $2, $3, 'super_admin', 'verified', $4, TRUE, TRUE)`,
    [mobile, email, passwordHash, totpSecret]
  );

  console.log('Master Super Admin created successfully.');
  console.log('Authenticator 2FA TOTP Secret (store in Authenticator app):', totpSecret);
  process.exit(0);
}

seedMasterAdmin().catch((err) => {
  console.error(err);
  process.exit(1);
});
