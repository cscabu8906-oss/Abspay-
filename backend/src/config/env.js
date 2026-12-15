require('dotenv').config();

const crypto = require('crypto');

function requireOrWarn(name, fallback) {
  const val = process.env[name];
  if (!val && process.env.NODE_ENV === 'production') {
    console.warn(`[ABSPAY CONFIG WARNING] Missing production env var: ${name}`);
  }
  return val || fallback;
}

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '4000', 10),
  appBaseUrl: process.env.APP_BASE_URL || 'http://localhost:4000',
  webOrigin: process.env.WEB_ORIGIN || '*',
  databaseUrl: process.env.DATABASE_URL || 'postgresql://abspay_user:abspay@127.0.0.1:5432/abspay_prod',
  redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  jwtSecret: requireOrWarn('JWT_SECRET', crypto.randomBytes(32).toString('hex')),
  otpHmacSecret: requireOrWarn('OTP_HMAC_SECRET', crypto.randomBytes(32).toString('hex')),
  dataEncryptionKey: process.env.DATA_ENCRYPTION_KEY || '',
  firebaseServiceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '',
  sms: {
    url: process.env.DLT_SMS_PROVIDER_URL || '',
    authKey: process.env.DLT_SMS_AUTH_KEY || '',
    senderId: process.env.DLT_SMS_SENDER_ID || 'ABSPAY',
    templateId: process.env.DLT_SMS_TEMPLATE_ID || '',
    entityId: process.env.DLT_ENTITY_ID || ''
  },
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.hostinger.com',
    port: parseInt(process.env.SMTP_PORT || '465', 10),
    secure: process.env.SMTP_SECURE !== 'false',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || ''
  },
  paymentGateway: {
    provider: process.env.PG_PROVIDER || 'razorpay',
    baseUrl: process.env.PG_BASE_URL || 'https://api.razorpay.com/v1',
    keyId: process.env.PG_KEY_ID || '',
    keySecret: process.env.PG_KEY_SECRET || '',
    webhookSecret: process.env.PG_WEBHOOK_SECRET || ''
  },
  rechargeProvider: {
    url: process.env.RECHARGE_PROVIDER_URL || '',
    apiKey: process.env.RECHARGE_PROVIDER_API_KEY || '',
    webhookSecret: process.env.RECHARGE_PROVIDER_WEBHOOK_SECRET || ''
  },
  bbpsProvider: {
    url: process.env.BBPS_PROVIDER_URL || '',
    apiKey: process.env.BBPS_PROVIDER_API_KEY || '',
    agentId: process.env.BBPS_AGENT_ID || ''
  }
};
