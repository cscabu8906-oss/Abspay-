const I18N = {
  en: {
    tagline: 'Smart Recharge. Secure Payments. Powerful APIs.',
    nav_dashboard: 'Dashboard',
    nav_services: 'Recharge & Bills',
    nav_wallet: 'Wallet & Ledger',
    nav_reports: 'Reports',
    nav_commissions: 'Commissions',
    nav_b2b: 'API & B2B',
    nav_admin: 'Admin Panel',
    nav_about: 'Support',
    btn_login: 'Sign In'
  },
  bn: {
    tagline: 'স্মার্ট রিচার্জ। নিরাপদ পেমেন্ট। শক্তিশালী এপিআই।',
    nav_dashboard: 'ড্যাশবোর্ড',
    nav_services: 'রিচার্জ ও বিল',
    nav_wallet: 'ওয়ালেট ও লেজার',
    nav_reports: 'রিপোর্ট',
    nav_commissions: 'কমিশন',
    nav_b2b: 'এপিআই ও বিটুবি',
    nav_admin: 'অ্যাডমিন প্যানেল',
    nav_about: 'সহায়তা',
    btn_login: 'সাইন ইন'
  },
  hi: {
    tagline: 'स्मार्ट रिचार्ज। सुरक्षित भुगतान। शक्तिशाली एपीआई।',
    nav_dashboard: 'डैशबोर्ड',
    nav_services: 'रिचार्ज और बिल',
    nav_wallet: 'वॉलेट और लेजर',
    nav_reports: 'रिपोर्ट्स',
    nav_commissions: 'कमीशन',
    nav_b2b: 'API और B2B',
    nav_admin: 'एडमिन पैनल',
    nav_about: 'सहायता',
    btn_login: 'साइन इन'
  }
};

const ROUTE_PATHS = {
  home: '/',
  dashboard: '/dashboard',
  services: '/services',
  wallet: '/wallet',
  reports: '/reports',
  commissions: '/commissions',
  b2b: '/b2b',
  'api-docs': '/docs',
  admin: '/admin',
  about: '/about',
  'forgot-password': '/forgot-password'
};

const ADMIN_ROLES = ['super_admin', 'admin', 'finance_manager', 'support_manager', 'api_manager'];

function resolveRouteFromLocation() {
  const path = location.pathname.replace(/\/+$/, '').toLowerCase();
  if (path === '/admin' || path.startsWith('/admin/')) return 'admin';
  if (path === '/dashboard' || path === '/portal') return 'dashboard';
  if (path === '/services') return 'services';
  if (path === '/wallet') return 'wallet';
  if (path === '/reports') return 'reports';
  if (path === '/commissions') return 'commissions';
  if (path === '/b2b' || path === '/api-dashboard') return 'b2b';
  if (path === '/docs') return 'api-docs';
  if (path === '/about') return 'about';
  if (path === '/forgot-password') return 'forgot-password';
  return 'home';
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const inr = (paise) => `₹${(Number(paise || 0) / 100).toFixed(2)}`;

// Access token lives strictly in JS memory (never localStorage or sessionStorage).
// Page reloads rehydrate silently using the HttpOnly refresh cookie + refresh rotation.
const state = {
  lang: 'en',
  theme: 'light',
  route: resolveRouteFromLocation(),
  token: '',
  user: null,
  ws: null,
  authTab: 'signin',
  walletFilter: { preset: '30d', ledgerCategory: '', status: '', from: '', to: '', search: '' },
  reportFilter: { serviceCategory: '', status: '', transactionId: '', mobileNumber: '', operator: '', from: '', to: '' },
  // Admin UI state
  adminTab: 'overview',
  adminSidebarCollapsed: false,
  adminMobileMenu: false,
  adminAutoLive: true,
  adminRequires2fa: false,
  pending2faSetup: null,
  oneTimeSecretModal: null,
  selectedSuperDistHierarchy: null,
  selectedDistReport: null,
  commissionPreviewResult: null,
  adminUserSearch: '',
  adminUserDataPage: 1,
  adminUserDataQ: '',
  adminUserDataRole: '',
  adminUserDataStatus: '',
  adminUserDataKyc: '',
  adminUserDataFrom: '',
  adminUserDataTo: '',
  adminUserDataSubTab: 'profile',
  selectedAdminUserReport: null,
  adminTxnPage: 1,
  adminTxnQ: '',
  adminTxnStatus: '',
  adminTxnService: ''
};

const root = document.getElementById('appRoot');
const toastEl = document.getElementById('toast');

function showToast(msg, isError = false) {
  toastEl.textContent = msg;
  toastEl.style.background = isError ? '#991b1b' : '#06164d';
  toastEl.classList.remove('hidden');
  setTimeout(() => toastEl.classList.add('hidden'), 4200);
}

async function tryRefreshAccessToken() {
  try {
    const res = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: JSON.stringify({ platform: 'web' })
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (data.token) {
      state.token = data.token;
      state.user = data.user;
      return true;
    }
  } catch {}
  return false;
}

async function api(path, opts = {}, retryOn401 = true) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(opts.headers || {})
  };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { credentials: 'include', ...opts, headers });
  if (res.status === 401 && retryOn401 && !path.startsWith('/api/v1/auth/')) {
    const refreshed = await tryRefreshAccessToken();
    if (refreshed) {
      return api(path, opts, false);
    }
    state.token = '';
    state.user = null;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function downloadWithAuth(url, filename) {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      Authorization: `Bearer ${state.token}`,
      'X-Requested-With': 'XMLHttpRequest'
    }
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function renderTopNavigation() {
  const dict = I18N[state.lang] || I18N.en;
  const nav = document.getElementById('mainNav');
  const isAuthed = Boolean(state.token && state.user);
  const isAdmin = isAuthed && ADMIN_ROLES.includes(state.user.role);

  const items = isAuthed
    ? [
        ['dashboard', dict.nav_dashboard],
        ['services', dict.nav_services],
        ['wallet', dict.nav_wallet],
        ['reports', dict.nav_reports],
        ['commissions', dict.nav_commissions],
        ...( ['company', 'company_admin', 'distributor', 'retailer', 'super_admin'].includes(state.user.role)
          ? [['b2b', dict.nav_b2b]]
          : [] ),
        ...(isAdmin ? [['admin', dict.nav_admin]] : []),
        ['about', dict.nav_about]
      ]
    : [
        ['home', 'Sign In / Register'],
        ['forgot-password', 'Forgot Password'],
        ['about', 'Company Info']
      ];

  nav.innerHTML = items
    .map(([route, label]) => `<a href="${ROUTE_PATHS[route] || '/'}" class="${state.route === route ? 'active' : ''}" onclick="event.preventDefault();navigate('${route}')">${esc(label)}</a>`)
    .join('');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const k = el.getAttribute('data-i18n');
    if (dict[k]) el.textContent = dict[k];
  });
  const btn = document.getElementById('authActionBtn');
  btn.textContent = state.user ? `${state.user.fullName || 'Account'} (Logout)` : dict.btn_login;
}

