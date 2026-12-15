const I18N = {
  en: {
    tagline: 'Smart Recharge. Secure Payments. Powerful APIs.',
    nav_home: 'Home',
    nav_services: 'Recharge & Bills',
    nav_wallet: 'Wallet & History',
    nav_b2b: 'B2B & Portals',
    nav_api: 'API Docs',
    nav_admin: 'Admin Panel',
    nav_about: 'About & Support',
    btn_login: 'OTP Login',
    hero_title: 'India’s Unified Recharge, BBPS & Master API Fintech Platform',
    hero_sub: 'Instant mobile & DTH recharge, BBPS utility payments, B2B distributor/retailer portals, and enterprise Master Recharge APIs backed by one centralized Hostinger VPS PostgreSQL core.'
  },
  bn: {
    tagline: 'স্মার্ট রিচার্জ। নিরাপদ পেমেন্ট। শক্তিশালী এপিআই।',
    nav_home: 'হোম',
    nav_services: 'রিচার্জ ও বিল',
    nav_wallet: 'ওয়ালেট ও ইতিহাস',
    nav_b2b: 'বিটুবি পোর্টাল',
    nav_api: 'এপিআই ডক্স',
    nav_admin: 'অ্যাডমিন প্যানেল',
    nav_about: 'আমাদের সম্পর্কে',
    btn_login: 'ওটিপি লগইন',
    hero_title: 'ভারতের সমন্বিত রিচার্জ, বিবিপিএস এবং মাস্টার এপিআই ফিনটেক প্ল্যাটফর্ম',
    hero_sub: 'মোবাইল ও ডিটিএইচ রিচার্জ, বিদ্যুৎ-গ্যাস-জল বিল পেমেন্ট, বিটুবি পোর্টাল এবং নিরাপদ মাস্টার রিচার্জ এপিআই — একটি কেন্দ্রীয় হোস্টিঞ্জার ভিপিএস সার্ভারে।'
  },
  hi: {
    tagline: 'स्मार्ट रिचार्ज। सुरक्षित भुगतान। शक्तिशाली एपीआई।',
    nav_home: 'होम',
    nav_services: 'रिचार्ज और बिल',
    nav_wallet: 'वॉलेट और इतिहास',
    nav_b2b: 'B2B पोर्टल',
    nav_api: 'API डॉक्स',
    nav_admin: 'एडमिन पैनल',
    nav_about: 'परिचय और सहायता',
    btn_login: 'OTP लॉगिन',
    hero_title: 'भारत का एकीकृत रिचार्ज, BBPS और मास्टर API फिनटेक प्लेटफॉर्म',
    hero_sub: 'त्वरित मोबाइल व DTH रिचार्ज, बिजली-गैस-पानी बिल भुगतान, B2B डिस्ट्रीब्यूटर/रिटेलर पोर्टल और एंटरप्राइज मास्टर रिचार्ज API एक केंद्रीय Hostinger VPS सर्वर पर।'
  }
};

const ROUTE_PATHS = {
  home: '/',
  services: '/services',
  wallet: '/wallet',
  b2b: '/b2b',
  'api-docs': '/docs',
  admin: '/admin',
  about: '/about'
};

function resolveRouteFromLocation() {
  const path = location.pathname.replace(/\/+$/, '').toLowerCase();
  if (path === '/admin' || path.startsWith('/admin/')) return 'admin';
  if (path === '/b2b') return 'b2b';
  if (path === '/docs') return 'api-docs';
  if (path === '/portal' || path === '/wallet') return 'wallet';
  if (path === '/services') return 'services';
  if (path === '/about') return 'about';
  const hash = location.hash.replace('#', '');
  return hash || 'home';
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const state = {
  lang: 'en',
  route: resolveRouteFromLocation(),
  adminTab: 'overview',
  adminRequires2fa: false,
  pending2faSetup: null,
  token: sessionStorage.getItem('abspay_jwt') || '',
  user: null,
  ws: null
};

const root = document.getElementById('appRoot');
const toastEl = document.getElementById('toast');

function showToast(msg, isError = false) {
  toastEl.textContent = msg;
  toastEl.style.background = isError ? '#991b1b' : '#06164d';
  toastEl.classList.remove('hidden');
  setTimeout(() => toastEl.classList.add('hidden'), 4200);
}

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
}

function applyTranslations() {
  const dict = I18N[state.lang] || I18N.en;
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
        showToast(`Live Update: ${msg.transaction.reference_id} -> ${msg.transaction.status.toUpperCase()}`);
      }
    } catch {}
  };
  ws.onclose = () => { state.ws = null; };
  state.ws = ws;
}

async function loadSession() {
  if (!state.token) return;
  try {
    const dash = await api('/api/v1/customer/dashboard');
    state.user = dash.profile;
    state.lang = dash.profile.preferredLanguage || state.lang;
    document.getElementById('langSelect').value = state.lang;
    connectWebSocket();
  } catch {
    state.token = '';
    sessionStorage.removeItem('abspay_jwt');
  }
  applyTranslations();
}

let cachedBootstrap = null;

async function ensureBootstrap() {
  if (!cachedBootstrap) {
    cachedBootstrap = await api('/api/v1/website/bootstrap').catch(() => null);
  }
  return cachedBootstrap;
}

async function renderHome() {
  const dict = I18N[state.lang] || I18N.en;
  const boot = await ensureBootstrap();
  const servicesList = boot?.services?.length ? boot.services : [
    { code: 'mobile', name: 'Mobile Recharge', subtitle: 'Prepaid & Postpaid' },
    { code: 'dth', name: 'DTH Recharge', subtitle: 'Tata Play, Airtel, Dish, Sun' },
    { code: 'electricity', name: 'Electricity Bill', subtitle: 'State Boards via BBPS' },
    { code: 'gas', name: 'Gas Bill', subtitle: 'Piped Gas & Cylinders' },
    { code: 'water', name: 'Water Bill', subtitle: 'Municipal Water Boards' },
    { code: 'broadband', name: 'Broadband', subtitle: 'Fiber & Landline' },
    { code: 'fastag', name: 'FASTag Recharge', subtitle: 'NHAI Toll Wallets' },
    { code: 'insurance', name: 'Insurance', subtitle: 'Life, Health & Motor' },
    { code: 'loan', name: 'Loan EMI', subtitle: 'NBFC & Bank EMIs' }
  ];
  const offersHtml = (boot?.offers || []).length
    ? boot.offers.map((o) => `<div class="card"><strong>${o.code}</strong><div>${o.title}</div><div class="stat-label">${o.description}</div></div>`).join('')
    : '<p class="stat-label">No active promo codes configured by Admin yet.</p>';

  return `
    <section class="hero">
      <div class="container hero-grid">
        <div>
          <span class="badge">Hostinger VPS Centralized Core • PostgreSQL + FCM Push</span>
          <h1>${dict.hero_title}</h1>
          <p>${dict.hero_sub}</p>
          <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:20px;">
            <button class="btn btn-primary" onclick="navigate('services')">Start Recharge & Bills</button>
            <button class="btn btn-outline" onclick="navigate('api-docs')">Explore Master Recharge API</button>
          </div>
        </div>
        <div class="card" style="color:var(--text);">
          <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
            <button id="tabSignInBtn" class="btn btn-primary btn-sm" onclick="switchAuthCard('signin')">Sign In</button>
            <button id="tabSignUpBtn" class="btn btn-outline btn-sm" onclick="switchAuthCard('signup')">Sign Up</button>
            <button id="tabOtpBtn" class="btn btn-outline btn-sm" onclick="switchAuthCard('otp')">OTP Login</button>
          </div>

          <div id="authSignInPane">
            <h3>Customer Sign In</h3>
            <p class="stat-label">Sign in with your Mobile Number or Email ID and Password.</p>
            <div class="form-group">
              <label>Mobile Number or Email ID</label>
              <input id="loginIdentifier" placeholder="9876543210 or name@domain.com" />
            </div>
            <div class="form-group">
              <label>Password</label>
              <input id="loginPassword" type="password" placeholder="Enter your password" />
            </div>
            <button class="btn btn-primary" style="width:100%" onclick="passwordLoginFlow()">Sign In</button>
          </div>

          <div id="authSignUpPane" class="hidden">
            <h3>Create ABSPAY Account</h3>
            <p class="stat-label">Sign up with Name, Mobile Number, Email ID, and Password.</p>
            <div class="form-group">
              <label>Full Name</label>
              <input id="signupName" placeholder="Enter your full name" />
            </div>
            <div class="form-group">
              <label>Mobile Number</label>
              <input id="signupMobile" placeholder="10-digit mobile number" />
            </div>
            <div class="form-group">
              <label>Email ID</label>
              <input id="signupEmail" type="email" placeholder="name@domain.com" />
            </div>
            <div class="form-group">
              <label>Password (min 8 chars)</label>
              <input id="signupPassword" type="password" placeholder="Create a strong password" />
            </div>
            <button class="btn btn-primary" style="width:100%" onclick="registerUserFlow()">Create Account</button>
          </div>

          <div id="authOtpPane" class="hidden">
            <h3>Quick Customer OTP Access</h3>
            <p class="stat-label">Centralized Hostinger VPS 6-digit OTP (Indian DLT SMS or Hostinger SMTP)</p>
            <div class="form-group">
              <label>Channel</label>
              <select id="homeOtpChannel">
                <option value="sms">Mobile SMS (DLT)</option>
                <option value="email">Email (Hostinger SMTP)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Mobile Number or Email</label>
              <input id="homeOtpRecipient" placeholder="9876543210 or name@domain.com" />
            </div>
            <button class="btn btn-primary" style="width:100%" onclick="sendOtpFlow('homeOtpChannel','homeOtpRecipient')">Send 6-Digit OTP</button>
            <div id="otpVerifyBox" class="hidden" style="margin-top:14px;">
              <div class="form-group">
                <label>Enter 6-Digit OTP</label>
                <input id="homeOtpCode" maxlength="6" placeholder="123456" />
              </div>
              <button class="btn btn-primary" style="width:100%" onclick="verifyOtpFlow('homeOtpChannel','homeOtpRecipient','homeOtpCode')">Verify & Sign In</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <h2>All Recharge & BBPS Utility Services</h2>
        <div class="grid-4" style="margin-top:16px;">
          ${servicesList.map((s) => `
            <button class="service-tile" onclick="navigate('services')">
              <div class="service-code">${s.code.toUpperCase()}</div>
              <h3 style="margin:6px 0 4px;">${s.name}</h3>
              <div class="stat-label">${s.subtitle}</div>
            </button>
          `).join('')}
        </div>
        <h2 style="margin-top:32px;">Offers & Cashback</h2>
        <div class="grid-3" style="margin-top:12px;">${offersHtml}</div>
      </div>
    </section>
  `;
}

