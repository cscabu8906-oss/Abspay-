const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// ---- Stub external packages (dotenv, jsonwebtoken, ioredis) and DB pool before loading backend modules ----
const envStubPath = require.resolve('../src/config/env');
const poolStubPath = require.resolve('../src/db/pool');
const redisStubPath = require.resolve('../src/services/redis');

process.env.JWT_SECRET = 'test_jwt_secret_minimum_32_characters_long_abspay';
process.env.DATA_ENCRYPTION_KEY = 'test_aes_gcm_encryption_key_abspay';
process.env.NODE_ENV = 'test';

require.cache[envStubPath] = {
  id: envStubPath,
  filename: envStubPath,
  loaded: true,
  exports: {
    nodeEnv: 'test',
    jwtSecret: process.env.JWT_SECRET,
    dataEncryptionKey: process.env.DATA_ENCRYPTION_KEY
  }
};

// Lightweight mock JWT library in require.cache so auth.js & security.js load without node_modules
const jwtFakeId = path.resolve(__dirname, '../node_modules/jsonwebtoken/index.js');
const Module = require('node:module');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === 'jsonwebtoken') return jwtFakeId;
  return origResolve.call(this, request, parent, isMain, options);
};
require.cache[jwtFakeId] = {
  id: jwtFakeId,
  filename: jwtFakeId,
  loaded: true,
  exports: {
    sign(payload, secret) {
      const b64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const sig = crypto.createHmac('sha256', secret).update(b64).digest('base64url');
      return `hdr.${b64}.${sig}`;
    },
    verify(token, secret) {
      const parts = String(token).split('.');
      if (parts.length !== 3) throw new Error('Invalid token');
      const expected = crypto.createHmac('sha256', secret).update(parts[1]).digest('base64url');
      if (expected !== parts[2]) throw new Error('Invalid signature');
      return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    }
  }
};

// Configurable in-memory DB stub
const dbState = {
  queryHandler: async () => ({ rows: [] }),
  txClientQueryHandler: async () => ({ rows: [] })
};

require.cache[poolStubPath] = {
  id: poolStubPath,
  filename: poolStubPath,
  loaded: true,
  exports: {
    pool: {
      query: (...args) => dbState.queryHandler(...args),
      connect: async () => ({
        query: (...args) => dbState.txClientQueryHandler(...args),
        release: () => {}
      })
    },
    withTransaction: async (fn) => fn({ query: (...args) => dbState.txClientQueryHandler(...args) })
  }
};

require.cache[redisStubPath] = {
  id: redisStubPath,
  filename: redisStubPath,
  loaded: true,
  exports: {
    checkRateLimit: async () => ({ allowed: true, remaining: 50 })
  }
};

const security = require('../src/services/security');
const authMw = require('../src/middleware/auth');
const ledger = require('../src/services/ledger');
const serviceGate = require('../src/services/serviceGate');
const pdfExport = require('../src/services/pdfExport');

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    setHeader(k, v) {
      this.headers[k] = v;
    }
  };
}