function connectWebSocket() {
  if (!state.token || state.ws) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws/live?token=${encodeURIComponent(state.token)}`);
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'transaction_update') {
        showToast(`Live Update: ${msg.transaction.reference_id} -> ${String(msg.transaction.status).toUpperCase()}`);
        if (state.route === 'admin' && state.adminTab === 'transactions' && state.adminAutoLive !== false) {
          render();
        }
      }
    } catch {}
  };
  ws.onclose = () => { state.ws = null; };
  state.ws = ws;
}

async function initSession() {
  const ok = await tryRefreshAccessToken();
  if (ok && state.token) {
    try {
      const dash = await api('/api/v1/customer/dashboard');
      state.user = dash.profile;
      state.lang = dash.profile.preferredLanguage || state.lang;
      document.getElementById('langSelect').value = state.lang;
      connectWebSocket();
    } catch {
      state.token = '';
      state.user = null;
    }
  }
  renderTopNavigation();
}

function renderAuthGate(notice = '') {
  return `
    <section class="hero">
      <div class="container hero-grid">
        <div>
          <span class="badge">Private Authentication Required • Hostinger VPS Core</span>
          <h1>ABSPAY — Smart Recharge. Secure Payments. Powerful APIs.</h1>
          <p>The ABSPAY User Portal, Wallet Ledger, Commission Engine, and Master Recharge API are private and protected. Sign in or create an account to continue.</p>
          ${notice ? `<div class="alert-banner" style="margin-top:14px;">${esc(notice)}</div>` : ''}
        </div>
        <div class="card" style="color:var(--text);">
          <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
            <button class="btn ${state.authTab === 'signin' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="switchAuthTab('signin')">Sign In</button>
            <button class="btn ${state.authTab === 'signup' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="switchAuthTab('signup')">Register</button>
            <button class="btn ${state.authTab === 'otp' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="switchAuthTab('otp')">OTP Login</button>
            <button class="btn ${state.authTab === 'forgot' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="switchAuthTab('forgot')">Forgot Password</button>
          </div>

          <div class="${state.authTab === 'signin' ? '' : 'hidden'}">
            <h3>Sign In to ABSPAY</h3>
            <div class="form-group"><label>Mobile Number or Email ID</label><input id="loginIdentifier" placeholder="9876543210 or name@domain.com" /></div>
            <div class="form-group"><label>Password</label><input id="loginPassword" type="password" placeholder="Enter your password" /></div>
            <button class="btn btn-primary" style="width:100%" onclick="passwordLoginFlow()">Sign In</button>
          </div>

          <div class="${state.authTab === 'signup' ? '' : 'hidden'}">
            <h3>Create ABSPAY Account</h3>
            <div class="form-group"><label>Full Name</label><input id="signupName" placeholder="Full Name" /></div>
            <div class="form-group"><label>Mobile Number</label><input id="signupMobile" placeholder="10-digit mobile number" /></div>
            <div class="form-group"><label>Email ID</label><input id="signupEmail" type="email" placeholder="name@domain.com" /></div>
            <div class="form-group"><label>Password (min 8 chars)</label><input id="signupPassword" type="password" placeholder="Strong password" /></div>
            <button class="btn btn-primary" style="width:100%" onclick="registerUserFlow()">Create Account</button>
          </div>

          <div class="${state.authTab === 'otp' ? '' : 'hidden'}">
            <h3>Hostinger VPS 6-Digit OTP</h3>
            <div class="form-group"><label>Channel</label><select id="homeOtpChannel"><option value="sms">Mobile SMS (DLT)</option><option value="email">Email (Hostinger SMTP)</option></select></div>
            <div class="form-group"><label>Mobile or Email</label><input id="homeOtpRecipient" placeholder="9876543210 or name@domain.com" /></div>
            <button class="btn btn-primary" style="width:100%" onclick="sendOtpFlow()">Send 6-Digit OTP</button>
            <div id="otpVerifyBox" class="hidden" style="margin-top:12px;">
              <div class="form-group"><label>Enter 6-Digit OTP</label><input id="homeOtpCode" maxlength="6" placeholder="123456" /></div>
              <button class="btn btn-primary" style="width:100%" onclick="verifyOtpFlow()">Verify &amp; Sign In</button>
            </div>
          </div>

          <div class="${state.authTab === 'forgot' ? '' : 'hidden'}">
            <h3>Reset Forgotten Password</h3>
            <div class="form-group"><label>Channel</label><select id="fpChannel"><option value="sms">Mobile SMS</option><option value="email">Registered Email</option></select></div>
            <div class="form-group"><label>Registered Mobile or Email</label><input id="fpRecipient" placeholder="9876543210 or name@domain.com" /></div>
            <button class="btn btn-outline btn-sm" style="margin-bottom:12px;" onclick="sendForgotOtpFlow()">Send Reset OTP</button>
            <div class="form-group"><label>6-Digit OTP</label><input id="fpOtp" maxlength="6" placeholder="123456" /></div>
            <div class="form-group"><label>New Password (min 8 chars)</label><input id="fpNewPass" type="password" placeholder="New password" /></div>
            <button class="btn btn-primary" style="width:100%" onclick="resetPasswordFlow()">Reset Password</button>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function renderDashboard() {
  if (!state.token) return renderAuthGate('Please authenticate to access your ABSPAY Dashboard.');
  const dash = await api('/api/v1/customer/dashboard');
  state.user = dash.profile;
  const s = dash.summary || {};

  return `
    <section class="section">
      <div class="container">
        <div class="admin-header">
          <div>
            <span class="badge" style="background:#e8f0ff;color:var(--royal);border-color:#bfdbfe;margin-bottom:4px;">Authenticated Portal • ${esc(dash.profile.role.toUpperCase())}</span>
            <h2>Welcome back, ${esc(dash.profile.fullName || 'ABSPAY User')}</h2>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-primary btn-sm" onclick="navigate('services')">New Recharge / Bill</button>
            <button class="btn btn-outline btn-sm" onclick="navigate('wallet')">Wallet &amp; Ledger</button>
          </div>
        </div>

        <div class="grid-4" style="margin-bottom:20px;">
          <div class="card"><div class="stat-label">Available Wallet Balance</div><div class="stat-value">${inr(s.availableWalletBalancePaise)}</div></div>
          <div class="card"><div class="stat-label">Total Wallet Credit</div><div class="stat-value">${inr(s.totalWalletCreditPaise)}</div></div>
          <div class="card"><div class="stat-label">Total Wallet Debit</div><div class="stat-value">${inr(s.totalWalletDebitPaise)}</div></div>
          <div class="card"><div class="stat-label">Total Commission Earned</div><div class="stat-value">${inr(s.totalCommissionEarnedPaise)}</div></div>
          <div class="card"><div class="stat-label">Total Recharge</div><div class="stat-value">${inr(s.totalRechargePaise)}</div><div class="stat-label">Count: ${s.totalRechargeCount || 0}</div></div>
          <div class="card"><div class="stat-label">Total Bill Payments</div><div class="stat-value">${inr(s.totalBillPaymentPaise)}</div><div class="stat-label">Count: ${s.totalBillPaymentCount || 0}</div></div>
          <div class="card"><div class="stat-label">Txn Status Summary</div><div class="stat-value">${s.successfulTransactionsCount || 0} / ${s.pendingTransactionsCount || 0} / ${s.failedTransactionsCount || 0}</div><div class="stat-label">Success / Pending / Failed</div></div>
          <div class="card"><div class="stat-label">Refund Summary</div><div class="stat-value">${inr(s.refundSummary?.totalAmountPaise)}</div><div class="stat-label">Refunded Txns: ${s.refundSummary?.count || 0}</div></div>
        </div>

        <div class="card">
          <h3>Recent Transactions</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Ref ID</th><th>Service</th><th>Amount</th><th>Comm</th><th>Status</th><th>Date</th><th>Receipt</th></tr></thead>
              <tbody>
                ${dash.recentTransactions.map((t) => `
                  <tr>
                    <td class="mono">${esc(t.reference_id)}</td>
                    <td>${esc(t.service_code || t.txn_type)}</td>
                    <td>${inr(t.amount_paise)}</td>
                    <td>${inr(t.commission_paise)}</td>
                    <td><span class="pill pill-${t.status === 'success' ? 'success' : t.status === 'failed' || t.status === 'refunded' ? 'failed' : 'pending'}">${esc(t.status)}</span></td>
                    <td>${new Date(t.created_at).toLocaleString()}</td>
                    <td><button class="btn btn-outline btn-sm" onclick="downloadReceiptPdf('${esc(t.id)}','${esc(t.reference_id)}')">PDF</button></td>
                  </tr>
                `).join('') || '<tr><td colspan="7">No transactions yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function renderServices() {
  if (!state.token) return renderAuthGate('Sign in required to access enabled Recharge & Bill Payment services.');
  const avail = await api('/api/v1/services/available');
  const services = avail.services || [];
  if (services.length === 0) {
    return `
      <section class="section"><div class="container">
        <div class="card">
          <h2>Recharge &amp; BBPS Services</h2>
          <p class="stat-label">No services are currently active. Master Admin must enable the service and activate an authorized upstream provider.</p>
        </div>
      </div></section>
    `;
  }

  const rechargeSvcs = services.filter((s) => s.category === 'recharge');
  const bbpsSvcs = services.filter((s) => s.category === 'bbps');
  const opsJson = JSON.stringify(Object.fromEntries(rechargeSvcs.map((s) => [s.serviceCode, s.operators])));

  return `
    <section class="section">
      <div class="container">
        <h2>Recharge &amp; BBPS Utility Services</h2>
        <p class="stat-label">Only services enabled by Master Admin with active authorized providers are shown. All transactions enforce Idempotency-Key &amp; atomic ledger.</p>
        <div class="grid-2" style="margin-top:16px;">
          <div class="card">
            <h3>Mobile &amp; DTH Recharge</h3>
            ${rechargeSvcs.length ? `
              <div class="form-group">
                <label>Service Type</label>
                <select id="rechServiceCode" onchange="syncServiceOperators()">
                  ${rechargeSvcs.map((s) => `<option value="${esc(s.serviceCode)}">${esc(s.displayName)} (₹${Math.round(s.minAmountPaise/100)}–₹${Math.round(s.maxAmountPaise/100)})</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label>Enabled Operator</label>
                <select id="rechOperator">
                  ${(rechargeSvcs[0]?.operators || []).map((o) => `<option value="${esc(o.operatorCode)}">${esc(o.operatorName)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group"><label>Mobile Number / DTH Subscriber ID</label><input id="rechNumber" placeholder="Enter 10-digit mobile or DTH ID" /></div>
              <div class="form-group"><label>Amount (INR)</label><input id="rechAmount" type="number" min="10" placeholder="299" /></div>
              <button class="btn btn-primary" onclick="submitRecharge()">Proceed to Recharge</button>
              <script id="svcOpsPayload" type="application/json">${opsJson.replace(/</g, '\\u003c')}</script>
            ` : '<p class="stat-label">Mobile &amp; DTH recharge services are currently disabled by Admin.</p>'}
          </div>

          <div class="card">
            <h3>BBPS Utility Bill Payment</h3>
            ${bbpsSvcs.length ? `
              <div class="form-group">
                <label>Bill Category</label>
                <select id="billCategory">
                  ${bbpsSvcs.map((s) => `<option value="${esc(s.serviceCode)}">${esc(s.displayName)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group"><label>Biller ID</label><input id="billBillerId" placeholder="e.g. WBSEDCL001" /></div>
              <div class="form-group"><label>Consumer Number / Account / Vehicle Reg</label><input id="billConsumerNo" placeholder="Enter consumer ID" /></div>
              <div class="form-group"><label>Bill Amount (INR)</label><input id="billAmount" type="number" min="10" placeholder="1250" /></div>
              <div style="display:flex;gap:10px;">
                <button class="btn btn-outline" onclick="fetchBill()">Fetch Bill</button>
                <button class="btn btn-primary" onclick="payBill()">Pay Bill</button>
              </div>
            ` : '<p class="stat-label">BBPS utility bill services are currently disabled by Admin.</p>'}
          </div>
        </div>
      </div>
    </section>
  `;
}

async function renderWallet() {
  if (!state.token) return renderAuthGate('Sign in required to access your Wallet Summary and Immutable Ledger.');
  const f = state.walletFilter;
  const qs = new URLSearchParams({
    ...(f.preset ? { preset: f.preset } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
    ...(f.ledgerCategory ? { ledgerCategory: f.ledgerCategory } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.search ? { search: f.search } : {})
  }).toString();

  const w = await api(`/api/v1/wallet?${qs}`);
  const s = w.summary || {};

  return `
    <section class="section">
      <div class="container">
        <div class="grid-3" style="margin-bottom:20px;">
          <div class="card"><div class="stat-label">Available Balance</div><div class="stat-value">${inr(s.availableBalancePaise)}</div>
            <div style="display:flex;gap:8px;margin-top:12px;">
              <input id="topupAmount" type="number" min="10" placeholder="Amount ₹" class="inline-input" style="width:120px;" />
              <button class="btn btn-primary btn-sm" onclick="initiateTopup()">Add Money</button>
            </div>
          </div>
          <div class="card"><div class="stat-label">Total Credit / Debit</div><div class="stat-value">${inr(s.totalCreditPaise)} / ${inr(s.totalDebitPaise)}</div><div class="stat-label">Pending Txns: ${s.pendingTransactionsCount || 0} (${inr(s.pendingAmountPaise)})</div></div>
          <div class="card"><div class="stat-label">Commission &amp; Refunds</div><div class="stat-value">${inr(s.totalCommissionPaise)}</div><div class="stat-label">Total Refund Credited: ${inr(s.totalRefundPaise)}</div></div>
        </div>

        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <h3>Immutable Wallet Ledger &amp; Reports</h3>
            <div style="display:flex;gap:8px;">
              <button class="btn btn-outline btn-sm" onclick="exportWalletReport('csv')">Download CSV</button>
              <button class="btn btn-outline btn-sm" onclick="exportWalletReport('pdf')">Download PDF</button>
            </div>
          </div>

          <div class="filter-bar">
            <div class="form-group"><label>Period</label>
              <select id="wfPreset">
                <option value="today" ${f.preset === 'today' ? 'selected' : ''}>Today</option>
                <option value="yesterday" ${f.preset === 'yesterday' ? 'selected' : ''}>Yesterday</option>
                <option value="7d" ${f.preset === '7d' ? 'selected' : ''}>Last 7 Days</option>
                <option value="30d" ${f.preset === '30d' ? 'selected' : ''}>Last 30 Days</option>
                <option value="custom" ${f.preset === 'custom' ? 'selected' : ''}>Custom Range</option>
              </select>
            </div>
            <div class="form-group"><label>From</label><input id="wfFrom" type="date" value="${esc(f.from)}" /></div>
            <div class="form-group"><label>To</label><input id="wfTo" type="date" value="${esc(f.to)}" /></div>
            <div class="form-group"><label>Ledger Type</label>
              <select id="wfCategory">
                <option value="">All Types</option>
                ${['wallet_deposit', 'recharge_debit', 'bill_payment_debit', 'commission_credit', 'refund_credit', 'admin_adjustment', 'reversal'].map((c) => `<option value="${c}" ${f.ledgerCategory === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>Search</label><input id="wfSearch" value="${esc(f.search)}" placeholder="Ref or description" /></div>
            <button class="btn btn-primary btn-sm" onclick="applyWalletFilters()">Apply</button>
          </div>

          <div class="table-wrap">
            <table>
              <thead><tr><th>Ref / Txn ID</th><th>Date &amp; Time</th><th>Type</th><th>Description</th><th>Credit</th><th>Debit</th><th>Open &rarr; Close</th><th>Status</th></tr></thead>
              <tbody>
                ${w.ledger.map((l) => `
                  <tr>
                    <td class="mono">${esc(l.reference_number)}</td>
                    <td>${new Date(l.created_at).toLocaleString()}</td>
                    <td>${esc(l.ledger_category)}</td>
                    <td>${esc(l.narration)}</td>
                    <td style="color:var(--success);font-weight:700;">${l.entry_type === 'credit' ? inr(l.amount_paise) : '-'}</td>
                    <td style="color:var(--danger);font-weight:700;">${l.entry_type === 'debit' ? inr(l.amount_paise) : '-'}</td>
                    <td class="mono">${inr(l.balance_before_paise)} &rarr; ${inr(l.balance_after_paise)}</td>
                    <td><span class="pill pill-${l.status === 'success' ? 'success' : l.status === 'failed' ? 'failed' : 'pending'}">${esc(l.status)}</span></td>
                  </tr>
                `).join('') || '<tr><td colspan="8">No ledger entries matched.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function renderReports() {
  if (!state.token) return renderAuthGate('Sign in required to view Recharge and Bill Payment Reports.');
  const f = state.reportFilter;
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v))).toString();
  const data = await api(`/api/v1/reports/transactions?${qs}`);

  const categories = [
    ['', 'All Services'],
    ['mobile_recharge', 'Mobile Recharge'],
    ['dth_recharge', 'DTH Recharge'],
    ['electricity', 'Electricity Bill'],
    ['gas', 'Gas Bill'],
    ['water', 'Water Bill'],
    ['other_bills', 'Other Bill Payments']
  ];

  return `
    <section class="section">
      <div class="container">
        <div class="admin-header">
          <h2>Recharge &amp; Bill Payment Reports</h2>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-outline btn-sm" onclick="exportTxnReport('csv')">Download CSV</button>
            <button class="btn btn-outline btn-sm" onclick="exportTxnReport('pdf')">Download PDF</button>
          </div>
        </div>

        <div class="admin-tabs">
          ${categories.map(([code, label]) => `<button class="admin-tab ${f.serviceCategory === code ? 'active' : ''}" onclick="setReportCategory('${code}')">${label}</button>`).join('')}
        </div>

        <div class="card">
          <div class="filter-bar">
            <div class="form-group"><label>Transaction / Ref ID</label><input id="rfTxnId" value="${esc(f.transactionId)}" placeholder="ABS..." /></div>
            <div class="form-group"><label>Mobile / Consumer No.</label><input id="rfMobile" value="${esc(f.mobileNumber)}" placeholder="Number" /></div>
            <div class="form-group"><label>Operator / Biller</label><input id="rfOp" value="${esc(f.operator)}" placeholder="JIO / AIRTEL" /></div>
            <div class="form-group"><label>Status</label>
              <select id="rfStatus">
                <option value="">All Status</option>
                ${['success', 'pending', 'failed', 'refunded'].map((s) => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>From</label><input id="rfFrom" type="date" value="${esc(f.from)}" /></div>
            <div class="form-group"><label>To</label><input id="rfTo" type="date" value="${esc(f.to)}" /></div>
            <button class="btn btn-primary btn-sm" onclick="applyReportFilters()">Filter</button>
          </div>

          <div class="table-wrap">
            <table>
              <thead><tr><th>Ref ID</th><th>Service</th><th>Operator</th><th>Number</th><th>Amount</th><th>Comm</th><th>Status</th><th>Date</th><th>Receipt</th></tr></thead>
              <tbody>
                ${data.transactions.map((t) => `
                  <tr>
                    <td class="mono">${esc(t.reference_id)}</td>
                    <td>${esc(t.service_code || t.bill_category || t.txn_type)}</td>
                    <td>${esc(t.operator_code || t.biller_name || '-')}</td>
                    <td class="mono">${esc(t.subscriber_number || t.consumer_number || '-')}</td>
                    <td>${inr(t.amount_paise)}</td>
                    <td>${inr(t.commission_paise)}</td>
                    <td><span class="pill pill-${t.status === 'success' ? 'success' : t.status === 'failed' || t.status === 'refunded' ? 'failed' : 'pending'}">${esc(t.status)}</span></td>
                    <td>${new Date(t.created_at).toLocaleString()}</td>
                    <td><button class="btn btn-outline btn-sm" onclick="downloadReceiptPdf('${esc(t.id)}','${esc(t.reference_id)}')">Receipt PDF</button></td>
                  </tr>
                `).join('') || '<tr><td colspan="9">No transactions matched your filters.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function renderCommissions() {
  if (!state.token) return renderAuthGate('Sign in required to access your Commission System & Payout History.');
  const data = await api('/api/v1/commissions/summary');
  const s = data.summary || {};

  return `
    <section class="section">
      <div class="container">
        <h2>User Commission System</h2>
        <p class="stat-label">Commissions are credited automatically only after verified successful transactions using duplicate-proof references.</p>

        <div class="grid-4" style="margin:16px 0 20px;">
          <div class="card"><div class="stat-label">Commission Today</div><div class="stat-value">${inr(s.todayCommissionPaise)}</div></div>
          <div class="card"><div class="stat-label">Commission This Month</div><div class="stat-value">${inr(s.monthCommissionPaise)}</div></div>
          <div class="card"><div class="stat-label">Lifetime Commission</div><div class="stat-value">${inr(s.lifetimeCommissionPaise)}</div></div>
          <div class="card"><div class="stat-label">Commission Payouts</div><div class="stat-value">${s.payoutCount || 0}</div></div>
        </div>

        <div class="grid-2">
          <div class="card">
            <h3>Commission Rules (${esc(state.user.role)})</h3>
            <div class="table-wrap"><table><thead><tr><th>Service</th><th>Operator</th><th>Mode</th><th>Rate</th></tr></thead><tbody>
              ${(data.userOverrides || []).map((o) => `<tr><td><strong>${esc(o.service_type)}</strong> (Custom)</td><td>${esc(o.operator_code)}</td><td>${esc(o.commission_mode)}</td><td><strong>${esc(o.rate_value)}</strong></td></tr>`).join('')}
              ${(data.rules || []).map((r) => `<tr><td>${esc(r.service_type)}</td><td>${esc(r.operator_code)}</td><td>${esc(r.commission_mode)}</td><td>${esc(r.rate_value)}</td></tr>`).join('') || '<tr><td colspan="4">No rules configured.</td></tr>'}
            </tbody></table></div>
          </div>

          <div class="card">
            <h3>Commission Transaction History</h3>
            <div class="table-wrap"><table><thead><tr><th>Comm Ref</th><th>Source Txn</th><th>Service</th><th>Earned</th><th>Date</th></tr></thead><tbody>
              ${(data.history || []).map((h) => `<tr><td class="mono">${esc(h.reference_id)}</td><td class="mono">${esc(h.txn_reference_id)}</td><td>${esc(h.service_type)}</td><td style="color:var(--success);font-weight:700;">+${inr(h.commission_paise)}</td><td>${new Date(h.created_at).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="5">No commissions earned yet.</td></tr>'}
            </tbody></table></div>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function renderB2B() {
  if (!state.token) return renderAuthGate('Sign in required to access your B2B & User API Dashboard.');
  const isB2b = ['company', 'company_admin', 'distributor', 'retailer', 'super_admin'].includes(state.user?.role);
  let portalHtml = '';
  let apiDashHtml = '';

  if (isB2b) {
    const data = await api('/api/v1/b2b/overview');
    portalHtml = `
      <div class="grid-3" style="margin-bottom:20px;">
        <div class="card"><div class="stat-label">Wallet Balance</div><div class="stat-value">${inr(data.walletBalancePaise)}</div></div>
        <div class="card"><div class="stat-label">Total Volume</div><div class="stat-value">${inr(data.stats.total_volume_paise)}</div></div>
        <div class="card"><div class="stat-label">Commission Earned</div><div class="stat-value">${inr(data.stats.total_commission_paise)}</div></div>
      </div>
    `;

    if (['company', 'company_admin', 'super_admin'].includes(state.user?.role)) {
      const apiDash = await api('/api/v1/b2b/api-dashboard');
      const u = apiDash.usage || {};
      apiDashHtml = `
        <div class="grid-4" style="margin-bottom:20px;">
          <div class="card"><div class="stat-label">Daily API Requests</div><div class="stat-value">${u.daily_requests || 0}</div></div>
          <div class="card"><div class="stat-label">Successful Requests Today</div><div class="stat-value">${u.daily_success || 0}</div></div>
          <div class="card"><div class="stat-label">Failed Requests Today</div><div class="stat-value">${u.daily_failed || 0}</div></div>
          <div class="card"><div class="stat-label">Avg Latency</div><div class="stat-value">${u.avg_latency_ms || 0} ms</div></div>
        </div>

        <div class="grid-2" style="margin-bottom:20px;">
          <div class="card">
            <h3>API Credentials &amp; Security (Secrets Shown Once)</h3>
            ${apiDash.companies.some((c) => c.approval_status === 'approved') ? `
              <div class="form-group"><label>New API Client Name</label><input id="newApiClientName" placeholder="Production Recharge Switch" /></div>
              <div class="form-group"><label>Initial IP Whitelist (comma-separated)</label><input id="newApiIps" placeholder="203.0.113.10, 203.0.113.11" /></div>
              <div class="form-group"><label>Webhook URL (https://)</label><input id="newApiWebhook" placeholder="https://api.partner.com/abspay/webhook" /></div>
              <button class="btn btn-primary btn-sm" onclick="createApiClient('${esc(apiDash.companies.find((c) => c.approval_status === 'approved').id)}')">Generate Client ID &amp; One-Time Secret</button>
            ` : '<p class="stat-label">Your Company must be approved by Master Admin before generating API credentials.</p>'}
            <div class="table-wrap" style="margin-top:14px;">
              <table><thead><tr><th>Client ID</th><th>Status</th><th>IP Whitelist &amp; Webhook</th><th>Rotate</th></tr></thead><tbody>
                ${apiDash.apiClients.map((c) => `
                  <tr>
                    <td><strong>${esc(c.client_name)}</strong><div class="mono stat-label">${esc(c.client_id)}</div></td>
                    <td>${esc(c.status)} | Live: ${c.live_enabled}</td>
                    <td>
                      <input id="ipList_${esc(c.id)}" class="inline-input" style="width:160px;margin-bottom:4px;" value="${esc((c.ip_whitelist || []).join(', '))}" placeholder="Comma-separated IPs" />
                      <input id="whUrl_${esc(c.id)}" class="inline-input" style="width:160px;" value="${esc(c.webhook_url || '')}" placeholder="https://..." />
                      <button class="btn btn-outline btn-sm" style="margin-top:4px;" onclick="updateApiClientSettings('${esc(c.id)}')">Save</button>
                    </td>
                    <td><button class="btn btn-danger btn-sm" onclick="rotateApiClientSecret('${esc(c.id)}')">Rotate Secret</button></td>
                  </tr>
                `).join('') || '<tr><td colspan="4">No API clients yet.</td></tr>'}
              </tbody></table>
            </div>
          </div>

          <div class="card">
            <h3>API Transaction Reports (${apiDash.apiTransactions.length})</h3>
            <div class="table-wrap" style="max-height:360px;">
              <table><thead><tr><th>Ref ID</th><th>Client</th><th>Service</th><th>Amount</th><th>Status</th></tr></thead><tbody>
                ${apiDash.apiTransactions.map((t) => `<tr><td class="mono">${esc(t.reference_id)}</td><td>${esc(t.client_name)}</td><td>${esc(t.service_code || t.txn_type)}</td><td>${inr(t.amount_paise)}</td><td>${esc(t.status)}</td></tr>`).join('') || '<tr><td colspan="5">No API transactions yet.</td></tr>'}
              </tbody></table>
            </div>
          </div>
        </div>
      `;
    }
  }

  return `
    <section class="section">
      <div class="container">
        <h2>B2B Partner &amp; User API Dashboard</h2>
        ${portalHtml}
        ${apiDashHtml}
        <div class="grid-2">
          <div class="card">
            <h3>Request Bank Settlement</h3>
            <div class="form-group"><label>Amount (INR, min ₹500)</label><input id="settleAmount" type="number" min="500" /></div>
            <div class="form-group"><label>Masked Account</label><input id="settleAcct" placeholder="XXXX1234" /></div>
            <div class="form-group"><label>IFSC Code</label><input id="settleIfsc" placeholder="HDFC0001234" /></div>
            <button class="btn btn-primary btn-sm" onclick="requestSettlement()">Submit Settlement</button>
          </div>
          <div class="card">
            <h3>Partner Application</h3>
            <div class="form-group"><label>Partner Role</label><select id="b2bRole"><option value="company">API Partner Company</option><option value="distributor">Distributor</option><option value="retailer">Retailer</option></select></div>
            <div class="form-group"><label>Company / Shop Name</label><input id="b2bName" placeholder="Business name" /></div>
            <div class="form-group"><label>GSTIN / Territory</label><input id="b2bExtra" placeholder="GSTIN or Territory" /></div>
            <button class="btn btn-primary btn-sm" onclick="registerB2b()">Submit Application</button>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderApiDocs() {
  if (!state.token) return renderAuthGate('Sign in to access the authenticated ABSPAY API Documentation.');
  return `
    <section class="section">
      <div class="container">
        <h2>ABSPAY Master Recharge API — Documentation</h2>
        <div class="card" style="margin-top:16px;">
          <h3>HMAC-SHA256 Signed Request Headers</h3>
          <pre>X-Client-Id: abs_live_xxxxxxxxxxxx
X-Timestamp: 1765780000000
X-Signature: hex(HMAC_SHA256(hmac_secret, timestamp + ":" + method + ":" + path + ":" + rawBody))
Idempotency-Key: unique-uuid-per-transaction</pre>
          <ul>
            <li><code class="mono">GET /api/master/v1/status</code> — Check approved client status &amp; permissions</li>
            <li><code class="mono">GET /api/master/v1/wallet/balance</code> — Query wallet float</li>
            <li><code class="mono">POST /api/master/v1/recharge</code> — Mobile Prepaid/Postpaid &amp; DTH Recharge</li>
            <li><code class="mono">POST /api/master/v1/bills/pay</code> — Authorized BBPS Bill Payments</li>
            <li><code class="mono">GET /api/master/v1/transactions/:referenceId</code> — Transaction status &amp; operator reference</li>
          </ul>
        </div>
      </div>
    </section>
  `;
}

async function renderAbout() {
  const boot = await api('/api/v1/website/bootstrap').catch(() => ({ publicCompanyInfoEnabled: true }));
  return `
    <section class="section">
      <div class="container grid-2">
        <div class="card">
          <h2>About ABSPAY</h2>
          ${boot.publicCompanyInfoEnabled ? `
            <p>ABSPAY is an Indian fintech platform powered by a centralized Hostinger VPS PostgreSQL core for recharges, BBPS bills, B2B partner networks, and Master Recharge APIs.</p>
            <ul>
              <li>Centralized Hostinger VPS OTP &amp; Argon2id + Refresh Token Rotation</li>
              <li>Firebase Cloud Messaging (FCM) exclusively for push notifications</li>
              <li>Immutable PostgreSQL Wallet Ledger with duplicate-proof commission payouts</li>
            </ul>
          ` : '<p class="stat-label">Public company details are currently restricted by Admin.</p>'}
        </div>
        <div class="card">
          <h2>Support Ticket</h2>
          ${state.token ? `
            <div class="form-group"><label>Subject</label><input id="supSubject" placeholder="Transaction / API Support" /></div>
            <div class="form-group"><label>Message</label><textarea id="supMsg" rows="4" placeholder="Describe your query"></textarea></div>
            <button class="btn btn-primary" onclick="submitTicket()">Create Support Ticket</button>
          ` : '<p class="stat-label">Please sign in to raise or view support tickets.</p>'}
        </div>
      </div>
    </section>
  `;
}

async function render() {
  renderTopNavigation();
  try {
    if (state.route === 'admin') {
      root.innerHTML = await window.renderAdminModule();
    } else if (!state.token) {
      if (state.route === 'forgot-password') state.authTab = 'forgot';
      if (state.route === 'about') root.innerHTML = await renderAbout();
      else root.innerHTML = renderAuthGate(state.route !== 'home' ? 'Private portal routes require authentication.' : '');
    } else if (state.route === 'home' || state.route === 'dashboard') {
      root.innerHTML = await renderDashboard();
    } else if (state.route === 'services') {
      root.innerHTML = await renderServices();
    } else if (state.route === 'wallet') {
      root.innerHTML = await renderWallet();
    } else if (state.route === 'reports') {
      root.innerHTML = await renderReports();
    } else if (state.route === 'commissions') {
      root.innerHTML = await renderCommissions();
    } else if (state.route === 'b2b') {
      root.innerHTML = await renderB2B();
    } else if (state.route === 'api-docs') {
      root.innerHTML = renderApiDocs();
    } else if (state.route === 'about') {
      root.innerHTML = await renderAbout();
    } else {
      root.innerHTML = await renderDashboard();
    }
  } catch (err) {
    if (err.status === 401) {
      state.token = '';
      state.user = null;
      root.innerHTML = renderAuthGate('Your session expired. Please sign in again.');
    } else {
      root.innerHTML = `<section class="section"><div class="container"><div class="card"><h3>Error</h3><p>${esc(err.message)}</p></div></div></section>`;
    }
  }
  renderTopNavigation();
}

window.navigate = (route) => {
  state.route = route;
  const targetPath = ROUTE_PATHS[route] || '/';
  if (location.pathname !== targetPath) history.pushState({ route }, '', targetPath);
  render();
};

window.switchAuthTab = (tab) => {
  state.authTab = tab;
  render();
};

window.registerUserFlow = async () => {
  try {
    const data = await api('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: document.getElementById('signupName').value,
        mobile: document.getElementById('signupMobile').value,
        email: document.getElementById('signupEmail').value,
        password: document.getElementById('signupPassword').value,
        preferredLanguage: state.lang,
        platform: 'web',
        deviceId: 'web-browser',
        deviceName: navigator.userAgent.slice(0, 60)
      })
    });
    state.token = data.token;
    state.user = data.user;
    connectWebSocket();
    showToast('Account created');
    navigate('dashboard');
  } catch (e) { showToast(e.message, true); }
};

window.passwordLoginFlow = async () => {
  try {
    const data = await api('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier: document.getElementById('loginIdentifier').value,
        password: document.getElementById('loginPassword').value,
        platform: 'web',
        deviceId: 'web-browser',
        deviceName: navigator.userAgent.slice(0, 60)
      })
    });
    state.token = data.token;
    state.user = data.user;
    connectWebSocket();
    showToast('Signed in');
    navigate('dashboard');
  } catch (e) { showToast(e.message, true); }
};

window.sendOtpFlow = async () => {
  try {
    const channel = document.getElementById('homeOtpChannel').value;
    const recipient = document.getElementById('homeOtpRecipient').value;
    await api('/api/v1/auth/otp/send', { method: 'POST', body: JSON.stringify({ channel, recipient, purpose: 'login' }) });
    document.getElementById('otpVerifyBox').classList.remove('hidden');
    showToast('6-digit OTP dispatched');
  } catch (e) { showToast(e.message, true); }
};

window.verifyOtpFlow = async () => {
  try {
    const channel = document.getElementById('homeOtpChannel').value;
    const recipient = document.getElementById('homeOtpRecipient').value;
    const otp = document.getElementById('homeOtpCode').value;
    const data = await api('/api/v1/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ channel, recipient, otp, platform: 'web', deviceId: 'web-browser', deviceName: navigator.userAgent.slice(0, 60) })
    });
    state.token = data.token;
    state.user = data.user;
    connectWebSocket();
    showToast('Signed in');
    navigate('dashboard');
  } catch (e) { showToast(e.message, true); }
};

window.sendForgotOtpFlow = async () => {
  try {
    const channel = document.getElementById('fpChannel').value;
    const recipient = document.getElementById('fpRecipient').value;
    await api('/api/v1/auth/forgot-password', { method: 'POST', body: JSON.stringify({ channel, recipient }) });
    showToast('Password reset OTP sent via Hostinger VPS');
  } catch (e) { showToast(e.message, true); }
};

window.resetPasswordFlow = async () => {
  try {
    const channel = document.getElementById('fpChannel').value;
    const recipient = document.getElementById('fpRecipient').value;
    const otp = document.getElementById('fpOtp').value;
    const newPassword = document.getElementById('fpNewPass').value;
    await api('/api/v1/auth/reset-password', { method: 'POST', body: JSON.stringify({ channel, recipient, otp, newPassword }) });
    showToast('Password updated. Sign in with your new password.');
    switchAuthTab('signin');
  } catch (e) { showToast(e.message, true); }
};

window.syncServiceOperators = () => {
  try {
    const payload = JSON.parse(document.getElementById('svcOpsPayload').textContent || '{}');
    const code = document.getElementById('rechServiceCode').value;
    const ops = payload[code] || [];
    document.getElementById('rechOperator').innerHTML = ops.map((o) => `<option value="${esc(o.operatorCode)}">${esc(o.operatorName)}</option>`).join('');
  } catch {}
};

window.submitRecharge = async () => {
  try {
    const serviceCode = document.getElementById('rechServiceCode').value;
    const operatorCode = document.getElementById('rechOperator').value;
    const subscriberNumber = document.getElementById('rechNumber').value;
    const amountRupees = document.getElementById('rechAmount').value;
    const isDth = serviceCode === 'dth';
    const endpoint = isDth ? '/api/v1/recharge/dth' : '/api/v1/recharge/mobile';
    const body = isDth
      ? { subscriberId: subscriberNumber, operatorCode, amountRupees }
      : { subscriberNumber, operatorCode, amountRupees, serviceType: serviceCode === 'mobile_postpaid' ? 'postpaid' : 'prepaid' };
    const data = await api(endpoint, { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(body) });
    showToast(`Recharge ${data.transaction.status.toUpperCase()} — Ref: ${data.transaction.reference_id}`);
  } catch (e) { showToast(e.message, true); }
};

window.fetchBill = async () => {
  try {
    const category = document.getElementById('billCategory').value;
    const billerId = document.getElementById('billBillerId').value;
    const consumerNumber = document.getElementById('billConsumerNo').value;
    const res = await api('/api/v1/bills/fetch', { method: 'POST', body: JSON.stringify({ category, billerId, consumerNumber }) });
    showToast(`Bill fetched: ${JSON.stringify(res.bill)}`);
  } catch (e) { showToast(e.message, true); }
};

window.payBill = async () => {
  try {
    const category = document.getElementById('billCategory').value;
    const billerId = document.getElementById('billBillerId').value;
    const consumerNumber = document.getElementById('billConsumerNo').value;
    const amountRupees = document.getElementById('billAmount').value;
    const res = await api('/api/v1/bills/pay', { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify({ category, billerId, consumerNumber, amountRupees }) });
    showToast(`Bill status: ${res.transaction.status}`);
  } catch (e) { showToast(e.message, true); }
};

window.initiateTopup = async () => {
  try {
    const amountRupees = document.getElementById('topupAmount').value;
    const res = await api('/api/v1/payments/initiate', { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify({ amountRupees }) });
    showToast(`Gateway order created: ${res.order.gatewayOrderId}`);
  } catch (e) { showToast(e.message, true); }
};

window.applyWalletFilters = () => {
  state.walletFilter = {
    preset: document.getElementById('wfPreset').value,
    from: document.getElementById('wfFrom').value,
    to: document.getElementById('wfTo').value,
    ledgerCategory: document.getElementById('wfCategory').value,
    search: document.getElementById('wfSearch').value.trim(),
    status: ''
  };
  if (state.walletFilter.from || state.walletFilter.to) state.walletFilter.preset = 'custom';
  render();
};

window.exportWalletReport = async (format) => {
  try {
    const qs = new URLSearchParams({ ...state.walletFilter, format }).toString();
    await downloadWithAuth(`/api/v1/wallet/reports/export?${qs}`, `ABSPAY_Wallet_Report.${format}`);
  } catch (e) { showToast(e.message, true); }
};

window.setReportCategory = (cat) => {
  state.reportFilter.serviceCategory = cat;
  render();
};

window.applyReportFilters = () => {
  state.reportFilter = {
    ...state.reportFilter,
    transactionId: document.getElementById('rfTxnId').value.trim(),
    mobileNumber: document.getElementById('rfMobile').value.trim(),
    operator: document.getElementById('rfOp').value.trim(),
    status: document.getElementById('rfStatus').value,
    from: document.getElementById('rfFrom').value,
    to: document.getElementById('rfTo').value
  };
  render();
};

window.exportTxnReport = async (format) => {
  try {
    const qs = new URLSearchParams({ ...state.reportFilter, format }).toString();
    await downloadWithAuth(`/api/v1/reports/transactions/export?${qs}`, `ABSPAY_Report.${format}`);
  } catch (e) { showToast(e.message, true); }
};

window.downloadReceiptPdf = async (id, refId) => {
  try {
    await downloadWithAuth(`/api/v1/transactions/${id}/receipt?format=pdf`, `ABSPAY_Receipt_${refId}.pdf`);
  } catch (e) { showToast(e.message, true); }
};

window.createApiClient = async (companyId) => {
  try {
    const clientName = document.getElementById('newApiClientName').value;
    const ipWhitelist = document.getElementById('newApiIps').value.split(',').map((s) => s.trim()).filter(Boolean);
    const webhookUrl = document.getElementById('newApiWebhook').value.trim();
    const res = await api('/api/v1/b2b/api-clients', { method: 'POST', body: JSON.stringify({ companyId, clientName, ipWhitelist, webhookUrl }) });
    alert(`Save credentials now (NEVER shown again):\nClient ID: ${res.credentials.clientId}\nAPI Secret: ${res.credentials.apiSecret}\nHMAC Secret: ${res.credentials.hmacSigningSecret}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.rotateApiClientSecret = async (id) => {
  if (!confirm('Rotating secrets immediately invalidates the old secret. Continue?')) return;
  try {
    const res = await api(`/api/v1/b2b/api-clients/${id}/rotate-secret`, { method: 'POST' });
    alert(`New credentials (NEVER shown again):\nClient ID: ${res.credentials.clientId}\nAPI Secret: ${res.credentials.apiSecret}\nHMAC Secret: ${res.credentials.hmacSigningSecret}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.updateApiClientSettings = async (id) => {
  try {
    const ipWhitelist = document.getElementById(`ipList_${id}`).value.split(',').map((s) => s.trim()).filter(Boolean);
    const webhookUrl = document.getElementById(`whUrl_${id}`).value.trim();
    await api(`/api/v1/b2b/api-clients/${id}`, { method: 'PATCH', body: JSON.stringify({ ipWhitelist, webhookUrl }) });
    showToast('IP whitelist & webhook saved');
  } catch (e) { showToast(e.message, true); }
};

window.requestSettlement = async () => {
  try {
    await api('/api/v1/b2b/settlements', {
      method: 'POST',
      body: JSON.stringify({
        amountRupees: document.getElementById('settleAmount').value,
        bankAccountMasked: document.getElementById('settleAcct').value,
        ifscCode: document.getElementById('settleIfsc').value
      })
    });
    showToast('Settlement requested');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.registerB2b = async () => {
  try {
    const accountType = document.getElementById('b2bRole').value;
    const name = document.getElementById('b2bName').value;
    const extra = document.getElementById('b2bExtra').value;
    await api('/api/v1/auth/b2b/register', { method: 'POST', body: JSON.stringify({ accountType, companyName: name, shopName: name, gstin: extra, territory: extra }) });
    showToast('Partner application submitted');
    await tryRefreshAccessToken();
    render();
  } catch (e) { showToast(e.message, true); }
};

window.submitTicket = async () => {
  try {
    const res = await api('/api/v1/support/tickets', { method: 'POST', body: JSON.stringify({ subject: document.getElementById('supSubject').value, message: document.getElementById('supMsg').value }) });
    showToast(`Support ticket created: ${res.ticket.ticket_number}`);
  } catch (e) { showToast(e.message, true); }
};

// Admin Actions
window.toggleAdminTotpField = () => { state.adminRequires2fa = !state.adminRequires2fa; render(); };
window.setAdminTab = (tab) => { state.adminTab = tab; render(); };

window.adminLogin = async () => {
  try {
    const email = document.getElementById('admEmail').value.trim();
    const password = document.getElementById('admPass').value;
    const totpEl = document.getElementById('admTotp');
    const res = await api('/api/v1/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, totpCode: totpEl ? totpEl.value.trim() || undefined : undefined })
    });
    state.token = res.token;
    state.user = res.user;
    state.adminRequires2fa = false;
    connectWebSocket();
    showToast('Authenticated to ABSPAY Master Admin');
    render();
  } catch (e) {
    if (e.data?.requires2fa) state.adminRequires2fa = true;
    showToast(e.message, true);
    render();
  }
};

window.adminLogout = async () => {
  await api('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
  state.token = '';
  state.user = null;
  state.selectedAdminUserReport = null;
  if (state.ws) state.ws.close();
  render();
};

window.searchAdminUsers = () => {
  state.adminUserSearch = document.getElementById('adminUserSearchInput').value.trim();
  render();
};

window.createAdminUser = async () => {
  try {
    await api('/api/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        fullName: document.getElementById('admNewName').value,
        mobile: document.getElementById('admNewMobile').value,
        email: document.getElementById('admNewEmail').value,
        password: document.getElementById('admNewPassInput').value,
        role: document.getElementById('admNewRole').value
      })
    });
    showToast('User created');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.saveCustomerAdmin = async (id) => {
  try {
    const isActive = document.getElementById(`custActive_${id}`).value === 'true';
    let suspensionReason;
    if (!isActive) {
      suspensionReason = prompt('Enter mandatory reason for suspending/blocking this account (min 3 chars):', 'Policy compliance review');
      if (!suspensionReason || suspensionReason.trim().length < 3) {
        return showToast('Suspension reason is mandatory.', true);
      }
    }
    await api(`/api/v1/admin/customers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        role: document.getElementById(`custRole_${id}`).value,
        kycStatus: document.getElementById(`custKyc_${id}`).value,
        isActive,
        suspensionReason: suspensionReason ? suspensionReason.trim() : undefined,
        dailyTxnLimitRupees: Number(document.getElementById(`custDaily_${id}`).value) || 500000
      })
    });
    showToast('User updated');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.openUserFinancialReport = async (id) => {
  try {
    state.selectedAdminUserReport = await api(`/api/v1/admin/users/${id}/financial-report`);
    state.adminUserDataSubTab = 'profile';
    render();
  } catch (e) { showToast(e.message, true); }
};

window.inspectUserData = async (id) => {
  try {
    const qs = new URLSearchParams({
      ...(state.adminUserDataFrom ? { from: state.adminUserDataFrom } : {}),
      ...(state.adminUserDataTo ? { to: state.adminUserDataTo } : {})
    }).toString();
    state.selectedAdminUserReport = await api(`/api/v1/admin/user-data/${id}${qs ? `?${qs}` : ''}`);
    state.adminTab = 'userData';
    state.adminUserDataSubTab = 'profile';
    render();
  } catch (e) { showToast(e.message, true); }
};

window.applyUserReportDateFilter = async (id) => {
  try {
    state.adminUserDataFrom = document.getElementById('udFrom')?.value || '';
    state.adminUserDataTo = document.getElementById('udTo')?.value || '';
    const qs = new URLSearchParams({
      ...(state.adminUserDataFrom ? { from: state.adminUserDataFrom } : {}),
      ...(state.adminUserDataTo ? { to: state.adminUserDataTo } : {})
    }).toString();
    state.selectedAdminUserReport = await api(`/api/v1/admin/user-data/${id}${qs ? `?${qs}` : ''}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.setUserDataSubTab = (subTab) => {
  state.adminUserDataSubTab = subTab;
  render();
};

window.applyUserDataFilters = () => {
  state.adminUserDataPage = 1;
  state.adminUserDataQ = document.getElementById('udSearchQ')?.value.trim() || '';
  state.adminUserDataRole = document.getElementById('udFilterRole')?.value || '';
  state.adminUserDataStatus = document.getElementById('udFilterStatus')?.value || '';
  state.adminUserDataKyc = document.getElementById('udFilterKyc')?.value || '';
  render();
};

window.resetUserDataFilters = () => {
  state.adminUserDataPage = 1;
  state.adminUserDataQ = '';
  state.adminUserDataRole = '';
  state.adminUserDataStatus = '';
  state.adminUserDataKyc = '';
  render();
};

window.changeUserDataPage = (delta) => {
  state.adminUserDataPage = Math.max(1, (state.adminUserDataPage || 1) + delta);
  render();
};

window.closeUserFinancialReport = () => {
  state.selectedAdminUserReport = null;
  render();
};

window.exportUserReport = async (id, format) => {
  try {
    await downloadWithAuth(`/api/v1/admin/users/${id}/financial-report/export?format=${format}`, `ABSPAY_UserReport_${id}.${format}`);
  } catch (e) { showToast(e.message, true); }
};

window.exportUserSectionReport = async (id, section, format) => {
  try {
    const qs = new URLSearchParams({
      section,
      format,
      ...(state.adminUserDataFrom ? { from: state.adminUserDataFrom } : {}),
      ...(state.adminUserDataTo ? { to: state.adminUserDataTo } : {})
    }).toString();
    await downloadWithAuth(`/api/v1/admin/user-data/${id}/export?${qs}`, `ABSPAY_User_${section}_${id}.${format}`);
    showToast(`Exported ${section} report (${format.toUpperCase()})`);
  } catch (e) { showToast(e.message, true); }
};

window.saveUserServiceOverride = async (userId) => {
  try {
    const serviceCode = document.getElementById('usrSvcCode').value;
    const isEnabled = document.getElementById('usrSvcAllow').value === 'true';
    await api(`/api/v1/admin/users/${userId}/services/${serviceCode}`, { method: 'PUT', body: JSON.stringify({ isEnabled }) });
    showToast('User service permission updated');
  } catch (e) { showToast(e.message, true); }
};

window.saveUserCommissionOverride = async (userId) => {
  try {
    await api(`/api/v1/admin/users/${userId}/commissions`, {
      method: 'PUT',
      body: JSON.stringify({
        serviceType: document.getElementById('usrCommSvc').value.trim(),
        commissionMode: document.getElementById('usrCommMode').value,
        rateValue: Number(document.getElementById('usrCommRate').value)
      })
    });
    showToast('User commission override saved');
  } catch (e) { showToast(e.message, true); }
};

window.saveServiceConfig = async (code) => {
  try {
    await api(`/api/v1/admin/services/${code}`, {
      method: 'PUT',
      body: JSON.stringify({
        providerCode: document.getElementById(`svcProv_${code}`).value,
        isEnabled: document.getElementById(`svcEn_${code}`).value === 'true',
        maintenanceMode: document.getElementById(`svcMaint_${code}`).value === 'true',
        b2bApiEnabled: document.getElementById(`svcB2b_${code}`).value === 'true',
        minAmountRupees: Number(document.getElementById(`svcMin_${code}`).value),
        maxAmountRupees: Number(document.getElementById(`svcMax_${code}`).value),
        dailyLimitRupees: Number(document.getElementById(`svcDaily_${code}`).value)
      })
    });
    showToast(`Service ${code} updated`);
  } catch (e) { showToast(e.message, true); }
};

window.saveOperatorConfig = async (op) => {
  try {
    await api(`/api/v1/admin/operators/${op}`, {
      method: 'PUT',
      body: JSON.stringify({
        isEnabled: document.getElementById(`opEn_${op}`).value === 'true',
        minAmountRupees: Number(document.getElementById(`opMin_${op}`).value),
        maxAmountRupees: Number(document.getElementById(`opMax_${op}`).value)
      })
    });
    showToast(`Operator ${op} updated`);
  } catch (e) { showToast(e.message, true); }
};

window.submitAdminWalletAdjust = async () => {
  try {
    const userId = document.getElementById('adjUserId').value;
    const res = await api(`/api/v1/admin/users/${userId}/wallet-adjust`, {
      method: 'POST',
      body: JSON.stringify({
        direction: document.getElementById('adjDirection').value,
        amountRupees: Number(document.getElementById('adjAmount').value),
        referenceId: document.getElementById('adjRef').value.trim(),
        reason: document.getElementById('adjReason').value.trim()
      })
    });
    showToast(`Adjustment recorded (${res.referenceNumber})`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.applyAdminTxnFilters = () => {
  state.adminTxnPage = 1;
  state.adminTxnQ = document.getElementById('admTxnQ').value.trim();
  state.adminTxnService = document.getElementById('admTxnSvc').value.trim();
  state.adminTxnStatus = document.getElementById('admTxnStatus').value;
  render();
};

window.changeAdminTxnPage = (delta) => {
  state.adminTxnPage = Math.max(1, (state.adminTxnPage || 1) + delta);
  render();
};

window.exportAdminTxns = async (format) => {
  try {
    const qs = new URLSearchParams({ q: state.adminTxnQ || '', service: state.adminTxnService || '', status: state.adminTxnStatus || '', format }).toString();
    await downloadWithAuth(`/api/v1/admin/transactions/export?${qs}`, `ABSPAY_Admin_Transactions.${format}`);
  } catch (e) { showToast(e.message, true); }
};

window.reconcileAdminTxn = async (id) => {
  try {
    const res = await api(`/api/v1/admin/transactions/${id}/reconcile`, { method: 'POST' });
    showToast(res.message || `Reconciled: ${res.transaction?.status}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.saveRolePermissions = async (role) => {
  try {
    const permissions = JSON.parse(document.getElementById(`rolePerm_${role}`).value);
    await api(`/api/v1/admin/roles/${role}`, { method: 'PUT', body: JSON.stringify({ permissions }) });
    showToast(`Permissions saved for ${role}`);
  } catch (e) { showToast(e.message, true); }
};

window.updateCompanyStatus = async (id, approvalStatus) => {
  try {
    await api(`/api/v1/admin/companies/${id}`, { method: 'PATCH', body: JSON.stringify({ approvalStatus }) });
    showToast(`Company marked ${approvalStatus}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.updatePartnerStatus = async (type, id, status) => {
  try {
    await api(`/api/v1/admin/${type}/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    showToast(`Updated to ${status}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.saveApiClient = async (id) => {
  try {
    await api(`/api/v1/admin/api-clients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: document.getElementById(`apiStatus_${id}`).value,
        liveEnabled: document.getElementById(`apiLive_${id}`).value === 'true',
        rateLimitPerMin: parseInt(document.getElementById(`apiRate_${id}`).value, 10) || 120
      })
    });
    showToast('API client updated');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.saveProvider = async (code) => {
  try {
    await api(`/api/v1/admin/providers/${encodeURIComponent(code)}`, {
      method: 'PUT',
      body: JSON.stringify({
        baseUrl: document.getElementById(`provUrl_${code}`).value.trim(),
        isSandbox: document.getElementById(`provSandbox_${code}`).value === 'true',
        isActive: document.getElementById(`provActive_${code}`).value === 'true'
      })
    });
    showToast(`Provider ${code} saved`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.processRefund = async (txnId) => {
  const reason = prompt('Enter mandatory refund reason (min 5 chars):', 'Verified provider failure refund');
  if (!reason || reason.trim().length < 5) return;
  try {
    await api(`/api/v1/admin/refunds/${txnId}/process`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
    showToast('Refund processed');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.processSettlement = async (id, status) => {
  try {
    const utr = document.getElementById(`utr_${id}`)?.value?.trim() || '';
    await api(`/api/v1/admin/settlements/${id}/process`, { method: 'POST', body: JSON.stringify({ status, utrNumber: utr }) });
    showToast(`Settlement ${status}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.createCommissionRule = async () => {
  try {
    await api('/api/v1/admin/commissions', {
      method: 'POST',
      body: JSON.stringify({
        ruleName: document.getElementById('commRuleName').value.trim(),
        targetRole: document.getElementById('commTargetRole').value,
        serviceType: document.getElementById('commServiceType').value.trim(),
        operatorCode: document.getElementById('commOperator').value.trim() || 'ALL',
        commissionMode: document.getElementById('commMode').value,
        rateValue: parseFloat(document.getElementById('commRate').value),
        distributorSharePercent: parseFloat(document.getElementById('commDistShare')?.value || '0') || 0,
        superDistributorSharePercent: parseFloat(document.getElementById('commSdShare')?.value || '0') || 0
      })
    });
    showToast('Commission rule created');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.previewCommissionLive = async () => {
  try {
    const res = await api('/api/v1/admin/commissions/preview', {
      method: 'POST',
      body: JSON.stringify({
        role: document.getElementById('prevRole').value,
        serviceType: document.getElementById('prevSvc').value.trim(),
        operatorCode: document.getElementById('prevOp').value.trim() || 'ALL',
        amountRupees: Number(document.getElementById('prevAmt').value) || 100
      })
    });
    state.commissionPreviewResult = res.preview;
    render();
  } catch (e) { showToast(e.message, true); }
};

window.toggleTheme = () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  document.body.setAttribute('data-theme', state.theme);
  const btn = document.getElementById('themeToggleBtn');
  if (btn) btn.textContent = state.theme === 'dark' ? 'Light' : 'Dark';
  if (state.route === 'admin') render();
};
window.toggleAdminSidebar = () => { state.adminSidebarCollapsed = !state.adminSidebarCollapsed; render(); };
window.toggleAdminMobileMenu = () => { state.adminMobileMenu = !state.adminMobileMenu; render(); };
window.toggleAdminLiveStream = () => { state.adminAutoLive = !(state.adminAutoLive !== false); render(); };
window.closeOneTimeModal = () => { state.oneTimeSecretModal = null; if (window.renderAdminOneTimeModal) window.renderAdminOneTimeModal(); };
window.copyOneTimeSecret = async () => {
  if (state.oneTimeSecretModal?.bodyText && navigator.clipboard) {
    await navigator.clipboard.writeText(state.oneTimeSecretModal.bodyText).catch(() => {});
    showToast('Copied to clipboard');
  }
};

// Super Distributors & Distributors
window.createSuperDistributor = async () => {
  try {
    await api('/api/v1/admin/super-distributors', {
      method: 'POST',
      body: JSON.stringify({
        fullName: document.getElementById('sdName').value.trim(),
        businessName: document.getElementById('sdBiz').value.trim(),
        mobile: document.getElementById('sdMobile').value.trim(),
        email: document.getElementById('sdEmail').value.trim(),
        password: document.getElementById('sdPass').value,
        region: document.getElementById('sdRegion').value.trim(),
        commissionSharePercent: Number(document.getElementById('sdShare').value) || 0.5
      })
    });
    showToast('Super Distributor created');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.setSuperDistStatus = async (id, status) => {
  const reason = status === 'suspended' ? prompt('Enter suspension reason (min 3 chars):', 'Compliance review') : '';
  if (status === 'suspended' && (!reason || reason.trim().length < 3)) return;
  try {
    await api(`/api/v1/admin/super-distributors/${id}`, { method: 'PATCH', body: JSON.stringify({ status, reason }) });
    showToast(`Super Distributor marked ${status}`);
    render();
  } catch (e) { showToast(e.message, true); }
};
window.viewSuperDistHierarchy = async (id) => {
  try { state.selectedSuperDistHierarchy = await api(`/api/v1/admin/super-distributors/${id}/hierarchy`); render(); }
  catch (e) { showToast(e.message, true); }
};
window.closeSuperDistHierarchy = () => { state.selectedSuperDistHierarchy = null; render(); };

window.createDistributor = async () => {
  try {
    await api('/api/v1/admin/distributors', {
      method: 'POST',
      body: JSON.stringify({
        fullName: document.getElementById('distName').value.trim(),
        businessName: document.getElementById('distBiz').value.trim(),
        mobile: document.getElementById('distMobile').value.trim(),
        email: document.getElementById('distEmail').value.trim(),
        password: document.getElementById('distPass').value,
        territory: document.getElementById('distTerr').value.trim(),
        superDistributorId: document.getElementById('distParentSd').value || null,
        commissionSharePercent: Number(document.getElementById('distShare').value) || 0.25
      })
    });
    showToast('Distributor created');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.saveDistributor = async (id) => {
  try {
    await api(`/api/v1/admin/distributors/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        superDistributorId: document.getElementById(`distSd_${id}`).value,
        commissionSharePercent: Number(document.getElementById(`distShare_${id}`).value) || 0,
        status: document.getElementById(`distStat_${id}`).value
      })
    });
    showToast('Distributor updated');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.viewDistributorReport = async (id) => {
  try { state.selectedDistReport = await api(`/api/v1/admin/distributors/${id}/report`); render(); }
  catch (e) { showToast(e.message, true); }
};
window.closeDistReport = () => { state.selectedDistReport = null; render(); };

// Sub API Partners
window.createSubApiPartner = async () => {
  try {
    const res = await api('/api/v1/admin/sub-api-partners', {
      method: 'POST',
      body: JSON.stringify({
        fullName: document.getElementById('sapName').value.trim(),
        partnerName: document.getElementById('sapBrand').value.trim(),
        email: document.getElementById('sapEmail').value.trim(),
        mobile: document.getElementById('sapMobile').value.trim(),
        password: document.getElementById('sapPass').value,
        webhookUrl: document.getElementById('sapWebhook').value.trim(),
        ipWhitelist: document.getElementById('sapIps').value.split(',').map((s) => s.trim()).filter(Boolean),
        allowedServices: document.getElementById('sapSvcs').value.split(',').map((s) => s.trim()).filter(Boolean),
        rateLimitPerMin: Number(document.getElementById('sapRate').value) || 60
      })
    });
    state.oneTimeSecretModal = {
      title: 'Sub API Partner Credentials (Shown Once)',
      note: res.oneTimeCredentials?.note,
      bodyText: `Client ID: ${res.oneTimeCredentials?.clientId}\nAPI Secret: ${res.oneTimeCredentials?.apiSecret}\nHMAC Signing Secret: ${res.oneTimeCredentials?.hmacSigningSecret}`
    };
    showToast('Sub API Partner created');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.saveSubApiPartner = async (id) => {
  try {
    await api(`/api/v1/admin/sub-api-partners/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        rateLimitPerMin: Number(document.getElementById(`sapRate_${id}`).value) || 60,
        liveEnabled: document.getElementById(`sapLive_${id}`).value === 'true',
        ipWhitelist: document.getElementById(`sapIp_${id}`).value.split(',').map((s) => s.trim()).filter(Boolean),
        webhookUrl: document.getElementById(`sapWh_${id}`).value.trim()
      })
    });
    showToast('Partner configuration saved');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.rotateSubPartnerSecret = async (clientId) => {
  if (!confirm('Rotating immediately invalidates old API & HMAC secrets. Continue?')) return;
  try {
    const res = await api(`/api/v1/admin/api-clients/${clientId}/rotate-secret`, { method: 'POST' });
    state.oneTimeSecretModal = {
      title: 'Rotated API & HMAC Secrets (Shown Once)',
      note: res.oneTimeCredentials?.note,
      bodyText: `Client ID: ${res.oneTimeCredentials?.clientId}\nAPI Secret: ${res.oneTimeCredentials?.apiSecret}\nHMAC Signing Secret: ${res.oneTimeCredentials?.hmacSigningSecret}`
    };
    render();
  } catch (e) { showToast(e.message, true); }
};
window.revokeSubPartnerClient = async (clientId) => {
  if (!confirm('Revoke this API Client immediately?')) return;
  try {
    await api(`/api/v1/admin/api-clients/${clientId}/revoke`, { method: 'POST' });
    showToast('API Client revoked');
    render();
  } catch (e) { showToast(e.message, true); }
};

// All Service APIs
window.addApiProvider = async () => {
  try {
    await api('/api/v1/admin/api-providers', {
      method: 'POST',
      body: JSON.stringify({
        providerCode: document.getElementById('newProvCode').value.trim(),
        providerName: document.getElementById('newProvName').value.trim(),
        category: document.getElementById('newProvCat').value,
        baseUrl: document.getElementById('newProvUrl').value.trim(),
        apiKey: document.getElementById('newProvKey').value,
        apiSecret: document.getElementById('newProvSec').value,
        routingWeight: Number(document.getElementById('newProvWeight').value) || 100
      })
    });
    showToast('Upstream API Provider added');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.saveApiProvider = async (code) => {
  try {
    await api(`/api/v1/admin/api-providers/${encodeURIComponent(code)}`, {
      method: 'PUT',
      body: JSON.stringify({
        baseUrl: document.getElementById(`apUrl_${code}`).value.trim(),
        apiKey: document.getElementById(`apKey_${code}`).value.trim() || undefined,
        timeoutMs: Number(document.getElementById(`apTo_${code}`).value) || 15000,
        routingWeight: Number(document.getElementById(`apWt_${code}`).value) || 100,
        isSandbox: document.getElementById(`apSbx_${code}`).value === 'true',
        isActive: document.getElementById(`apAct_${code}`).value === 'true'
      })
    });
    showToast(`Provider ${code} updated`);
    render();
  } catch (e) { showToast(e.message, true); }
};
window.pingApiProvider = async (code) => {
  try {
    const res = await api(`/api/v1/admin/api-providers/${encodeURIComponent(code)}/health-check`, { method: 'POST' });
    showToast(`Health ${code}: ${res.health?.status} (${res.health?.latencyMs ?? '-'} ms)`);
    render();
  } catch (e) { showToast(e.message, true); }
};

// OTP Setup
window.saveEmailOtpConfig = async () => {
  try {
    await api('/api/v1/admin/otp/email', {
      method: 'PUT',
      body: JSON.stringify({
        host: document.getElementById('emHost').value.trim(),
        port: Number(document.getElementById('emPort').value) || 465,
        username: document.getElementById('emUser').value.trim(),
        password: document.getElementById('emPass').value || undefined,
        senderName: document.getElementById('emSenderName').value.trim(),
        senderEmail: document.getElementById('emSenderEmail').value.trim(),
        expiryMinutes: Number(document.getElementById('emExpiry').value) || 10,
        resendCooldownSeconds: Number(document.getElementById('emCooldown').value) || 60,
        templates: { login: document.getElementById('emTplLogin').value.trim() }
      })
    });
    showToast('Hostinger SMTP Email OTP saved');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.sendTestEmailOtpAdmin = async () => {
  try {
    const res = await api('/api/v1/admin/otp/email/test', {
      method: 'POST',
      body: JSON.stringify({ recipientEmail: document.getElementById('emTestAddr').value.trim() })
    });
    showToast(`Test Email OTP sent to ${res.recipientMasked}`);
    render();
  } catch (e) { showToast(e.message, true); }
};
window.saveSmsOtpConfig = async () => {
  try {
    await api('/api/v1/admin/otp/sms', {
      method: 'PUT',
      body: JSON.stringify({
        providerName: document.getElementById('smProv').value.trim(),
        providerUrl: document.getElementById('smUrl').value.trim(),
        authKey: document.getElementById('smKey').value || undefined,
        entityId: document.getElementById('smEntity').value.trim(),
        senderId: document.getElementById('smSender').value.trim(),
        maxPerHour: Number(document.getElementById('smMaxHr').value) || 5,
        expiryMinutes: Number(document.getElementById('smExpiry').value) || 10,
        resendCooldownSeconds: Number(document.getElementById('smCooldown').value) || 60,
        templates: { login: { dltTemplateId: document.getElementById('smTplId').value.trim(), text: 'Your ABSPAY login OTP is {{otp}}.' } }
      })
    });
    showToast('DLT SMS OTP config saved');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.sendTestSmsOtpAdmin = async () => {
  try {
    const res = await api('/api/v1/admin/otp/sms/test', {
      method: 'POST',
      body: JSON.stringify({ recipientMobile: document.getElementById('smTestMob').value.trim() })
    });
    showToast(`Test SMS OTP sent to ${res.recipientMasked}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

// 2FA & Security Center
window.saveGlobal2faPolicy = async () => {
  try {
    await api('/api/v1/admin/security/2fa-policy', {
      method: 'PUT',
      body: JSON.stringify({
        globalEnforcement: document.getElementById('pol2faGlobal').value,
        enforcePrivilegedRoles: document.getElementById('pol2faPriv').value === 'true'
      })
    });
    showToast('Global 2FA policy updated');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.generateAdminBackupCodes = async () => {
  try {
    const res = await api('/api/v1/admin/security/backup-codes', { method: 'POST' });
    state.oneTimeSecretModal = {
      title: '2FA Single-Use Backup Recovery Codes',
      note: res.note,
      bodyText: (res.backupCodes || []).join('\n')
    };
    render();
  } catch (e) { showToast(e.message, true); }
};
window.emergencyResetUser2fa = async (id) => {
  const reason = prompt('Enter mandatory audit reason for emergency 2FA reset (min 5 chars):', 'User verified identity after device loss');
  if (!reason || reason.trim().length < 5) return;
  try {
    await api(`/api/v1/admin/security/users/${id}/emergency-2fa-reset`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
    showToast('Emergency 2FA reset logged & sessions revoked');
    render();
  } catch (e) { showToast(e.message, true); }
};
window.revokeUserSession = async (sessionId) => {
  try {
    await api(`/api/v1/admin/sessions/${sessionId}/revoke`, { method: 'POST' });
    showToast('Session revoked');
    render();
  } catch (e) { showToast(e.message, true); }
};

// Payment Gateways
window.savePaymentGateway = async (code) => {
  try {
    await api(`/api/v1/admin/payment-gateways/${encodeURIComponent(code)}`, {
      method: 'PUT',
      body: JSON.stringify({
        baseUrl: document.getElementById(`gwUrl_${code}`).value.trim(),
        keyId: document.getElementById(`gwKeyId_${code}`).value.trim() || undefined,
        keySecret: document.getElementById(`gwSecret_${code}`).value.trim() || undefined,
        webhookSecret: document.getElementById(`gwWh_${code}`).value.trim() || undefined,
        supportedMethods: document.getElementById(`gwMethods_${code}`).value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
        isSandbox: document.getElementById(`gwSbx_${code}`).value === 'true',
        isActive: document.getElementById(`gwAct_${code}`).value === 'true'
      })
    });
    showToast(`Payment Gateway ${code} updated`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.broadcastFcm = async () => {
  try {
    const res = await api('/api/v1/admin/notifications/broadcast', {
      method: 'POST',
      body: JSON.stringify({ title: document.getElementById('fcmTitle').value, body: document.getElementById('fcmBody').value })
    });
    showToast(`FCM push queued for ${res.dispatchedCount} accounts`);
  } catch (e) { showToast(e.message, true); }
};

window.setupAdmin2fa = async () => {
  try { state.pending2faSetup = await api('/api/v1/admin/security/2fa/setup', { method: 'POST' }); render(); }
  catch (e) { showToast(e.message, true); }
};
window.enableAdmin2fa = async () => {
  try {
    await api('/api/v1/admin/security/2fa/enable', { method: 'POST', body: JSON.stringify({ totpCode: document.getElementById('enable2faCode').value.trim() }) });
    state.user.totpEnabled = true; state.pending2faSetup = null;
    showToast('2FA enabled'); render();
  } catch (e) { showToast(e.message, true); }
};
window.disableAdmin2fa = async () => {
  try {
    await api('/api/v1/admin/security/2fa/disable', { method: 'POST', body: JSON.stringify({ currentPassword: document.getElementById('disable2faPass').value }) });
    state.user.totpEnabled = false; showToast('2FA disabled'); render();
  } catch (e) { showToast(e.message, true); }
};
window.changeAdminPassword = async () => {
  try {
    await api('/api/v1/admin/security/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: document.getElementById('admCurrPass').value, newPassword: document.getElementById('admNewPass').value }) });
    showToast('Admin password updated');
  } catch (e) { showToast(e.message, true); }
};

document.getElementById('langSelect').addEventListener('change', async (e) => {
  state.lang = e.target.value;
  if (state.token) api('/api/v1/customer/preferences', { method: 'PATCH', body: JSON.stringify({ preferredLanguage: state.lang }) }).catch(() => {});
  render();
});

document.getElementById('authActionBtn').addEventListener('click', async () => {
  if (state.user) {
    await api('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
    state.token = '';
    state.user = null;
    if (state.ws) state.ws.close();
    navigate('home');
  } else {
    navigate('home');
  }
});

window.addEventListener('popstate', () => { state.route = resolveRouteFromLocation(); render(); });
initSession().then(render);