function renderServices() {
  return `
    <section class="section">
      <div class="container">
        <h2>Recharge & BBPS Bill Payments</h2>
        <p class="stat-label">Every transaction enforces an Idempotency-Key and waits for real upstream confirmation before marking success.</p>
        <div class="grid-2" style="margin-top:20px;">
          <div class="card">
            <h3>Mobile & DTH Recharge</h3>
            <div class="form-group">
              <label>Service Type</label>
              <select id="rechServiceType">
                <option value="prepaid">Mobile Prepaid</option>
                <option value="postpaid">Mobile Postpaid</option>
                <option value="dth">DTH Recharge</option>
              </select>
            </div>
            <div class="form-group">
              <label>Operator</label>
              <select id="rechOperator">
                <option value="JIO">Reliance Jio</option>
                <option value="AIRTEL">Airtel</option>
                <option value="VI">Vodafone Idea (Vi)</option>
                <option value="BSNL">BSNL</option>
                <option value="TATASKY">Tata Play (DTH)</option>
                <option value="AIRTELDTH">Airtel Digital TV (DTH)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Mobile / DTH Subscriber ID</label>
              <input id="rechNumber" placeholder="Enter 10-digit mobile or DTH ID" />
            </div>
            <div class="form-group">
              <label>Amount (INR)</label>
              <input id="rechAmount" type="number" min="10" placeholder="299" />
            </div>
            <button class="btn btn-primary" onclick="submitRecharge()">Proceed to Recharge</button>
          </div>

          <div class="card">
            <h3>BBPS Utility Bill Payment</h3>
            <div class="form-group">
              <label>Category</label>
              <select id="billCategory">
                <option value="electricity">Electricity Bill</option>
                <option value="gas">Gas Bill</option>
                <option value="water">Water Bill</option>
                <option value="broadband">Broadband Bill</option>
                <option value="fastag">FASTag Recharge</option>
                <option value="insurance">Insurance Premium</option>
                <option value="loan">Loan EMI Payment</option>
              </select>
            </div>
            <div class="form-group">
              <label>Biller ID</label>
              <input id="billBillerId" placeholder="e.g. WBSEDCL001" />
            </div>
            <div class="form-group">
              <label>Consumer Number / Vehicle Reg</label>
              <input id="billConsumerNo" placeholder="Enter consumer ID" />
            </div>
            <div class="form-group">
              <label>Bill Amount (INR)</label>
              <input id="billAmount" type="number" min="10" placeholder="1250" />
            </div>
            <div style="display:flex;gap:10px;">
              <button class="btn btn-outline" onclick="fetchBill()">Fetch Bill</button>
              <button class="btn btn-primary" onclick="payBill()">Pay Bill</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function renderWallet() {
  if (!state.token) {
    return `<section class="section"><div class="container"><div class="card"><h3>Sign in Required</h3><p>Please sign in via Hostinger VPS OTP on the Home page to access your Wallet and Transaction History.</p></div></div></section>`;
  }
  const [wallet, txns, offers] = await Promise.all([
    api('/api/v1/wallet'),
    api('/api/v1/transactions'),
    api('/api/v1/offers')
  ]);

  return `
    <section class="section">
      <div class="container">
        <div class="grid-3">
          <div class="card">
            <div class="stat-label">ABSPAY Wallet Balance</div>
            <div class="stat-value">₹${(wallet.walletBalancePaise / 100).toFixed(2)}</div>
            <div style="display:flex;gap:8px;margin-top:14px;">
              <input id="topupAmount" type="number" min="10" placeholder="Amount ₹" style="padding:8px;border:1px solid var(--border);border-radius:8px;width:120px;" />
              <button class="btn btn-primary btn-sm" onclick="initiateTopup()">Add Money (UPI/PG)</button>
            </div>
          </div>
          <div class="card">
            <div class="stat-label">Active Offers & Cashback</div>
            <div>${offers.offers.length === 0 ? '<p class="stat-label">No active promo codes configured by Admin yet.</p>' : offers.offers.map(o => `<div><strong>${o.code}</strong>: ${o.title}</div>`).join('')}</div>
          </div>
          <div class="card">
            <div class="stat-label">Account Role & Language</div>
            <div class="stat-value" style="font-size:20px;">${state.user?.role?.toUpperCase() || 'CUSTOMER'}</div>
            <div class="stat-label">${state.user?.mobile || state.user?.email || ''}</div>
          </div>
        </div>

        <div class="card" style="margin-top:20px;">
          <h3>Transaction History</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Ref ID</th><th>Type</th><th>Amount</th><th>Status</th><th>Date</th><th>Receipt</th></tr></thead>
              <tbody>
                ${txns.transactions.length === 0 ? '<tr><td colspan="6">No transactions yet.</td></tr>' : txns.transactions.map(t => `
                  <tr>
                    <td class="mono">${t.reference_id}</td>
                    <td>${t.txn_type}</td>
                    <td>₹${(Number(t.amount_paise)/100).toFixed(2)}</td>
                    <td><span class="pill pill-${t.status === 'success' ? 'success' : t.status === 'failed' ? 'failed' : 'pending'}">${t.status}</span></td>
                    <td>${new Date(t.created_at).toLocaleString()}</td>
                    <td><button class="btn btn-outline btn-sm" onclick="downloadReceipt('${t.id}')">Receipt</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function renderB2B() {
  if (!state.token) {
    return `<section class="section"><div class="container"><div class="card"><h3>B2B / Distributor / Retailer Portal</h3><p>Sign in via OTP first to apply for Company API access, Distributor, or Retailer onboarding.</p></div></div></section>`;
  }

  let portalHtml = '';
  if (['company_admin', 'distributor', 'retailer', 'super_admin'].includes(state.user?.role)) {
    const data = await api('/api/v1/b2b/overview');
    portalHtml = `
      <div class="grid-3" style="margin-bottom:20px;">
        <div class="card"><div class="stat-label">Wallet Balance</div><div class="stat-value">₹${(data.walletBalancePaise/100).toFixed(2)}</div></div>
        <div class="card"><div class="stat-label">Total Volume</div><div class="stat-value">₹${(Number(data.stats.total_volume_paise)/100).toFixed(2)}</div></div>
        <div class="card"><div class="stat-label">Commission Earned</div><div class="stat-value">₹${(Number(data.stats.total_commission_paise)/100).toFixed(2)}</div></div>
      </div>
      <div class="grid-2">
        <div class="card">
          <h3>API Clients (${data.apiClients.length})</h3>
          ${data.companies.length > 0 ? `
            <div class="form-group"><label>New API Client Name</label><input id="newApiClientName" placeholder="e.g. Production Switch" /></div>
            <button class="btn btn-primary btn-sm" onclick="createApiClient('${data.companies[0].id}')">Generate Client ID & HMAC Secret</button>
          ` : '<p class="stat-label">Register a Company below to generate API credentials.</p>'}
          <ul style="margin-top:14px;">
            ${data.apiClients.map(c => `<li><strong>${c.client_name}</strong> (<code class="mono">${c.client_id}</code>) — ${c.status} | Live: ${c.live_enabled}</li>`).join('')}
          </ul>
        </div>
        <div class="card">
          <h3>Request Bank Settlement</h3>
          <div class="form-group"><label>Amount (INR, min ₹500)</label><input id="settleAmount" type="number" min="500" /></div>
          <div class="form-group"><label>Masked Account</label><input id="settleAcct" placeholder="XXXX1234" /></div>
          <div class="form-group"><label>IFSC Code</label><input id="settleIfsc" placeholder="HDFC0001234" /></div>
          <button class="btn btn-primary btn-sm" onclick="requestSettlement()">Submit Settlement Request</button>
        </div>
      </div>
    `;
  }

  return `
    <section class="section">
      <div class="container">
        <h2>B2B Company, Distributor & Retailer Portal</h2>
        ${portalHtml}
        <div class="card" style="margin-top:20px;">
          <h3>B2B / Partner Onboarding</h3>
          <div class="grid-3">
            <div class="form-group">
              <label>Partner Role</label>
              <select id="b2bRole">
                <option value="company_admin">API Partner Company</option>
                <option value="distributor">Distributor</option>
                <option value="retailer">Retailer</option>
              </select>
            </div>
            <div class="form-group"><label>Company / Shop Name</label><input id="b2bName" placeholder="Enter business name" /></div>
            <div class="form-group"><label>GSTIN / Territory</label><input id="b2bExtra" placeholder="GSTIN or Territory" /></div>
          </div>
          <button class="btn btn-primary" onclick="registerB2b()">Submit B2B Application</button>
        </div>
      </div>
    </section>
  `;
}

function renderApiDocs() {
  return `
    <section class="section">
      <div class="container">
        <h2>ABSPAY Master Recharge API — Developer Portal</h2>
        <p class="stat-label">Enterprise REST APIs protected by HMAC-SHA256 signatures, IP whitelisting, per-client rate limiting, and Idempotency-Key enforcement.</p>
        <div class="card" style="margin-top:16px;">
          <h3>Authentication Headers</h3>
          <pre>X-Client-Id: abs_live_xxxxxxxxxxxx
X-Timestamp: 1765780000000
X-Signature: hex(HMAC_SHA256(hmac_secret, timestamp + ":" + method + ":" + path + ":" + rawBody))
Idempotency-Key: unique-uuid-per-transaction</pre>
          <h3 style="margin-top:18px;">Endpoints</h3>
          <ul>
            <li><code class="mono">GET /api/master/v1/status</code> — Check client permissions, sandbox/live status</li>
            <li><code class="mono">GET /api/master/v1/wallet/balance</code> — Query partner wallet float</li>
            <li><code class="mono">POST /api/master/v1/recharge</code> — Mobile Prepaid/Postpaid & DTH Recharge (supports <code class="mono">"sandbox": true</code>)</li>
            <li><code class="mono">POST /api/master/v1/bills/pay</code> — Authorized BBPS Bill Payments</li>
            <li><code class="mono">GET /api/master/v1/transactions/:referenceId</code> — Transaction status & operator ref reconciliation</li>
          </ul>
        </div>
      </div>
    </section>
  `;
}

async function renderAdmin() {
  if (!state.token || !['super_admin', 'company_admin'].includes(state.user?.role)) {
    return `
      <section class="section">
        <div class="container">
          <div class="card admin-login-card">
            <span class="badge" style="background:#e8f0ff;color:var(--royal);border-color:#bfdbfe;">ABSPAY Master Control • www.abspay.tech/admin</span>
            <h2>Master Admin Sign In</h2>
            <p class="stat-label">Authenticate using your Hostinger VPS Super Admin email & Argon2id password${state.adminRequires2fa ? ' + 6-digit Authenticator TOTP code' : ''}.</p>
            <div class="form-group">
              <label>Admin Login ID (Email)</label>
              <input id="admEmail" type="email" autocomplete="username" placeholder="admin@abspay.tech" />
            </div>
            <div class="form-group">
              <label>Password</label>
              <input id="admPass" type="password" autocomplete="current-password" placeholder="Enter admin password" />
            </div>
            <div id="admTotpGroup" class="form-group ${state.adminRequires2fa ? '' : 'hidden'}">
              <label>2FA Authenticator Code (6 digits)</label>
              <input id="admTotp" maxlength="6" inputmode="numeric" placeholder="123456" />
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
              <button type="button" class="btn btn-outline btn-sm" onclick="toggleAdminTotpField()">
                ${state.adminRequires2fa ? 'Hide 2FA Code' : 'Have 2FA TOTP Code?'}
              </button>
              <button type="button" class="btn btn-outline btn-sm" onclick="navigate('home')">Back to Website</button>
            </div>
            <button class="btn btn-primary" style="width:100%" onclick="adminLogin()">Sign In to Master Admin Panel</button>
          </div>
        </div>
      </section>
    `;
  }

  const [
    ov, customersRes, companiesRes, distRes, retRes,
    clientsRes, providersRes, txnsRes, settlementsRes,
    refundsRes, commissionsRes, offersRes, ticketsRes,
    settingsRes, auditRes, apiLogsRes
  ] = await Promise.all([
    api('/api/v1/admin/overview'),
    api('/api/v1/admin/customers'),
    api('/api/v1/admin/companies'),
    api('/api/v1/admin/distributors'),
    api('/api/v1/admin/retailers'),
    api('/api/v1/admin/api-clients'),
    api('/api/v1/admin/providers'),
    api('/api/v1/admin/transactions'),
    api('/api/v1/admin/settlements'),
    api('/api/v1/admin/refunds'),
    api('/api/v1/admin/commissions'),
    api('/api/v1/admin/offers'),
    api('/api/v1/admin/tickets'),
    api('/api/v1/admin/settings'),
    api('/api/v1/admin/audit-logs'),
    api('/api/v1/admin/api-logs')
  ]);

  const m = ov.metrics;
  const tab = state.adminTab || 'overview';
  const tabs = [
    ['overview', 'Overview'],
    ['users', `Users & B2B (${customersRes.customers.length})`],
    ['api', `Master API & Gateways (${clientsRes.apiClients.length})`],
    ['finance', `Txns, Settlements & Rules (${txnsRes.transactions.length})`],
    ['growth', `Offers, Tickets & FCM (${ticketsRes.tickets.length})`],
    ['settings', 'Settings, 2FA & Logs']
  ];

  let tabBody = '';

  if (tab === 'overview') {
    tabBody = `
      ${!state.user?.totpEnabled ? `
        <div class="alert-banner">
          <strong>Security Recommendation:</strong> Two-Factor Authentication (TOTP) is currently off for this admin account.
          <button class="btn btn-outline btn-sm" style="margin-left:8px;" onclick="setAdminTab('settings')">Enable 2FA Now</button>
        </div>
      ` : ''}
      <div class="grid-4" style="margin-bottom:20px;">
        <div class="card"><div class="stat-label">Total Accounts</div><div class="stat-value">${m.totalCustomers}</div></div>
        <div class="card"><div class="stat-label">Total Wallet Float</div><div class="stat-value">₹${(m.totalWalletFloatPaise / 100).toFixed(2)}</div></div>
        <div class="card"><div class="stat-label">Total Transactions</div><div class="stat-value">${m.totalTransactions}</div><div class="stat-label">Success Vol: ₹${(m.successfulVolumePaise / 100).toFixed(2)}</div></div>
        <div class="card"><div class="stat-label">24h Master API Calls</div><div class="stat-value">${m.apiCalls24h}</div></div>
        <div class="card"><div class="stat-label">B2B Companies</div><div class="stat-value">${m.totalCompanies}</div><div class="stat-label">Pending Approval: ${m.pendingCompanies}</div></div>
        <div class="card"><div class="stat-label">Distributors</div><div class="stat-value">${m.totalDistributors}</div></div>
        <div class="card"><div class="stat-label">Retailers</div><div class="stat-value">${m.totalRetailers}</div></div>
        <div class="card"><div class="stat-label">Pending Settlements / Refunds</div><div class="stat-value">${m.pendingSettlements} / ${m.pendingRefunds}</div></div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3>Pending B2B Company Approvals</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Company</th><th>Owner</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                ${companiesRes.companies.slice(0, 8).map((c) => `
                  <tr>
                    <td><strong>${esc(c.company_name)}</strong><div class="stat-label">${esc(c.gstin || 'No GSTIN')}</div></td>
                    <td>${esc(c.owner_name)}<div class="stat-label">${esc(c.owner_email || c.owner_mobile || '')}</div></td>
                    <td><span class="pill pill-${c.approval_status === 'approved' ? 'success' : c.approval_status === 'suspended' ? 'failed' : 'pending'}">${esc(c.approval_status)}</span></td>
                    <td>
                      ${c.approval_status !== 'approved' ? `<button class="btn btn-primary btn-sm" onclick="updateCompanyStatus('${esc(c.id)}','approved')">Approve</button>` : `<button class="btn btn-outline btn-sm" onclick="updateCompanyStatus('${esc(c.id)}','suspended')">Suspend</button>`}
                    </td>
                  </tr>
                `).join('') || '<tr><td colspan="4">No companies registered yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3>Recent Platform Transactions</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Ref ID</th><th>User</th><th>Type</th><th>Amount</th><th>Status</th></tr></thead>
              <tbody>
                ${txnsRes.transactions.slice(0, 8).map((t) => `
                  <tr>
                    <td class="mono">${esc(t.reference_id)}</td>
                    <td>${esc(t.full_name)}</td>
                    <td>${esc(t.txn_type)}</td>
                    <td>₹${(Number(t.amount_paise) / 100).toFixed(2)}</td>
                    <td><span class="pill pill-${t.status === 'success' ? 'success' : t.status === 'failed' || t.status === 'refunded' ? 'failed' : 'pending'}">${esc(t.status)}</span></td>
                  </tr>
                `).join('') || '<tr><td colspan="5">No transactions recorded yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  } else if (tab === 'users') {
    tabBody = `
      <div class="card" style="margin-bottom:20px;">
        <h3>Customers & Role Management</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Mobile / Email</th><th>Wallet</th><th>Role</th><th>KYC</th><th>Status</th><th>Save</th></tr></thead>
            <tbody>
              ${customersRes.customers.map((u) => `
                <tr>
                  <td><strong>${esc(u.full_name || 'User')}</strong></td>
                  <td>${esc(u.mobile || '-')}<div class="stat-label">${esc(u.email || '-')}</div></td>
                  <td>₹${(Number(u.wallet_balance_paise) / 100).toFixed(2)}</td>
                  <td>
                    <select id="custRole_${esc(u.id)}" class="inline-input">
                      ${['customer', 'retailer', 'distributor', 'company_admin', 'super_admin'].map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}
                    </select>
                  </td>
                  <td>
                    <select id="custKyc_${esc(u.id)}" class="inline-input">
                      ${['pending', 'submitted', 'verified', 'rejected'].map((k) => `<option value="${k}" ${u.kyc_status === k ? 'selected' : ''}>${k}</option>`).join('')}
                    </select>
                  </td>
                  <td>
                    <select id="custActive_${esc(u.id)}" class="inline-input">
                      <option value="true" ${u.is_active ? 'selected' : ''}>Active</option>
                      <option value="false" ${!u.is_active ? 'selected' : ''}>Suspended</option>
                    </select>
                  </td>
                  <td><button class="btn btn-primary btn-sm" onclick="saveCustomerAdmin('${esc(u.id)}')">Save</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3>Distributors (${distRes.distributors.length})</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Territory</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                ${distRes.distributors.map((d) => `
                  <tr>
                    <td>${esc(d.full_name)}<div class="stat-label">${esc(d.mobile || d.email || '')}</div></td>
                    <td>${esc(d.territory)}</td>
                    <td><span class="pill pill-${d.status === 'active' ? 'success' : 'pending'}">${esc(d.status)}</span></td>
                    <td>
                      <button class="btn btn-outline btn-sm" onclick="updatePartnerStatus('distributors','${esc(d.id)}','${d.status === 'active' ? 'suspended' : 'active'}')">
                        ${d.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                `).join('') || '<tr><td colspan="4">No distributors yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3>Retailers (${retRes.retailers.length})</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Shop & Owner</th><th>Location</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                ${retRes.retailers.map((r) => `
                  <tr>
                    <td><strong>${esc(r.shop_name)}</strong><div class="stat-label">${esc(r.full_name)}</div></td>
                    <td>${esc(r.city || '-')} ${esc(r.state || '')}</td>
                    <td><span class="pill pill-${r.status === 'active' ? 'success' : 'pending'}">${esc(r.status)}</span></td>
                    <td>
                      <button class="btn btn-outline btn-sm" onclick="updatePartnerStatus('retailers','${esc(r.id)}','${r.status === 'active' ? 'suspended' : 'active'}')">
                        ${r.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                `).join('') || '<tr><td colspan="4">No retailers yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  } else if (tab === 'api') {
    tabBody = `
      <div class="card" style="margin-bottom:20px;">
        <h3>Master Recharge API Clients (${clientsRes.apiClients.length})</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Company / Client</th><th>Client ID</th><th>Rate/min</th><th>Status</th><th>Live</th><th>Save</th></tr></thead>
            <tbody>
              ${clientsRes.apiClients.map((c) => `
                <tr>
                  <td><strong>${esc(c.client_name)}</strong><div class="stat-label">${esc(c.company_name)}</div></td>
                  <td class="mono">${esc(c.client_id)}</td>
                  <td><input id="apiRate_${esc(c.id)}" class="inline-input" type="number" style="width:78px" value="${Number(c.rate_limit_per_min)}" /></td>
                  <td>
                    <select id="apiStatus_${esc(c.id)}" class="inline-input">
                      ${['pending', 'active', 'suspended', 'revoked'].map((s) => `<option value="${s}" ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                    </select>
                  </td>
                  <td>
                    <select id="apiLive_${esc(c.id)}" class="inline-input">
                      <option value="false" ${!c.live_enabled ? 'selected' : ''}>Sandbox Only</option>
                      <option value="true" ${c.live_enabled ? 'selected' : ''}>Live Enabled</option>
                    </select>
                  </td>
                  <td><button class="btn btn-primary btn-sm" onclick="saveApiClient('${esc(c.id)}')">Save</button></td>
                </tr>
              `).join('') || '<tr><td colspan="6">No API clients generated yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3>Upstream Providers, Payment Gateways, DLT SMS & SMTP (${providersRes.providers.length})</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Provider</th><th>Category</th><th>Base URL</th><th>Mode</th><th>State</th><th>Save</th></tr></thead>
            <tbody>
              ${providersRes.providers.map((p) => `
                <tr>
                  <td><strong>${esc(p.provider_name)}</strong><div class="mono stat-label">${esc(p.provider_code)}</div></td>
                  <td>${esc(p.category)}</td>
                  <td><input id="provUrl_${esc(p.provider_code)}" class="inline-input" style="min-width:220px;width:100%;" value="${esc(p.base_url)}" /></td>
                  <td>
                    <select id="provSandbox_${esc(p.provider_code)}" class="inline-input">
                      <option value="true" ${p.is_sandbox ? 'selected' : ''}>Sandbox</option>
                      <option value="false" ${!p.is_sandbox ? 'selected' : ''}>Production</option>
                    </select>
                  </td>
                  <td>
                    <select id="provActive_${esc(p.provider_code)}" class="inline-input">
                      <option value="true" ${p.is_active ? 'selected' : ''}>Active</option>
                      <option value="false" ${!p.is_active ? 'selected' : ''}>Disabled</option>
                    </select>
                  </td>
                  <td><button class="btn btn-primary btn-sm" onclick="saveProvider('${esc(p.provider_code)}')">Save</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (tab === 'finance') {
    tabBody = `
      <div class="card" style="margin-bottom:20px;">
        <h3>All Transactions & Refund Controls</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Ref ID</th><th>Customer</th><th>Type</th><th>Amount</th><th>Status</th><th>Date</th><th>Action</th></tr></thead>
            <tbody>
              ${txnsRes.transactions.map((t) => `
                <tr>
                  <td class="mono">${esc(t.reference_id)}</td>
                  <td>${esc(t.full_name)}<div class="stat-label">${esc(t.mobile || '')}</div></td>
                  <td>${esc(t.txn_type)}</td>
                  <td>₹${(Number(t.amount_paise) / 100).toFixed(2)}</td>
                  <td><span class="pill pill-${t.status === 'success' ? 'success' : t.status === 'failed' || t.status === 'refunded' ? 'failed' : 'pending'}">${esc(t.status)}</span></td>
                  <td>${new Date(t.created_at).toLocaleString()}</td>
                  <td>
                    ${t.status !== 'refunded' && t.txn_type !== 'wallet_topup' ? `<button class="btn btn-danger btn-sm" onclick="processRefund('${esc(t.id)}')">Refund</button>` : '<span class="stat-label">-</span>'}
                  </td>
                </tr>
              `).join('') || '<tr><td colspan="7">No transactions found.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:20px;">
        <div class="card">
          <h3>B2B Bank Settlements (${settlementsRes.settlements.length})</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Partner</th><th>Bank / IFSC</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                ${settlementsRes.settlements.map((s) => `
                  <tr>
                    <td>${esc(s.full_name)}<div class="stat-label">${esc(s.company_name || '')}</div></td>
                    <td class="mono">${esc(s.bank_account_masked)} / ${esc(s.ifsc_code)}</td>
                    <td>₹${(Number(s.amount_paise) / 100).toFixed(2)}</td>
                    <td><span class="pill pill-${s.status === 'settled' ? 'success' : s.status === 'rejected' || s.status === 'failed' ? 'failed' : 'pending'}">${esc(s.status)}</span></td>
                    <td>
                      ${s.status === 'requested' ? `
                        <input id="utr_${esc(s.id)}" class="inline-input" placeholder="UTR Ref" style="width:100px;margin-bottom:4px;" />
                        <button class="btn btn-success btn-sm" onclick="processSettlement('${esc(s.id)}','settled')">Settle</button>
                        <button class="btn btn-danger btn-sm" onclick="processSettlement('${esc(s.id)}','rejected')">Reject</button>
                      ` : `<span class="mono stat-label">${esc(s.utr_number || '-')}</span>`}
                    </td>
                  </tr>
                `).join('') || '<tr><td colspan="5">No settlement requests.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3>Create Commission / Surcharge Rule</h3>
          <div class="form-group"><label>Rule Name</label><input id="commRuleName" placeholder="Retailer Jio Prepaid 2.5%" /></div>
          <div class="grid-2">
            <div class="form-group">
              <label>Target Role</label>
              <select id="commTargetRole">
                <option value="retailer">Retailer</option>
                <option value="distributor">Distributor</option>
                <option value="api_client">Master API Client</option>
                <option value="customer">Customer Cashback</option>
              </select>
            </div>
            <div class="form-group">
              <label>Service Type</label>
              <select id="commServiceType">
                <option value="mobile_recharge">Mobile Recharge</option>
                <option value="dth_recharge">DTH Recharge</option>
                <option value="bill_payment">BBPS Bill Payment</option>
              </select>
            </div>
          </div>
          <div class="grid-3">
            <div class="form-group"><label>Operator Code</label><input id="commOperator" value="ALL" /></div>
            <div class="form-group">
              <label>Mode</label>
              <select id="commMode">
                <option value="percent">Percent (%)</option>
                <option value="flat">Flat (₹)</option>
              </select>
            </div>
            <div class="form-group"><label>Rate Value</label><input id="commRate" type="number" step="0.01" placeholder="2.50" /></div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="createCommissionRule()">Add Commission Rule</button>
          <div class="table-wrap" style="margin-top:14px;">
            <table>
              <thead><tr><th>Rule</th><th>Role</th><th>Service</th><th>Rate</th></tr></thead>
              <tbody>
                ${commissionsRes.commissions.map((c) => `
                  <tr><td>${esc(c.rule_name)}</td><td>${esc(c.target_role)}</td><td>${esc(c.service_type)} (${esc(c.operator_code)})</td><td>${esc(c.rate_value)} (${esc(c.commission_mode)})</td></tr>
                `).join('') || '<tr><td colspan="4">No commission rules configured yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card">
        <h3>Processed Refunds (${refundsRes.refunds.length})</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Txn Ref</th><th>User</th><th>Amount</th><th>Reason</th><th>Status</th><th>Processed At</th></tr></thead>
            <tbody>
              ${refundsRes.refunds.map((r) => `
                <tr>
                  <td class="mono">${esc(r.reference_id)}</td>
                  <td>${esc(r.full_name)}</td>
                  <td>₹${(Number(r.amount_paise) / 100).toFixed(2)}</td>
                  <td>${esc(r.reason)}</td>
                  <td>${esc(r.status)}</td>
                  <td>${r.processed_at ? new Date(r.processed_at).toLocaleString() : '-'}</td>
                </tr>
              `).join('') || '<tr><td colspan="6">No refunds issued.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (tab === 'growth') {
    tabBody = `
      <div class="grid-2" style="margin-bottom:20px;">
        <div class="card">
          <h3>Firebase FCM Push Broadcast</h3>
          <p class="stat-label">Dispatches push notifications via Hostinger VPS Firebase Admin SDK (FCM only).</p>
          <div class="form-group"><label>Announcement Title</label><input id="fcmTitle" placeholder="System Notice" /></div>
          <div class="form-group"><label>Message</label><textarea id="fcmBody" rows="3" placeholder="Enter push message for ABSPAY users"></textarea></div>
          <button class="btn btn-primary btn-sm" onclick="broadcastFcm()">Send via Firebase FCM</button>
        </div>

        <div class="card">
          <h3>Create Cashback / Promo Offer</h3>
          <div class="grid-2">
            <div class="form-group"><label>Promo Code</label><input id="offerCode" placeholder="ABSFIRST" /></div>
            <div class="form-group"><label>Cashback %</label><input id="offerPct" type="number" step="0.5" value="2.0" /></div>
          </div>
          <div class="form-group"><label>Offer Title</label><input id="offerTitle" placeholder="Flat 2% Cashback on Prepaid Recharge" /></div>
          <div class="form-group"><label>Description</label><input id="offerDesc" placeholder="Valid on minimum ₹199 recharge" /></div>
          <button class="btn btn-primary btn-sm" onclick="createOfferAdmin()">Publish Offer</button>
          <ul style="margin-top:12px;">
            ${offersRes.offers.map((o) => `
              <li><strong>${esc(o.code)}</strong> — ${esc(o.title)} (${o.is_active ? 'Active' : 'Disabled'})
                <button class="btn btn-outline btn-sm" onclick="toggleOfferAdmin('${esc(o.id)}', ${!o.is_active})">${o.is_active ? 'Disable' : 'Enable'}</button>
              </li>
            `).join('') || '<li class="stat-label">No offers created yet.</li>'}
          </ul>
        </div>
      </div>

      <div class="card">
        <h3>Customer Support Tickets (${ticketsRes.tickets.length})</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Ticket #</th><th>User</th><th>Subject & Message</th><th>Status</th><th>Admin Reply</th><th>Save</th></tr></thead>
            <tbody>
              ${ticketsRes.tickets.map((t) => `
                <tr>
                  <td class="mono">${esc(t.ticket_number)}</td>
                  <td>${esc(t.full_name)}<div class="stat-label">${esc(t.mobile || t.email || '')}</div></td>
                  <td><strong>${esc(t.subject)}</strong><div class="stat-label">${esc(t.message)}</div></td>
                  <td>
                    <select id="tktStatus_${esc(t.id)}" class="inline-input">
                      ${['open', 'in_progress', 'resolved', 'closed'].map((s) => `<option value="${s}" ${t.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                    </select>
                  </td>
                  <td><input id="tktReply_${esc(t.id)}" class="inline-input" style="min-width:180px" value="${esc(t.admin_reply || '')}" placeholder="Reply to customer" /></td>
                  <td><button class="btn btn-primary btn-sm" onclick="updateTicketAdmin('${esc(t.id)}')">Update</button></td>
                </tr>
              `).join('') || '<tr><td colspan="6">No support tickets.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (tab === 'settings') {
    tabBody = `
      <div class="grid-2" style="margin-bottom:20px;">
        <div class="card">
          <h3>Two-Factor Authentication (TOTP)</h3>
          <p class="stat-label">Status: <strong>${state.user?.totpEnabled ? '2FA Enabled' : 'Not Enrolled'}</strong></p>
          ${!state.user?.totpEnabled ? `
            <button class="btn btn-primary btn-sm" onclick="setupAdmin2fa()">Generate Authenticator Secret</button>
            ${state.pending2faSetup ? `
              <div style="margin-top:12px;">
                <div class="stat-label">Add this Base32 Secret to Google Authenticator / Authy:</div>
                <pre>${esc(state.pending2faSetup.secret)}\n\n${esc(state.pending2faSetup.otpauthUrl)}</pre>
                <div class="form-group"><label>Verify 6-digit Code</label><input id="enable2faCode" maxlength="6" placeholder="123456" /></div>
                <button class="btn btn-success btn-sm" onclick="enableAdmin2fa()">Verify & Enable 2FA</button>
              </div>
            ` : ''}
          ` : `
            <div class="form-group"><label>Current Password (to disable 2FA)</label><input id="disable2faPass" type="password" /></div>
            <button class="btn btn-danger btn-sm" onclick="disableAdmin2fa()">Disable 2FA</button>
          `}
        </div>

        <div class="card">
          <h3>Change Master Admin Password</h3>
          <div class="form-group"><label>Current Password</label><input id="admCurrPass" type="password" /></div>
          <div class="form-group"><label>New Password (min 8 chars)</label><input id="admNewPass" type="password" /></div>
          <button class="btn btn-primary btn-sm" onclick="changeAdminPassword()">Update Admin Password</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:20px;">
        <h3>Centralized System Settings (PostgreSQL)</h3>
        <div class="grid-2">
          ${settingsRes.settings.map((s) => `
            <div class="card" style="box-shadow:none;">
              <h4>${esc(s.setting_key)} <span class="stat-label">(${esc(s.category)})</span></h4>
              <textarea id="settingJson_${esc(s.setting_key)}" class="mono" rows="5" style="width:100%;padding:10px;border-radius:10px;border:1px solid var(--border);font-size:12px;">${esc(JSON.stringify(s.setting_value, null, 2))}</textarea>
              <button class="btn btn-primary btn-sm" style="margin-top:8px;" onclick="saveSystemSetting('${esc(s.setting_key)}','${esc(s.category)}')">Save ${esc(s.setting_key)}</button>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3>Security Audit Logs (Latest 25)</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Action</th><th>Resource</th><th>IP</th><th>Time</th></tr></thead>
              <tbody>
                ${auditRes.auditLogs.slice(0, 25).map((a) => `
                  <tr>
                    <td><strong>${esc(a.action)}</strong><div class="stat-label">${esc(a.actor_role || '')}</div></td>
                    <td class="mono">${esc(a.resource_type)}</td>
                    <td class="mono">${esc(a.ip_address || '-')}</td>
                    <td>${new Date(a.created_at).toLocaleString()}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3>Master API Request Logs (Latest 25)</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Endpoint</th><th>Client</th><th>Status</th><th>Latency</th></tr></thead>
              <tbody>
                ${apiLogsRes.apiLogs.slice(0, 25).map((l) => `
                  <tr>
                    <td class="mono">${esc(l.http_method)} ${esc(l.endpoint)}</td>
                    <td>${esc(l.client_name || l.client_id || '-')}</td>
                    <td>${l.status_code}</td>
                    <td>${l.latency_ms}ms</td>
                  </tr>
                `).join('') || '<tr><td colspan="4">No Master API requests yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  return `
    <section class="section">
      <div class="container">
        <div class="admin-header">
          <div>
            <span class="badge" style="background:#e8f0ff;color:var(--royal);border-color:#bfdbfe;margin-bottom:6px;">
              https://www.abspay.tech/admin • ${esc(state.user?.email || '')} (${esc(state.user?.role)})
            </span>
            <h2>ABSPAY Master Admin Control Center</h2>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" onclick="render()">Refresh Data</button>
            <button class="btn btn-danger btn-sm" onclick="adminLogout()">Sign Out</button>
          </div>
        </div>

        <div class="admin-tabs">
          ${tabs.map(([id, label]) => `
            <button class="admin-tab ${tab === id ? 'active' : ''}" onclick="setAdminTab('${id}')">${label}</button>
          `).join('')}
        </div>

        ${tabBody}
      </div>
    </section>
  `;
}

function renderAbout() {
  return `
    <section class="section">
      <div class="container grid-2">
        <div class="card">
          <h2>About ABSPAY</h2>
          <p>ABSPAY is an Indian fintech platform engineered on a single Hostinger VPS PostgreSQL core for consumer recharges, BBPS utility bills, B2B distributor/retailer networks, and enterprise Master Recharge APIs.</p>
          <ul>
            <li>Centralized Hostinger VPS OTP (Indian DLT SMS + Hostinger SMTP)</li>
            <li>Firebase Cloud Messaging (FCM) exclusively for real-time push alerts</li>
            <li>ACID wallet ledger with automated reversal protection</li>
          </ul>
        </div>
        <div class="card">
          <h2>Contact & Support Ticket</h2>
          <div class="form-group"><label>Subject</label><input id="supSubject" placeholder="Transaction / API Support" /></div>
          <div class="form-group"><label>Message</label><textarea id="supMsg" rows="4" placeholder="Describe your query"></textarea></div>
          <button class="btn btn-primary" onclick="submitTicket()">Create Support Ticket</button>
        </div>
      </div>
    </section>
  `;
}

async function render() {
  document.querySelectorAll('#mainNav a').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('data-nav') === state.route);
  });
  try {
    if (state.route === 'home') root.innerHTML = await renderHome();
    else if (state.route === 'services') root.innerHTML = renderServices();
    else if (state.route === 'wallet') root.innerHTML = await renderWallet();
    else if (state.route === 'b2b') root.innerHTML = await renderB2B();
    else if (state.route === 'api-docs') root.innerHTML = renderApiDocs();
    else if (state.route === 'admin') root.innerHTML = await renderAdmin();
    else if (state.route === 'about') root.innerHTML = renderAbout();
    else root.innerHTML = await renderHome();
  } catch (err) {
    root.innerHTML = `<section class="section"><div class="container"><div class="card"><h3>Error</h3><p>${err.message}</p></div></div></section>`;
  }
  applyTranslations();
}

window.navigate = (route) => {
  state.route = route;
  const targetPath = ROUTE_PATHS[route] || '/';
  if (location.pathname !== targetPath) {
    history.pushState({ route }, '', targetPath);
  }
  render();
};

window.switchAuthCard = (tab) => {
  ['signin', 'signup', 'otp'].forEach((t) => {
    const pane = document.getElementById(t === 'signin' ? 'authSignInPane' : t === 'signup' ? 'authSignUpPane' : 'authOtpPane');
    const btn = document.getElementById(t === 'signin' ? 'tabSignInBtn' : t === 'signup' ? 'tabSignUpBtn' : 'tabOtpBtn');
    if (pane) pane.classList.toggle('hidden', t !== tab);
    if (btn) btn.className = t === tab ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
  });
};

window.registerUserFlow = async () => {
  try {
    const fullName = document.getElementById('signupName').value;
    const mobile = document.getElementById('signupMobile').value;
    const email = document.getElementById('signupEmail').value;
    const password = document.getElementById('signupPassword').value;
    const data = await api('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName, mobile, email, password,
        preferredLanguage: state.lang,
        platform: 'web',
        deviceId: 'web-browser',
        deviceName: navigator.userAgent.slice(0, 60)
      })
    });
    state.token = data.token;
    state.user = data.user;
    sessionStorage.setItem('abspay_jwt', data.token);
    connectWebSocket();
    showToast('Account created successfully');
    navigate('wallet');
  } catch (e) { showToast(e.message, true); }
};

window.passwordLoginFlow = async () => {
  try {
    const identifier = document.getElementById('loginIdentifier').value;
    const password = document.getElementById('loginPassword').value;
    const data = await api('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier, password,
        platform: 'web',
        deviceId: 'web-browser',
        deviceName: navigator.userAgent.slice(0, 60)
      })
    });
    state.token = data.token;
    state.user = data.user;
    sessionStorage.setItem('abspay_jwt', data.token);
    connectWebSocket();
    showToast('Signed in successfully');
    navigate('wallet');
  } catch (e) { showToast(e.message, true); }
};

window.sendOtpFlow = async (chId, recId) => {
  try {
    const channel = document.getElementById(chId).value;
    const recipient = document.getElementById(recId).value;
    await api('/api/v1/auth/otp/send', { method: 'POST', body: JSON.stringify({ channel, recipient, purpose: 'login' }) });
    document.getElementById('otpVerifyBox').classList.remove('hidden');
    showToast('6-digit OTP dispatched by Hostinger VPS');
  } catch (e) { showToast(e.message, true); }
};

window.verifyOtpFlow = async (chId, recId, codeId) => {
  try {
    const channel = document.getElementById(chId).value;
    const recipient = document.getElementById(recId).value;
    const otp = document.getElementById(codeId).value;
    const data = await api('/api/v1/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ channel, recipient, otp, platform: 'web', deviceId: 'web-browser', deviceName: navigator.userAgent.slice(0, 60) })
    });
    state.token = data.token;
    state.user = data.user;
    sessionStorage.setItem('abspay_jwt', data.token);
    connectWebSocket();
    showToast('Signed in successfully');
    navigate('wallet');
  } catch (e) { showToast(e.message, true); }
};

window.submitRecharge = async () => {
  try {
    const serviceType = document.getElementById('rechServiceType').value;
    const operatorCode = document.getElementById('rechOperator').value;
    const subscriberNumber = document.getElementById('rechNumber').value;
    const amountRupees = document.getElementById('rechAmount').value;
    const endpoint = serviceType === 'dth' ? '/api/v1/recharge/dth' : '/api/v1/recharge/mobile';
    const body = serviceType === 'dth'
      ? { subscriberId: subscriberNumber, operatorCode, amountRupees }
      : { subscriberNumber, operatorCode, amountRupees, serviceType };
    const data = await api(endpoint, {
      method: 'POST',
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify(body)
    });
    showToast(`Recharge status: ${data.transaction.status.toUpperCase()} (${data.transaction.reference_id})`);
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
    const res = await api('/api/v1/bills/pay', {
      method: 'POST',
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ category, billerId, consumerNumber, amountRupees })
    });
    showToast(`Bill status: ${res.transaction.status}`);
  } catch (e) { showToast(e.message, true); }
};

window.initiateTopup = async () => {
  try {
    const amountRupees = document.getElementById('topupAmount').value;
    const res = await api('/api/v1/payments/initiate', {
      method: 'POST',
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ amountRupees })
    });
    showToast(`Gateway order created: ${res.order.gatewayOrderId}`);
  } catch (e) { showToast(e.message, true); }
};

window.downloadReceipt = async (id) => {
  try {
    const res = await api(`/api/v1/transactions/${id}/receipt`);
    const blob = new Blob([JSON.stringify(res.receipt, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ABSPAY_Receipt_${res.receipt.referenceId}.json`;
    a.click();
  } catch (e) { showToast(e.message, true); }
};

window.registerB2b = async () => {
  try {
    const accountType = document.getElementById('b2bRole').value;
    const name = document.getElementById('b2bName').value;
    const extra = document.getElementById('b2bExtra').value;
    await api('/api/v1/auth/b2b/register', {
      method: 'POST',
      body: JSON.stringify({ accountType, companyName: name, shopName: name, gstin: extra, territory: extra })
    });
    showToast('B2B application submitted to Master Admin');
    await loadSession();
    render();
  } catch (e) { showToast(e.message, true); }
};

window.createApiClient = async (companyId) => {
  try {
    const clientName = document.getElementById('newApiClientName').value;
    const res = await api('/api/v1/b2b/api-clients', { method: 'POST', body: JSON.stringify({ companyId, clientName }) });
    alert(`Save credentials securely (shown once):\nClient ID: ${res.credentials.clientId}\nAPI Secret: ${res.credentials.apiSecret}\nHMAC Secret: ${res.credentials.hmacSigningSecret}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.requestSettlement = async () => {
  try {
    const amountRupees = document.getElementById('settleAmount').value;
    const bankAccountMasked = document.getElementById('settleAcct').value;
    const ifscCode = document.getElementById('settleIfsc').value;
    await api('/api/v1/b2b/settlements', { method: 'POST', body: JSON.stringify({ amountRupees, bankAccountMasked, ifscCode }) });
    showToast('Settlement requested');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.toggleAdminTotpField = () => {
  state.adminRequires2fa = !state.adminRequires2fa;
  const grp = document.getElementById('admTotpGroup');
  if (grp) grp.classList.toggle('hidden', !state.adminRequires2fa);
  render();
};

window.setAdminTab = (tab) => {
  state.adminTab = tab;
  render();
};

window.adminLogin = async () => {
  try {
    const email = document.getElementById('admEmail').value.trim();
    const password = document.getElementById('admPass').value;
    const totpEl = document.getElementById('admTotp');
    const totpCode = totpEl ? totpEl.value.trim() : '';
    const res = await api('/api/v1/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, totpCode: totpCode || undefined })
    });
    state.token = res.token;
    state.user = res.user;
    state.adminRequires2fa = false;
    sessionStorage.setItem('abspay_jwt', res.token);
    connectWebSocket();
    showToast('Authenticated to ABSPAY Master Admin');
    render();
  } catch (e) {
    if (e.data?.requires2fa) {
      state.adminRequires2fa = true;
      const grp = document.getElementById('admTotpGroup');
      if (grp) grp.classList.remove('hidden');
    }
    showToast(e.message, true);
  }
};

window.adminLogout = async () => {
  await api('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
  state.token = '';
  state.user = null;
  state.pending2faSetup = null;
  sessionStorage.removeItem('abspay_jwt');
  if (state.ws) state.ws.close();
  render();
};

window.updateCompanyStatus = async (id, approvalStatus) => {
  try {
    await api(`/api/v1/admin/companies/${id}`, { method: 'PATCH', body: JSON.stringify({ approvalStatus }) });
    showToast(`Company marked ${approvalStatus}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.approveCompany = (id) => window.updateCompanyStatus(id, 'approved');

window.saveCustomerAdmin = async (id) => {
  try {
    const role = document.getElementById(`custRole_${id}`).value;
    const kycStatus = document.getElementById(`custKyc_${id}`).value;
    const isActive = document.getElementById(`custActive_${id}`).value === 'true';
    await api(`/api/v1/admin/customers/${id}`, { method: 'PATCH', body: JSON.stringify({ role, kycStatus, isActive }) });
    showToast('Customer account updated');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.updatePartnerStatus = async (type, id, status) => {
  try {
    await api(`/api/v1/admin/${type}/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    showToast(`Partner status updated to ${status}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.saveApiClient = async (id) => {
  try {
    const rateLimitPerMin = parseInt(document.getElementById(`apiRate_${id}`).value, 10) || 120;
    const status = document.getElementById(`apiStatus_${id}`).value;
    const liveEnabled = document.getElementById(`apiLive_${id}`).value === 'true';
    await api(`/api/v1/admin/api-clients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, liveEnabled, rateLimitPerMin })
    });
    showToast('Master API client updated');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.activateApiClient = async (id) => {
  try {
    await api(`/api/v1/admin/api-clients/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', liveEnabled: true }) });
    showToast('API Client activated for Live');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.saveProvider = async (code) => {
  try {
    const baseUrl = document.getElementById(`provUrl_${code}`).value.trim();
    const isSandbox = document.getElementById(`provSandbox_${code}`).value === 'true';
    const isActive = document.getElementById(`provActive_${code}`).value === 'true';
    await api(`/api/v1/admin/providers/${encodeURIComponent(code)}`, {
      method: 'PUT',
      body: JSON.stringify({ baseUrl, isSandbox, isActive })
    });
    showToast(`Provider ${code} saved`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.processRefund = async (txnId) => {
  const reason = prompt('Enter refund reason:', 'Admin manual refund');
  if (!reason) return;
  try {
    await api(`/api/v1/admin/refunds/${txnId}/process`, { method: 'POST', body: JSON.stringify({ reason }) });
    showToast('Refund credited to wallet');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.processSettlement = async (id, status) => {
  try {
    const utrInput = document.getElementById(`utr_${id}`);
    const utrNumber = utrInput ? utrInput.value.trim() : '';
    await api(`/api/v1/admin/settlements/${id}/process`, { method: 'POST', body: JSON.stringify({ status, utrNumber }) });
    showToast(`Settlement ${status}`);
    render();
  } catch (e) { showToast(e.message, true); }
};

window.createCommissionRule = async () => {
  try {
    const ruleName = document.getElementById('commRuleName').value.trim();
    const targetRole = document.getElementById('commTargetRole').value;
    const serviceType = document.getElementById('commServiceType').value;
    const operatorCode = document.getElementById('commOperator').value.trim() || 'ALL';
    const commissionMode = document.getElementById('commMode').value;
    const rateValue = parseFloat(document.getElementById('commRate').value);
    if (!ruleName || Number.isNaN(rateValue)) return showToast('Rule name and rate are required', true);
    await api('/api/v1/admin/commissions', {
      method: 'POST',
      body: JSON.stringify({ ruleName, targetRole, serviceType, operatorCode, commissionMode, rateValue })
    });
    showToast('Commission rule added');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.createOfferAdmin = async () => {
  try {
    const code = document.getElementById('offerCode').value.trim();
    const title = document.getElementById('offerTitle').value.trim();
    const description = document.getElementById('offerDesc').value.trim();
    const cashbackPercent = parseFloat(document.getElementById('offerPct').value) || 0;
    await api('/api/v1/admin/offers', { method: 'POST', body: JSON.stringify({ code, title, description, cashbackPercent }) });
    showToast('Offer published');
    cachedBootstrap = null;
    render();
  } catch (e) { showToast(e.message, true); }
};

window.toggleOfferAdmin = async (id, isActive) => {
  try {
    await api(`/api/v1/admin/offers/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
    showToast('Offer status updated');
    cachedBootstrap = null;
    render();
  } catch (e) { showToast(e.message, true); }
};

window.updateTicketAdmin = async (id) => {
  try {
    const status = document.getElementById(`tktStatus_${id}`).value;
    const adminReply = document.getElementById(`tktReply_${id}`).value.trim();
    await api(`/api/v1/admin/tickets/${id}`, { method: 'PATCH', body: JSON.stringify({ status, adminReply }) });
    showToast('Support ticket updated');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.saveSystemSetting = async (key, category) => {
  try {
    const raw = document.getElementById(`settingJson_${key}`).value;
    const value = JSON.parse(raw);
    await api(`/api/v1/admin/settings/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify({ value, category }) });
    showToast(`Saved ${key}`);
    cachedBootstrap = null;
  } catch (e) { showToast(e.message, true); }
};

window.setupAdmin2fa = async () => {
  try {
    const res = await api('/api/v1/admin/security/2fa/setup', { method: 'POST' });
    state.pending2faSetup = res;
    render();
  } catch (e) { showToast(e.message, true); }
};

window.enableAdmin2fa = async () => {
  try {
    const totpCode = document.getElementById('enable2faCode').value.trim();
    await api('/api/v1/admin/security/2fa/enable', { method: 'POST', body: JSON.stringify({ totpCode }) });
    state.user.totpEnabled = true;
    state.pending2faSetup = null;
    showToast('2FA enabled on Master Admin account');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.disableAdmin2fa = async () => {
  try {
    const currentPassword = document.getElementById('disable2faPass').value;
    await api('/api/v1/admin/security/2fa/disable', { method: 'POST', body: JSON.stringify({ currentPassword }) });
    state.user.totpEnabled = false;
    showToast('2FA disabled');
    render();
  } catch (e) { showToast(e.message, true); }
};

window.changeAdminPassword = async () => {
  try {
    const currentPassword = document.getElementById('admCurrPass').value;
    const newPassword = document.getElementById('admNewPass').value;
    await api('/api/v1/admin/security/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
    showToast('Admin password updated successfully');
    document.getElementById('admCurrPass').value = '';
    document.getElementById('admNewPass').value = '';
  } catch (e) { showToast(e.message, true); }
};

window.broadcastFcm = async () => {
  try {
    const title = document.getElementById('fcmTitle').value;
    const body = document.getElementById('fcmBody').value;
    const res = await api('/api/v1/admin/notifications/broadcast', { method: 'POST', body: JSON.stringify({ title, body }) });
    showToast(`FCM broadcast queued for ${res.dispatchedCount} accounts`);
  } catch (e) { showToast(e.message, true); }
};

window.submitTicket = async () => {
  try {
    const subject = document.getElementById('supSubject').value;
    const message = document.getElementById('supMsg').value;
    const res = await api('/api/v1/support/tickets', { method: 'POST', body: JSON.stringify({ subject, message }) });
    showToast(`Support ticket created: ${res.ticket.ticket_number}`);
  } catch (e) { showToast(e.message, true); }
};

document.querySelectorAll('[data-nav]').forEach((el) => {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    const targetRoute = el.getAttribute('data-nav');
    if (targetRoute) window.navigate(targetRoute);
  });
});

document.getElementById('langSelect').addEventListener('change', async (e) => {
  state.lang = e.target.value;
  if (state.token) {
    api('/api/v1/customer/preferences', { method: 'PATCH', body: JSON.stringify({ preferredLanguage: state.lang }) }).catch(() => {});
  }
  render();
});

document.getElementById('authActionBtn').addEventListener('click', async () => {
  if (state.user) {
    await api('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
    state.token = '';
    state.user = null;
    sessionStorage.removeItem('abspay_jwt');
    if (state.ws) state.ws.close();
    navigate('home');
  } else {
    navigate('home');
  }
});

window.addEventListener('popstate', () => {
  state.route = resolveRouteFromLocation();
  render();
});

window.addEventListener('hashchange', () => {
  state.route = resolveRouteFromLocation();
  render();
});

loadSession().then(render);