test('1. Unauthenticated access & revoked sessions return 401', async () => {
  const reqNoToken = { headers: {} };
  const resNoToken = mockRes();
  let nextCalled = false;
  await authMw.requireAuth(reqNoToken, resNoToken, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(resNoToken.statusCode, 401);

  // Valid JWT whose session row is revoked must return 401 immediately
  const jwt = require('jsonwebtoken');
  const token = jwt.sign({ sub: 'user-1', role: 'retailer', sid: 'sess-1', deviceId: 'dev-1' }, process.env.JWT_SECRET);
  dbState.queryHandler = async (sql) => {
    if (sql.includes('FROM customers')) {
      return { rows: [{ id: 'user-1', role: 'retailer', is_active: true, wallet_balance_paise: 10000 }] };
    }
    if (sql.includes('FROM user_sessions')) {
      return { rows: [{ revoked_at: new Date().toISOString(), expires_at: new Date(Date.now() + 60000).toISOString() }] };
    }
    return { rows: [] };
  };
  const resRevoked = mockRes();
  await authMw.requireAuth({ headers: { authorization: `Bearer ${token}` } }, resRevoked, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(resRevoked.statusCode, 401);
});

test('2. Admin panel RBAC rejects non-admin roles & enforces fine-grained permissions', async () => {
  const adminGate = authMw.requireRole(...authMw.ADMIN_PANEL_ROLES);
  for (const role of ['customer', 'retailer', 'distributor', 'company', 'company_admin']) {
    const res = mockRes();
    let passed = false;
    adminGate({ user: { id: 'u1', role } }, res, () => { passed = true; });
    assert.equal(passed, false, `Role ${role} must be blocked from Admin panel`);
    assert.equal(res.statusCode, 403);
  }

  // support_manager cannot adjust wallets
  const walletAdjustPerm = authMw.requirePermission('admin.wallet.adjust');
  const resSupport = mockRes();
  let supportPassed = false;
  walletAdjustPerm(
    { user: { id: 'sup1', role: 'support_manager' }, permissions: authMw.DEFAULT_ROLE_PERMISSIONS.support_manager },
    resSupport,
    () => { supportPassed = true; }
  );
  assert.equal(supportPassed, false);
  assert.equal(resSupport.statusCode, 403);

  // finance_manager CAN adjust wallets
  const resFin = mockRes();
  let finPassed = false;
  walletAdjustPerm(
    { user: { id: 'fin1', role: 'finance_manager' }, permissions: authMw.DEFAULT_ROLE_PERMISSIONS.finance_manager },
    resFin,
    () => { finPassed = true; }
  );
  assert.equal(finPassed, true);
});

test('3. Refresh token rotation detects replay reuse and revokes whole token family', async () => {
  const revokedFamilies = [];
  dbState.txClientQueryHandler = async (sql, params) => {
    if (sql.includes('FROM user_sessions WHERE refresh_token_hash')) {
      return {
        rows: [{
          id: 's1',
          user_id: 'u1',
          family_id: 'fam-123',
          rotated_at: new Date().toISOString(),
          revoked_at: null
        }]
      };
    }
    if (sql.includes('UPDATE user_sessions SET revoked_at')) {
      revokedFamilies.push(params[0]);
      return { rows: [] };
    }
    return { rows: [] };
  };

  await assert.rejects(
    () => security.rotateRefreshSession('abrt_reused_token', { ipAddress: '1.2.3.4', platform: 'web' }),
    (err) => err.statusCode === 401 && /reuse/i.test(err.message)
  );
  assert.deepEqual(revokedFamilies, ['fam-123']);
});

test('4. AES-256-GCM encryption, SSRF webhook blocking, and CSRF header checks work', () => {
  const cipher = security.encryptSecret('my-hmac-secret-123');
  assert.ok(cipher.startsWith('enc:'));
  assert.equal(security.decryptSecret(cipher), 'my-hmac-secret-123');

  for (const badUrl of [
    'http://127.0.0.1:4000/hook',
    'http://localhost/hook',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.5/hook',
    'http://192.168.1.20/hook',
    'ftp://example.com/hook'
  ]) {
    assert.throws(() => security.validateSafeWebhookUrl(badUrl), /statusCode|Webhook URL/i);
  }
  assert.equal(security.validateSafeWebhookUrl('https://partner.example.com/webhook'), 'https://partner.example.com/webhook');

  // CSRF check blocks missing origin/XHR
  const csrfRes = mockRes();
  let csrfPassed = false;
  authMw.verifyCookieOriginOrXhr({ headers: { cookie: 'abspay_rt=abc' } }, csrfRes, () => { csrfPassed = true; });
  assert.equal(csrfPassed, false);
  assert.equal(csrfRes.statusCode, 403);
});

test('5. Atomic wallet debit prevents overdraft and logs opening/closing balances', async () => {
  const clientLow = {
    query: async (sql) => {
      if (sql.includes('FOR UPDATE')) return { rows: [{ wallet_balance_paise: 500 }] };
      return { rows: [] };
    }
  };
  await assert.rejects(
    () => ledger.debitWalletAtomic(clientLow, { userId: 'u1', amountPaise: 1000, narration: 'Test' }),
    (err) => err.statusCode === 402
  );

  const queries = [];
  const clientOk = {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('FOR UPDATE')) return { rows: [{ wallet_balance_paise: 10000 }] };
      if (sql.includes('INSERT INTO wallet_ledger')) return { rows: [{ id: 'led-1', balance_before_paise: 10000, balance_after_paise: 7500 }] };
      return { rows: [] };
    }
  };
  const debitRes = await ledger.debitWalletAtomic(clientOk, {
    userId: 'u1',
    transactionId: 'txn-1',
    amountPaise: 2500,
    narration: 'Jio Recharge',
    ledgerCategory: 'recharge_debit',
    referenceNumber: 'ABS123'
  });
  assert.equal(debitRes.balanceBeforePaise, 10000);
  assert.equal(debitRes.balanceAfterPaise, 7500);
});

