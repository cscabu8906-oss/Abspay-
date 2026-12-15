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

// Lightweight mock JWT & Express Router in require.cache so auth.js, security.js & routes load without node_modules
const jwtFakeId = path.resolve(__dirname, '../node_modules/jsonwebtoken/index.js');
const expressFakeId = path.resolve(__dirname, '../node_modules/express/index.js');
const Module = require('node:module');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === 'jsonwebtoken') return jwtFakeId;
  if (request === 'express') return expressFakeId;
  return origResolve.call(this, request, parent, isMain, options);
};
require.cache[expressFakeId] = {
  id: expressFakeId,
  filename: expressFakeId,
  loaded: true,
  exports: {
    Router() {
      const r = {
        stack: [],
        get(routePath, ...handlers) {
          r.stack.push({
            route: {
              path: routePath,
              stack: handlers.map((handle) => ({ handle }))
            }
          });
          return r;
        },
        post(routePath, ...handlers) { return r.get(routePath, ...handlers); },
        use() { return r; }
      };
      return r;
    }
  }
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
      totalCount: 5,
      idleCount: 4,
      waitingCount: 0,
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
const adminUserDataService = require('../src/services/adminUserDataService');
const adminMonitoringRouter = require('../src/routes/adminMonitoring');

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
  const webAdminMonitorJs = fs.readFileSync(path.resolve(__dirname, '../../web/adminMonitoring.js'), 'utf8');
  assert.equal(/(\blocalStorage\b|\bsessionStorage\b)\s*[.\[]/.test(webAppJs), false, 'web/app.js must not store tokens in localStorage/sessionStorage');
  assert.equal(/(\blocalStorage\b|\bsessionStorage\b)\s*[.\[]/.test(webAdminJs), false, 'web/admin.js must not store tokens in localStorage/sessionStorage');
  assert.equal(/(\blocalStorage\b|\bsessionStorage\b)\s*[.\[]/.test(webAdminMonitorJs), false, 'web/adminMonitoring.js must not store tokens in localStorage/sessionStorage');
});

test('10. User Data Management: searches by name/mobile/email/userId, builds complete report without secret leakage, and exports all sections', async () => {
  const sampleUserId = '11111111-2222-4333-8444-555555555555';
  const executedSql = [];

  dbState.queryHandler = async (sql, params) => {
    executedSql.push({ sql, params });
    if (sql.includes('SELECT COUNT(*)::int AS total FROM customers')) {
      return { rows: [{ total: 1 }] };
    }
    if (sql.includes('FROM customers c') && sql.includes('LEFT JOIN LATERAL')) {
      return {
        rows: [{
          id: sampleUserId,
          full_name: 'Aarav Sharma',
          mobile: '9876543210',
          email: 'aarav@abspay.tech',
          role: 'retailer',
          kyc_status: 'verified',
          wallet_balance_paise: 250000,
          is_active: true,
          created_at: '2026-01-10T10:00:00Z',
          total_txns: 12,
          successful_txns: 11,
          total_volume_paise: 1450000
        }]
      };
    }
    if (sql.includes('FROM customers') && sql.includes('WHERE id = $1')) {
      return {
        rows: [{
          id: sampleUserId,
          full_name: 'Aarav Sharma',
          mobile: '9876543210',
          email: 'aarav@abspay.tech',
          role: 'retailer',
          kyc_status: 'verified',
          wallet_balance_paise: 250000,
          daily_txn_limit_paise: 50000000,
          per_txn_limit_paise: 10000000,
          is_active: true,
          totp_enabled: false,
          failed_login_attempts: 0,
          last_login_at: '2026-12-14T12:00:00Z',
          created_at: '2026-01-10T10:00:00Z'
        }]
      };
    }
    if (sql.includes('total_recharge_count')) {
      return {
        rows: [{
          total_recharge_count: 5,
          success_recharge_count: 4,
          failed_recharge_count: 1,
          total_recharge_amount_paise: 119600,
          total_bill_count: 2,
          success_bill_count: 2,
          failed_bill_count: 0,
          total_bill_amount_paise: 325000
        }]
      };
    }
    if (sql.includes('total_credit_paise')) {
      return { rows: [{ total_credit_paise: 700000, total_debit_paise: 450000 }] };
    }
    if (sql.includes('today_commission_paise')) {
      return { rows: [{ total_commission_paise: 4250, today_commission_paise: 500, week_commission_paise: 1250, month_commission_paise: 3000, payout_count: 6 }] };
    }
    if (sql.includes('FROM commission_payouts cp')) {
      return { rows: [{ id: 'cp1', reference_id: 'COM_1', txn_reference_id: 'ABS100', service_type: 'mobile_prepaid', operator_code: 'JIO', commission_mode: 'percent', rate_value: '2.5', commission_paise: 748, created_at: '2026-12-14T10:00:00Z' }] };
    }
    if (sql.includes('FROM refunds r')) {
      return { rows: [{ id: 'r1', original_transaction_id: 't2', txn_reference_id: 'ABS101', amount_paise: 29900, reason: 'Operator timeout', status: 'processed', created_at: '2026-12-13T10:00:00Z' }] };
    }
    if (sql.includes('FROM settlements s')) {
      return { rows: [{ id: 'st1', bank_account_masked: 'XXXX1234', ifsc_code: 'HDFC0001234', settlement_mode: 'IMPS', amount_paise: 100000, status: 'settled', utr_number: 'UTR9988', created_at: '2026-12-12T10:00:00Z' }] };
    }
    if (sql.includes('FROM wallet_ledger wl')) {
      return { rows: [{ id: 'wl1', ref_no: 'ABS100', entry_type: 'debit', ledger_category: 'recharge_debit', amount_paise: 29900, balance_before_paise: 279900, balance_after_paise: 250000, status: 'success', narration: 'Jio Prepaid', created_at: '2026-12-14T10:00:00Z' }] };
    }
    if (sql.includes('JOIN recharge_records r')) {
      return { rows: [{ id: 't1', reference_id: 'ABS100', recharge_service_type: 'prepaid', operator_code: 'JIO', subscriber_number: '9876543210', amount_paise: 29900, commission_paise: 748, status: 'success', created_at: '2026-12-14T10:00:00Z' }] };
    }
    if (sql.includes('JOIN bill_payment_records b')) {
      return { rows: [{ id: 't3', reference_id: 'ABS200', bill_category: 'electricity', biller_name: 'WBSEDCL', consumer_number: 'CONS9988', amount_paise: 175000, commission_paise: 400, status: 'success', created_at: '2026-12-14T09:00:00Z' }] };
    }
    if (sql.includes("DATE_TRUNC('week'")) {
      return { rows: [{ period: '2026-W50', week_start: '2026-12-07', txn_count: 7, success_count: 6, failed_count: 1, recharge_volume_paise: 119600, bill_volume_paise: 325000, volume_paise: 444600, commission_paise: 1148 }] };
    }
    if (sql.includes("DATE_TRUNC('day'")) {
      return { rows: [{ period: '2026-12-14', txn_count: 3, success_count: 3, failed_count: 0, recharge_volume_paise: 29900, bill_volume_paise: 175000, volume_paise: 204900, commission_paise: 1148 }] };
    }
    if (sql.includes("DATE_TRUNC('month'")) {
      return { rows: [{ period: '2026-12', txn_count: 7, success_count: 6, failed_count: 1, recharge_volume_paise: 119600, bill_volume_paise: 325000, volume_paise: 444600, commission_paise: 1148 }] };
    }
    if (sql.includes('FROM user_sessions')) {
      return { rows: [{ id: 'sess1', platform: 'android', device_name: 'Pixel 8', ip_address: '203.0.113.5', revoked_at: null, created_at: '2026-12-14T08:00:00Z' }] };
    }
    if (sql.includes('FROM audit_logs')) {
      return { rows: [{ id: 1, action: 'user_login', resource_type: 'customer', ip_address: '203.0.113.5', severity: 'info', created_at: '2026-12-14T08:00:00Z' }] };
    }
    return { rows: [] };
  };

  // Search by User ID works
  const searchRes = await adminUserDataService.listUsersForAdmin({ q: sampleUserId, page: 1, limit: 25 });
  assert.equal(searchRes.total, 1);
  assert.equal(searchRes.customers[0].id, sampleUserId);
  assert.ok(executedSql.some((q) => q.sql.includes('c.id::text ILIKE')));
  assert.equal(executedSql.some((q) => q.sql.includes('password_hash')), false);

  // Invalid UUID safely returns null
  assert.equal(await adminUserDataService.buildUserDataReport('not-a-uuid'), null);

  // Full report contains all sections and zero leaked secret keys
  const report = await adminUserDataService.buildUserDataReport(sampleUserId, { from: '2026-12-01', to: '2026-12-31' });
  assert.ok(report);
  assert.equal(report.rechargeHistory.length, 1);
  assert.equal(report.billPaymentHistory.length, 1);
  assert.equal(report.weeklyBusinessReport.length, 1);
  assert.equal(report.refunds.length, 1);
  assert.equal(report.settlements.length, 1);
  assert.equal(report.loginActivity.sessions.length, 1);
  assert.equal(report.loginActivity.securityLogs.length, 1);

  const serializedReport = JSON.stringify(report);
  for (const forbidden of ['password_hash', 'totp_secret_encrypted', 'refresh_token_hash', 'otp_hash', 'api_secret_hash', 'hmac_secret_encrypted']) {
    assert.equal(serializedReport.includes(forbidden), false, `Report must never expose ${forbidden}`);
  }

  for (const section of ['ledger', 'recharges', 'bills', 'commissions', 'refunds_settlements', 'daily', 'weekly', 'monthly', 'security']) {
    const payload = adminUserDataService.buildUserExportPayload(report, section);
    assert.ok(payload.headers.length >= 5);
    assert.ok(payload.rows.length >= 1, `Section ${section} export should contain rows`);
    const csv = pdfExport.toSafeCsv(payload.headers, payload.rows);
    assert.ok(csv.includes(payload.headers[0]));
  }
});

test('11. Database Monitoring is RBAC-restricted, strictly read-only, and reports live DB + backup telemetry without exposing credentials', async () => {
  // RBAC check: support_manager cannot access admin.db.monitor, while admin & finance_manager can
  const dbPermGate = authMw.requirePermission('admin.db.monitor');
  const resSupport = mockRes();
  let supPassed = false;
  dbPermGate({ user: { id: 's1', role: 'support_manager' }, permissions: authMw.DEFAULT_ROLE_PERMISSIONS.support_manager }, resSupport, () => { supPassed = true; });
  assert.equal(supPassed, false);
  assert.equal(resSupport.statusCode, 403);

  const resAdmin = mockRes();
  let adminPassed = false;
  dbPermGate({ user: { id: 'a1', role: 'admin' }, permissions: authMw.DEFAULT_ROLE_PERMISSIONS.admin }, resAdmin, () => { adminPassed = true; });
  assert.equal(adminPassed, true);

  const sqlQueries = [];
  dbState.queryHandler = async (sql) => {
    sqlQueries.push(sql);
    if (sql.includes('current_database() AS database_name')) {
      return { rows: [{ server_time: '2026-12-15T12:00:00Z', database_name: 'abspay_prod', pg_version: 'PostgreSQL 16.4 on x86_64' }] };
    }
    if (sql.includes('AS total_users')) {
      return {
        rows: [{
          total_users: 142, active_users: 138, blocked_users: 4, retailer_users: 90, distributor_users: 12,
          total_companies: 4, total_transactions: 1850, success_transactions: 1790, pending_transactions: 15,
          failed_transactions: 40, refunded_transactions: 5, total_ledger_entries: 3600,
          total_commission_payouts: 1200, total_refunds: 5, total_settlements: 28, total_audit_logs: 410
        }]
      };
    }
    if (sql.includes('pg_database_size')) {
      return { rows: [{ db_size_bytes: 48234496, db_size_pretty: '46 MB' }] };
    }
    if (sql.includes('pg_stat_user_tables')) {
      return { rows: [{ table_name: 'transactions', live_rows: 1850, dead_rows: 2, total_size_bytes: 2048000, total_size_pretty: '2000 kB', table_size_bytes: 1500000, index_size_bytes: 548000 }] };
    }
    if (sql.includes('pg_stat_database')) {
      return { rows: [{ active_backends: 3, cache_hit_ratio_percent: '99.45', deadlocks: 0, conflicts: 0 }] };
    }
    if (sql.includes('pg_stat_activity')) {
      return { rows: [{ total_connections: 4, active_connections: 1, idle_connections: 3, idle_in_transaction_connections: 0 }] };
    }
    if (sql.includes('FROM schema_migrations')) {
      return { rows: [{ version: '003_db_monitoring_and_backup_tracking', description: 'Backup & monitoring', applied_at: '2026-12-15T10:00:00Z' }] };
    }
    if (sql.includes('FROM database_backups')) {
      return {
        rows: [{
          id: 'bk-1', backup_type: 'automated', file_name: 'abspay_20261215_020000.sql.gz',
          storage_location: '/var/backups/abspay/postgres', size_bytes: 5242880, retention_days: 30,
          status: 'success', verified_restore_check: true, created_at: '2026-12-15T02:00:05Z', completed_at: '2026-12-15T02:00:05Z'
        }]
      };
    }
    return { rows: [] };
  };

  // Invoke the actual /db-monitoring route handler from Express router stack
  const layer = adminMonitoringRouter.stack.find((l) => l.route && l.route.path === '/db-monitoring');
  assert.ok(layer, '/db-monitoring route must exist');
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const monRes = mockRes();
  await handler({ user: { id: 'a1', role: 'super_admin' }, permissions: authMw.DEFAULT_ROLE_PERMISSIONS.super_admin }, monRes);

  assert.equal(monRes.statusCode, 200);
  assert.equal(monRes.body.readOnlyMode, true);
  assert.equal(monRes.body.connection.status, 'connected');
  assert.equal(monRes.body.totals.totalRegisteredUsers, 142);
  assert.equal(monRes.body.totals.totalTransactions, 1850);
  assert.equal(monRes.body.storage.databaseSizePretty, '46 MB');
  assert.equal(monRes.body.backup.status, 'success');
  assert.equal(monRes.body.backup.retentionDaysPolicy, 30);
  assert.equal(monRes.body.health.cacheHitRatioPercent, 99.45);

  // Verify strictly read-only SELECT queries only
  for (const sql of sqlQueries) {
    assert.match(sql.trim(), /^SELECT\b/i, 'Database monitoring must execute SELECT queries only');
  }
  const serializedMon = JSON.stringify(monRes.body);
  assert.equal(/password|DATABASE_URL|PGPASSWORD|secret/i.test(serializedMon), false);
});

test('12. Non-destructive migration 003 and audited report exports preserve existing production data', () => {
  const migration003 = fs.readFileSync(path.resolve(__dirname, '../migrations/003_db_monitoring_and_backup_tracking.sql'), 'utf8');
  assert.equal(/\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM)\b/i.test(migration003), false, 'Migration 003 must never drop, truncate, or delete user data');
  assert.ok(migration003.includes('CREATE TABLE IF NOT EXISTS database_backups'));

  const adminRouteJs = fs.readFileSync(path.resolve(__dirname, '../src/routes/admin.js'), 'utf8');
  assert.ok(adminRouteJs.includes('admin_export_user_report'));
  assert.ok(adminRouteJs.includes('adminMonitoringRoutes'));
});

test('13. Non-destructive Migration 004 expands roles and tables without dropping or deleting production data', () => {
  const migration004 = fs.readFileSync(path.resolve(__dirname, '../migrations/004_master_admin_ecosystem.sql'), 'utf8');
  assert.equal(/\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM)\b/i.test(migration004), false, 'Migration 004 must never drop, truncate, or delete production data');
  assert.ok(migration004.includes('CREATE TABLE IF NOT EXISTS super_distributors'));
  assert.ok(migration004.includes('CREATE TABLE IF NOT EXISTS sub_api_partners'));
  assert.ok(migration004.includes('CREATE TABLE IF NOT EXISTS webhook_delivery_logs'));
  assert.ok(migration004.includes('CREATE TABLE IF NOT EXISTS otp_delivery_logs'));
  assert.ok(migration004.includes('backup_codes_hashes'));
  assert.ok(migration004.includes('suspension_reason'));
});

