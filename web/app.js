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

const state = {
  lang: 'en',
  route: location.hash.replace('#', '') || 'home',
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
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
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
        <div class="container" style="max-width:480px;">
          <div class="card">
            <h2>Master Admin Login (2FA)</h2>
            <p class="stat-label">Requires Argon2id password + Authenticator TOTP code.</p>
            <div class="form-group"><label>Admin Email</label><input id="admEmail" type="email" /></div>
            <div class="form-group"><label>Password</label><input id="admPass" type="password" /></div>
            <div class="form-group"><label>2FA TOTP Code</label><input id="admTotp" maxlength="6" placeholder="6-digit code" /></div>
            <button class="btn btn-primary" style="width:100%" onclick="adminLogin()">Authenticate to Master Panel</button>
          </div>
        </div>
      </section>
    `;
  }

  const [ov, providers, companies, clients, settings] = await Promise.all([
    api('/api/v1/admin/overview'),
    api('/api/v1/admin/providers'),
    api('/api/v1/admin/companies'),
    api('/api/v1/admin/api-clients'),
    api('/api/v1/admin/settings')
  ]);
  const m = ov.metrics;

  return `
    <section class="section">
      <div class="container">
        <h2>ABSPAY Master Admin Control Center</h2>
        <div class="grid-4" style="margin:16px 0;">
          <div class="card"><div class="stat-label">Total Users</div><div class="stat-value">${m.totalCustomers}</div></div>
          <div class="card"><div class="stat-label">Wallet Float</div><div class="stat-value">₹${(m.totalWalletFloatPaise/100).toFixed(2)}</div></div>
          <div class="card"><div class="stat-label">Total Transactions</div><div class="stat-value">${m.totalTransactions}</div></div>
          <div class="card"><div class="stat-label">24h Master API Calls</div><div class="stat-value">${m.apiCalls24h}</div></div>
        </div>

        <div class="grid-2">
          <div class="card">
            <h3>Companies & B2B Approvals</h3>
            <table>
              <thead><tr><th>Company</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                ${companies.companies.map(c => `
                  <tr>
                    <td>${c.company_name}</td>
                    <td>${c.approval_status}</td>
                    <td><button class="btn btn-primary btn-sm" onclick="approveCompany('${c.id}')">Approve</button></td>
                  </tr>
                `).join('') || '<tr><td colspan="3">No companies registered</td></tr>'}
              </tbody>
            </table>
          </div>

          <div class="card">
            <h3>FCM Push Broadcast</h3>
            <div class="form-group"><label>Announcement Title</label><input id="fcmTitle" placeholder="System Notice" /></div>
            <div class="form-group"><label>Message</label><textarea id="fcmBody" rows="2"></textarea></div>
            <button class="btn btn-primary btn-sm" onclick="broadcastFcm()">Send via Firebase FCM</button>
          </div>
        </div>

        <div class="card" style="margin-top:20px;">
          <h3>Upstream Providers & Gateways (${providers.providers.length})</h3>
          <table>
            <thead><tr><th>Code</th><th>Category</th><th>Sandbox</th><th>Active</th></tr></thead>
            <tbody>
              ${providers.providers.map(p => `
                <tr><td class="mono">${p.provider_code}</td><td>${p.category}</td><td>${p.is_sandbox}</td><td>${p.is_active}</td></tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="card" style="margin-top:20px;">
          <h3>Master API Clients (${clients.apiClients.length}) & System Settings (${settings.settings.length})</h3>
          <ul>
            ${clients.apiClients.map(c => `<li>${c.company_name} — <code class="mono">${c.client_id}</code> (${c.status}) <button class="btn btn-outline btn-sm" onclick="activateApiClient('${c.id}')">Activate Live</button></li>`).join('')}
          </ul>
        </div>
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
  location.hash = route;
  render();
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

window.adminLogin = async () => {
  try {
    const email = document.getElementById('admEmail').value;
    const password = document.getElementById('admPass').value;
    const totpCode = document.getElementById('admTotp').value;
    const res = await api('/api/v1/auth/admin/login', { method: 'POST', body: JSON.stringify({ email, password, totpCode }) });
    state.token = res.token;
    state.user = res.user;
    sessionStorage.setItem('abspay_jwt', res.token);
    connectWebSocket();
    render();
  } catch (e) { showToast(e.message, true); }
};

window.approveCompany = async (id) => {
  try {
    await api(`/api/v1/admin/companies/${id}`, { method: 'PATCH', body: JSON.stringify({ approvalStatus: 'approved' }) });
    showToast('Company approved');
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

window.addEventListener('hashchange', () => {
  state.route = location.hash.replace('#', '') || 'home';
  render();
});

loadSession().then(render);