test('6. Commission is calculated ONLY on verified success and blocked from duplicate payout', async () => {
  // Pending transaction must NOT credit commission
  const pendingRes = await ledger.awardCommissionIfVerifiedSuccess(
    { query: async () => { throw new Error('Should not query DB for non-success'); } },
    { id: 't1', status: 'pending', user_id: 'u1', amount_paise: 10000 },
    { serviceType: 'mobile_prepaid', operatorCode: 'JIO' }
  );
  assert.equal(pendingRes.credited, false);

  // Success transaction credits once, second invocation is blocked by UNIQUE constraint
  let payoutInserted = false;
  const mockClient = {
    query: async (sql) => {
      if (sql.includes('FROM user_commission_overrides')) {
        return { rows: [{ commission_mode: 'percent', rate_value: 2.5 }] };
      }
      if (sql.includes('INSERT INTO commission_payouts')) {
        if (!payoutInserted) {
          payoutInserted = true;
          return { rows: [{ id: 'cp-1', commission_paise: 250 }] };
        }
        return { rows: [] }; // simulates ON CONFLICT (source_transaction_id, recipient_user_id) DO NOTHING
      }
      if (sql.includes('FOR UPDATE')) return { rows: [{ wallet_balance_paise: 5000 }] };
      if (sql.includes('INSERT INTO wallet_ledger')) return { rows: [{ id: 'led-comm-1' }] };
      return { rows: [] };
    }
  };

  const first = await ledger.awardCommissionIfVerifiedSuccess(
    mockClient,
    { id: 't-ok', reference_id: 'ABS999', status: 'success', user_id: 'u1', actor_role: 'retailer', amount_paise: 10000 },
    { serviceType: 'mobile_prepaid', operatorCode: 'JIO' }
  );
  assert.equal(first.credited, true);
  assert.equal(first.commissionPaise, 250);

  const duplicate = await ledger.awardCommissionIfVerifiedSuccess(
    mockClient,
    { id: 't-ok', reference_id: 'ABS999', status: 'success', user_id: 'u1', actor_role: 'retailer', amount_paise: 10000 },
    { serviceType: 'mobile_prepaid', operatorCode: 'JIO' }
  );
  assert.equal(duplicate.credited, false);
  assert.equal(duplicate.duplicateBlocked, true);
});

test('7. Service & operator gate hides disabled/maintenance/inactive-provider services and blocks unauthorized execution', async () => {
  dbState.queryHandler = async (sql) => {
    if (sql.includes('FROM service_configs sc')) {
      return {
        rows: [
          { service_code: 'mobile_prepaid', display_name: 'Mobile Prepaid', category: 'recharge', provider_code: 'p1', provider_active: true, is_enabled: true, maintenance_mode: false, b2b_api_enabled: true, min_amount_paise: 1000, max_amount_paise: 500000, daily_limit_paise: 1000000 },
          { service_code: 'dth', display_name: 'DTH', category: 'recharge', provider_code: 'p1', provider_active: true, is_enabled: false, maintenance_mode: false, b2b_api_enabled: true, min_amount_paise: 1000, max_amount_paise: 500000, daily_limit_paise: 1000000 },
          { service_code: 'electricity', display_name: 'Electricity', category: 'bbps', provider_code: 'p2', provider_active: false, is_enabled: true, maintenance_mode: false, b2b_api_enabled: true, min_amount_paise: 5000, max_amount_paise: 500000, daily_limit_paise: 1000000 }
        ]
      };
    }
    if (sql.includes('FROM operator_configs')) {
      return {
        rows: [
          { operator_code: 'JIO', operator_name: 'Jio', service_code: 'mobile_prepaid', min_amount_paise: 1000, max_amount_paise: 500000 }
        ]
      };
    }
    if (sql.includes('FROM user_service_permissions')) {
      return { rows: [] };
    }
    return { rows: [] };
  };

  const list = await serviceGate.getAvailableServicesForUser('u1');
  assert.equal(list.length, 1);
  assert.equal(list[0].serviceCode, 'mobile_prepaid');

  // Execution gate blocks disabled operator
  const execClient = {
    query: async (sql) => {
      if (sql.includes('FROM service_configs sc')) {
        return { rows: [{ service_code: 'mobile_prepaid', display_name: 'Mobile Prepaid', category: 'recharge', is_enabled: true, maintenance_mode: false, b2b_api_enabled: false, provider_active: true }] };
      }
      if (sql.includes('FROM operator_configs')) {
        return { rows: [{ operator_code: 'BSNL', operator_name: 'BSNL', is_enabled: false }] };
      }
      return { rows: [] };
    }
  };
  await assert.rejects(
    () => serviceGate.assertServiceExecutionAllowed(execClient, { userId: 'u1', serviceCode: 'mobile_prepaid', operatorCode: 'BSNL', amountPaise: 19900 }),
    (err) => err.statusCode === 403 && /BSNL.*disabled/i.test(err.message)
  );
  await assert.rejects(
    () => serviceGate.assertServiceExecutionAllowed(execClient, { userId: 'u1', serviceCode: 'mobile_prepaid', amountPaise: 19900, isB2bApi: true }),
    (err) => err.statusCode === 403 && /B2B API/i.test(err.message)
  );
});