test('14. Expanded 10-role RBAC permissions gate new Master Admin ecosystem controls', () => {
  assert.ok(authMw.DEFAULT_ROLE_PERMISSIONS.super_distributor['portal.settlements']);
  assert.ok(authMw.DEFAULT_ROLE_PERMISSIONS.sub_api_partner['portal.api_dashboard']);
  assert.ok(authMw.DEFAULT_ROLE_PERMISSIONS.super_admin['admin.otp.manage']);
  assert.ok(authMw.DEFAULT_ROLE_PERMISSIONS.super_admin['admin.security.2fa.manage']);
  assert.ok(authMw.DEFAULT_ROLE_PERMISSIONS.admin['admin.gateways.manage']);

  const otpGate = authMw.requirePermission('admin.otp.manage');
  const resSupport = mockRes();
  let supportAllowed = false;
  otpGate(
    { user: { id: 'sup-2', role: 'support_manager' }, permissions: authMw.DEFAULT_ROLE_PERMISSIONS.support_manager },
    resSupport,
    () => { supportAllowed = true; }
  );
  assert.equal(supportAllowed, false);
  assert.equal(resSupport.statusCode, 403);
});

test('15. Single-use 2FA backup recovery codes hash securely, verify once, and reject replay', async () => {
  const userId = 'u-admin-2fa-1';
  const { plainCodes, hashedRecords } = security.generateBackupCodes(userId, 8);
  assert.equal(plainCodes.length, 8);
  assert.equal(hashedRecords.length, 8);
  assert.equal(hashedRecords.every((r) => typeof r.hash === 'string' && r.hash.length === 64 && r.usedAt === null), true);

  let storedRecords = hashedRecords;
  const mockDb = {
    query: async (sql, params) => {
      if (sql.includes('SET backup_codes_hashes')) {
        storedRecords = JSON.parse(params[0]);
      }
      return { rows: [] };
    }
  };

  const firstUse = await security.verifyAndConsumeBackupCode(mockDb, { id: userId, backup_codes_hashes: storedRecords }, plainCodes[0]);
  assert.equal(firstUse, true);
  assert.ok(storedRecords[0].usedAt);

  // Replay of same single-use code must fail
  const replayUse = await security.verifyAndConsumeBackupCode(mockDb, { id: userId, backup_codes_hashes: storedRecords }, plainCodes[0]);
  assert.equal(replayUse, false);

  // Masking preserves only partial preview
  assert.equal(security.maskSecretValue('sk_live_abcdef1234567890', 4), 'sk_l****7890');
  assert.equal(security.maskSecretValue('abc', 4), '****');
});