test('8. CSV formula-injection neutralization & PDF report generation', () => {
  const csv = pdfExport.toSafeCsv(
    ['ColA', 'ColB'],
    [['=CMD("calc")', '+1+1'], ['-2+3', '@SUM(A1)']]
  );
  assert.ok(csv.includes("'=CMD"));
  assert.ok(csv.includes("'+1+1"));
  assert.ok(csv.includes("'-2+3"));
  assert.ok(csv.includes("'@SUM"));

  const pdfBuf = pdfExport.buildSimplePdf({
    title: 'ABSPAY Audit Report',
    columns: ['Ref', 'Amount'],
    rows: [['ABS101', '199.00']]
  });
  const pdfText = pdfBuf.toString('utf8');
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.includes('%%EOF'));
  assert.ok(pdfText.includes('ABS101'));
});

test('9. Static security audit: DB immutability, ownership SQL, role escalation block, and no web storage tokens', () => {
  const migrationSql = fs.readFileSync(path.resolve(__dirname, '../migrations/002_portal_rbac_and_controls.sql'), 'utf8');
  assert.ok(migrationSql.includes('BEFORE UPDATE OR DELETE ON wallet_ledger'));
  assert.ok(migrationSql.includes('UNIQUE (source_transaction_id, recipient_user_id)'));

  const authJs = fs.readFileSync(path.resolve(__dirname, '../src/routes/auth.js'), 'utf8');
  assert.ok(authJs.includes("const targetRole = (platform === 'android' || accountType === 'retailer') ? 'retailer' : 'customer'"));
  assert.ok(authJs.includes("ADMIN_PANEL_ROLES.includes(req.user.role)"));

  const customerJs = fs.readFileSync(path.resolve(__dirname, '../src/routes/customer.js'), 'utf8');
  assert.ok(customerJs.includes('WHERE t.id = $1 AND t.user_id = $2'));
  assert.ok(customerJs.includes('offers: [],'));
  assert.ok(customerJs.includes('services: []'));

  const adminJsRoute = fs.readFileSync(path.resolve(__dirname, '../src/routes/admin.js'), 'utf8');
  assert.ok(adminJsRoute.includes('verifyUpstreamTransactionStatus'));
  assert.ok(adminJsRoute.includes('Mandatory audit reason'));

  const webAppJs = fs.readFileSync(path.resolve(__dirname, '../../web/app.js'), 'utf8');
  const webAdminJs = fs.readFileSync(path.resolve(__dirname, '../../web/admin.js'), 'utf8');
  assert.equal(/(\blocalStorage\b|\bsessionStorage\b)\s*[.\[]/.test(webAppJs), false, 'web/app.js must not store tokens in localStorage/sessionStorage');
  assert.equal(/(\blocalStorage\b|\bsessionStorage\b)\s*[.\[]/.test(webAdminJs), false, 'web/admin.js must not store tokens in localStorage/sessionStorage');
});