test('16. Hierarchy commission calculator computes distributor & super distributor shares accurately', async () => {
  const mockClient = {
    query: async (sql) => {
      if (sql.includes('FROM user_commission_overrides')) return { rows: [] };
      if (sql.includes('FROM commissions')) {
        return {
          rows: [{
            target_role: 'retailer',
            commission_mode: 'percent',
            rate_value: '2.50',
            surcharge_value: '0',
            distributor_share_percent: '0.50',
            super_distributor_share_percent: '0.25'
          }]
        };
      }
      return { rows: [] };
    }
  };

  const preview = await ledger.previewCommissionCalculation(mockClient, {
    role: 'retailer',
    serviceType: 'mobile_prepaid',
    operatorCode: 'JIO',
    amountRupees: 1000
  });
  assert.equal(preview.commissionRupees, 25);
  assert.equal(preview.distributorShareRupees, 5);
  assert.equal(preview.superDistributorShareRupees, 2.5);
  assert.equal(preview.netPayableRupees, 975);

  const ecoJs = fs.readFileSync(path.resolve(__dirname, '../src/routes/adminEcosystem.js'), 'utf8');
  assert.ok(ecoJs.includes('validateSafeWebhookUrl'));
  assert.ok(ecoJs.includes('summarizeProviderRow'));
  assert.equal(ecoJs.includes('password_hash'), false);
});


