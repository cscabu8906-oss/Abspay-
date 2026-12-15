// ABSPAY Master Admin Control Center Module
// Loaded after adminI18n.js, adminMonitoring.js, adminSections.js; before app.js.

window.renderAdminModule = async function renderAdminModule() {
  const ADMIN_ROLES = ['super_admin', 'admin', 'finance_manager', 'support_manager', 'api_manager'];
  if (!state.token || !ADMIN_ROLES.includes(state.user?.role)) {
    return `
      <section class="section">
        <div class="container">
          <div class="card admin-login-card">
            <span class="badge" style="background:var(--banner-bg);color:var(--royal);border-color:var(--banner-border);">ABSPAY Master Control • www.abspay.tech/admin</span>
            <h2>Master Admin Sign In</h2>
            <p class="stat-label">Authenticate using your Admin / Finance / Support / API Manager credentials${state.adminRequires2fa ? ' + 6-digit TOTP or Backup Code' : ''}.</p>
            <div class="form-group">
              <label>Admin Login ID (Email)</label>
              <input id="admEmail" type="email" autocomplete="username" placeholder="admin@abspay.tech" />
            </div>
            <div class="form-group">
              <label>Password</label>
              <input id="admPass" type="password" autocomplete="current-password" placeholder="Enter admin password" />
            </div>
            <div id="admTotpGroup" class="form-group ${state.adminRequires2fa ? '' : 'hidden'}">
              <label>2FA Authenticator Code or Single-Use Backup Code</label>
              <input id="admTotp" maxlength="12" placeholder="123456 or ABCD-EF12" />
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
              <button type="button" class="btn btn-outline btn-sm" onclick="toggleAdminTotpField()">
                ${state.adminRequires2fa ? 'Hide 2FA Code' : 'Have 2FA / Backup Code?'}
              </button>
              <button type="button" class="btn btn-outline btn-sm" onclick="navigate('home')">Back to Portal</button>
            </div>
            <button class="btn btn-primary" style="width:100%" onclick="adminLogin()">Sign In to Master Admin Panel</button>
          </div>
        </div>
      </section>
    `;
  }

  const perms = state.user?.permissions || {};
  const isSuper = state.user?.role === 'super_admin';
  const can = (p) => isSuper || perms[p] === true;
  const tab = state.adminTab || 'overview';

  const userDataQs = new URLSearchParams({
    page: String(state.adminUserDataPage || 1),
    limit: '25',
    ...(state.adminUserDataQ ? { q: state.adminUserDataQ } : {}),
    ...(state.adminUserDataRole ? { role: state.adminUserDataRole } : {}),
    ...(state.adminUserDataStatus ? { active: state.adminUserDataStatus } : {}),
    ...(state.adminUserDataKyc ? { kycStatus: state.adminUserDataKyc } : {})
  }).toString();

  // Fetch core dashboard + active-tab resources cleanly from PostgreSQL
  const [
    ov, customersRes, companiesRes, distRes, retRes, superDistRes,
    partnersRes, servicesRes, apiProvidersRes, svcAnalyticsRes,
    otpRes, secRes, gwRes, txnsRes, walletsRes, settlementsRes,
    commissionsRes, offersRes, ticketsRes, rolesRes, auditRes, apiLogsRes,
    userDataListRes, dbMonitorRes
  ] = await Promise.all([
    can('admin.dashboard.view') ? api('/api/v1/admin/overview').catch(() => ({ metrics: {}, charts: {} })) : Promise.resolve({ metrics: {}, charts: {} }),
    tab === 'users' && can('admin.users.view') ? api(`/api/v1/admin/customers?q=${encodeURIComponent(state.adminUserSearch || '')}`).catch(() => ({ customers: [] })) : Promise.resolve({ customers: [] }),
    (tab === 'overview' || tab === 'users') && (can('admin.api.manage') || can('admin.users.view')) ? api('/api/v1/admin/companies').catch(() => ({ companies: [] })) : Promise.resolve({ companies: [] }),
    (tab === 'distributors' || tab === 'users') && (can('admin.distributors.manage') || can('admin.users.view')) ? api('/api/v1/admin/distributors').catch(() => ({ distributors: [] })) : Promise.resolve({ distributors: [] }),
    tab === 'users' && can('admin.users.view') ? api('/api/v1/admin/retailers').catch(() => ({ retailers: [] })) : Promise.resolve({ retailers: [] }),
    (tab === 'superDistributors' || tab === 'distributors') && (can('admin.super_distributors.manage') || can('admin.users.view')) ? api('/api/v1/admin/super-distributors').catch(() => ({ superDistributors: [] })) : Promise.resolve({ superDistributors: [] }),
    tab === 'partners' && (can('admin.partners.manage') || can('admin.api.manage')) ? api('/api/v1/admin/sub-api-partners').catch(() => ({ partners: [], webhookLogs: [] })) : Promise.resolve({ partners: [], webhookLogs: [] }),
    (tab === 'services' || tab === 'userData' || tab === 'users') && (can('admin.services.manage') || can('admin.dashboard.view')) ? api('/api/v1/admin/services').catch(() => ({ services: [], operators: [], providers: [] })) : Promise.resolve({ services: [], operators: [], providers: [] }),
    tab === 'apis' && (can('admin.api.manage') || can('admin.services.manage')) ? api('/api/v1/admin/api-providers').catch(() => ({ providers: [] })) : Promise.resolve({ providers: [] }),
    tab === 'apis' && (can('admin.services.manage') || can('admin.dashboard.view')) ? api('/api/v1/admin/services/analytics').catch(() => ({ analytics: [] })) : Promise.resolve({ analytics: [] }),
    tab === 'otp' && (can('admin.otp.manage') || can('admin.dashboard.view')) ? api('/api/v1/admin/otp/config').catch(() => ({ emailOtp: {}, smsOtp: {}, deliveryLogs: [] })) : Promise.resolve({ emailOtp: {}, smsOtp: {}, deliveryLogs: [] }),
    tab === 'security2fa' && (can('admin.security.2fa.manage') || can('admin.users.view')) ? api('/api/v1/admin/security/overview').catch(() => ({ policy: {}, stats: {}, activeSessions: [], suspiciousUsers: [], securityLogs: [] })) : Promise.resolve({ policy: {}, stats: {}, activeSessions: [], suspiciousUsers: [], securityLogs: [] }),
    tab === 'gateways' && (can('admin.gateways.manage') || can('admin.services.manage')) ? api('/api/v1/admin/payment-gateways').catch(() => ({ gateways: [], paymentRecords: [], summary: {} })) : Promise.resolve({ gateways: [], paymentRecords: [], summary: {} }),
    tab === 'transactions' && can('admin.transactions.view') ? api(`/api/v1/admin/transactions?page=${state.adminTxnPage || 1}&limit=25&q=${encodeURIComponent(state.adminTxnQ || '')}&status=${encodeURIComponent(state.adminTxnStatus || '')}&service=${encodeURIComponent(state.adminTxnService || '')}`).catch(() => ({ transactions: [], total: 0 })) : Promise.resolve({ transactions: [], total: 0 }),
    tab === 'wallets' && can('admin.wallet.view') ? api('/api/v1/admin/wallets').catch(() => ({ wallets: [], ledger: [] })) : Promise.resolve({ wallets: [], ledger: [] }),
    tab === 'wallets' && (can('admin.wallet.view') || can('admin.settlements.process')) ? api('/api/v1/admin/settlements').catch(() => ({ settlements: [] })) : Promise.resolve({ settlements: [] }),
    tab === 'commissions' && (can('admin.commissions.manage') || can('admin.dashboard.view')) ? api('/api/v1/admin/commissions').catch(() => ({ commissions: [] })) : Promise.resolve({ commissions: [] }),
    tab === 'overview' && can('admin.dashboard.view') ? api('/api/v1/admin/offers').catch(() => ({ offers: [] })) : Promise.resolve({ offers: [] }),
    tab === 'overview' && can('admin.support.manage') ? api('/api/v1/admin/tickets').catch(() => ({ tickets: [] })) : Promise.resolve({ tickets: [] }),
    tab === 'roles' && (can('admin.roles.manage') || can('admin.dashboard.view')) ? api('/api/v1/admin/roles').catch(() => ({ roles: [] })) : Promise.resolve({ roles: [] }),
    tab === 'roles' && can('admin.audit.view') ? api('/api/v1/admin/audit-logs').catch(() => ({ auditLogs: [] })) : Promise.resolve({ auditLogs: [] }),
    tab === 'roles' && (can('admin.api.manage') || can('admin.audit.view')) ? api('/api/v1/admin/api-logs').catch(() => ({ apiLogs: [] })) : Promise.resolve({ apiLogs: [] }),
    tab === 'userData' && can('admin.users.view') ? api(`/api/v1/admin/user-data/users?${userDataQs}`).catch(() => ({ customers: [], total: 0, page: 1, totalPages: 1 })) : Promise.resolve(null),
    tab === 'dbMonitor' && can('admin.db.monitor') ? api('/api/v1/admin/db-monitoring').catch((e) => ({ error: e.message })) : Promise.resolve(null)
  ]);

  const m = ov.metrics || {};
  const charts = ov.charts || {};
  const navGroups = [
    {
      label: 'Core Analytics',
      items: [
        ['overview', admT('overview'), true],
        ['transactions', admT('transactions'), can('admin.transactions.view')],
        ['userData', admT('userData'), can('admin.users.view')]
      ]
    },
    {
      label: 'Network & Partners',
      items: [
        ['users', admT('users'), can('admin.users.view')],
        ['distributors', admT('distributors'), can('admin.distributors.manage') || can('admin.users.view')],
        ['superDistributors', admT('superDistributors'), can('admin.super_distributors.manage') || can('admin.users.view')],
        ['partners', admT('partners'), can('admin.partners.manage') || can('admin.api.manage')]
      ]
    },
    {
      label: 'Services & Finance',
      items: [
        ['services', admT('services'), can('admin.services.manage') || can('admin.dashboard.view')],
        ['apis', admT('apis'), can('admin.api.manage') || can('admin.services.manage')],
        ['gateways', admT('gateways'), can('admin.gateways.manage') || can('admin.services.manage')],
        ['commissions', admT('commissions'), can('admin.commissions.manage') || can('admin.dashboard.view')],
        ['wallets', admT('wallets'), can('admin.wallet.view')]
      ]
    },
    {
      label: 'Security & Ops',
      items: [
        ['otp', admT('otp'), can('admin.otp.manage') || can('admin.dashboard.view')],
        ['security2fa', admT('security2fa'), can('admin.security.2fa.manage') || can('admin.users.view')],
        ['dbMonitor', admT('dbMonitor'), can('admin.db.monitor')],
        ['roles', admT('roles'), can('admin.roles.manage') || can('admin.audit.view')]
      ]
    }
  ];

  let tabBody = '';
  if (tab === 'overview') {
    const statusTotal = Math.max(1, (m.successfulTransactions || 0) + (m.pendingTransactions || 0) + (m.failedTransactions || 0));
    const succPct = Math.round(((m.successfulTransactions || 0) / statusTotal) * 100);
    tabBody = `
      ${!state.user?.totpEnabled ? `
        <div class="alert-banner">
          <strong>Security Alert:</strong> Two-Factor Authentication (2FA) is not enabled on your Admin profile.
          <button class="btn btn-outline btn-sm" style="margin-left:8px;" onclick="setAdminTab('security2fa')">Enable 2FA &amp; Backup Codes</button>
        </div>
      ` : ''}
      <div class="grid-4" style="margin-bottom:18px;">
        <div class="card"><div class="stat-label">Registered Users</div><div class="stat-value">${m.totalRegisteredUsers || 0}</div><div class="stat-label">Active: ${m.activeUsers || 0} | Suspended: ${m.blockedUsers || 0}</div></div>
        <div class="card"><div class="stat-label">B2B Network</div><div class="stat-value">${m.totalSuperDistributors || 0} / ${m.totalDistributors || 0} / ${m.totalRetailers || 0}</div><div class="stat-label">SD / Dist / Ret | Partners: ${m.totalSubApiPartners || 0}</div></div>
        <div class="card"><div class="stat-label">Transactions</div><div class="stat-value">${m.totalTransactions || 0}</div><div class="stat-label">Succ: ${m.successfulTransactions || 0} | Pend: ${m.pendingTransactions || 0} | Fail: ${m.failedTransactions || 0}</div></div>
        <div class="card"><div class="stat-label">Wallet Float &amp; Flow</div><div class="stat-value">${inr(m.totalWalletFloatPaise)}</div><div class="stat-label">Cr: ${inr(m.totalWalletCreditPaise)} | Dr: ${inr(m.totalWalletDebitPaise)}</div></div>
        <div class="card"><div class="stat-label">Total Recharge</div><div class="stat-value">${inr(m.totalRechargeAmountPaise)}</div></div>
        <div class="card"><div class="stat-label">Total Bill Payments</div><div class="stat-value">${inr(m.totalBillPaymentAmountPaise)}</div></div>
        <div class="card"><div class="stat-label">Commission Paid</div><div class="stat-value">${inr(m.totalCommissionPaise)}</div><div class="stat-label">Pending Settlements: ${m.pendingSettlements || 0}</div></div>
        <div class="card"><div class="stat-label">Net Revenue</div><div class="stat-value">${inr(m.netBusinessRevenuePaise)}</div><div class="stat-label">API 24h: ${m.apiCalls24h || 0} | Refunds: ${m.pendingRefunds || 0}</div></div>
      </div>

      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <h3>7-Day Transaction Volume (Live PostgreSQL)</h3>
          ${window.renderVolumeBarChart(charts.dailyVolume7d || [])}
        </div>
        <div class="card">
          <h3>Transaction Health &amp; Category Mix</h3>
          <div class="stat-label" style="margin-bottom:8px;">Success Rate: <strong>${succPct}%</strong> (${m.successfulTransactions || 0} of ${statusTotal})</div>
          <div style="height:10px;border-radius:999px;background:var(--card-alt);overflow:hidden;margin-bottom:14px;">
            <div style="height:100%;width:${succPct}%;background:linear-gradient(90deg,var(--success),var(--electric));"></div>
          </div>
          <div class="table-wrap"><table><thead><tr><th>Category</th><th>Count</th><th>Success Volume</th></tr></thead><tbody>
            ${(charts.categorySplit || []).map((c) => `<tr><td class="mono">${esc(c.txn_type)}</td><td>${c.count}</td><td>${inr(c.volume_paise)}</td></tr>`).join('') || '<tr><td colspan="3">No category data yet.</td></tr>'}
          </tbody></table></div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3>Pending B2B Company Approvals</h3>
          <div class="table-wrap"><table><thead><tr><th>Company</th><th>Owner</th><th>Status</th><th>Action</th></tr></thead><tbody>
            ${companiesRes.companies.slice(0, 8).map((c) => `
              <tr>
                <td><strong>${esc(c.company_name)}</strong><div class="stat-label">${esc(c.gstin || 'No GSTIN')}</div></td>
                <td>${esc(c.owner_name)}<div class="stat-label">${esc(c.owner_email || c.owner_mobile || '')}</div></td>
                <td>${admStatusPill(c.approval_status)}</td>
                <td>${c.approval_status !== 'approved' ? `<button class="btn btn-primary btn-sm" onclick="updateCompanyStatus('${esc(c.id)}','approved')">Approve</button>` : `<button class="btn btn-outline btn-sm" onclick="updateCompanyStatus('${esc(c.id)}','suspended')">Suspend</button>`}</td>
              </tr>
            `).join('') || '<tr><td colspan="4">No companies registered yet.</td></tr>'}
          </tbody></table></div>
        </div>

        <div class="card">
          <h3>FCM Push Announcement &amp; Live Alerts</h3>
          <div class="form-group"><label>FCM Push Title</label><input id="fcmTitle" placeholder="System Maintenance / Offer" /></div>
          <div class="form-group"><label>FCM Push Body</label><input id="fcmBody" placeholder="Message delivered to ABSPAY Android apps" /></div>
          <button class="btn btn-primary btn-sm" onclick="broadcastFcm()">Send FCM Push</button>
          <div class="stat-label" style="margin-top:12px;">Open Support Tickets: <strong>${ticketsRes.tickets.filter((t) => t.status === 'open').length}</strong> | Active Offers: <strong>${offersRes.offers.filter((o) => o.is_active).length}</strong></div>
        </div>
      </div>
    `;
  } else if (tab === 'userData') {
    tabBody = window.renderUserDataManagementTab({ userDataListRes, servicesRes, can });
  } else if (tab === 'superDistributors') {
    tabBody = window.renderSuperDistributorsTab({ superDistRes });
  } else if (tab === 'distributors') {
    tabBody = window.renderDistributorsTab({ distRes, superDistRes });
  } else if (tab === 'partners') {
    tabBody = window.renderSubApiPartnersTab({ partnersRes });
  } else if (tab === 'apis') {
    tabBody = window.renderAllServiceApisTab({ apiProvidersRes, svcAnalyticsRes });
  } else if (tab === 'otp') {
    tabBody = window.renderOtpSetupTab({ otpRes });
  } else if (tab === 'security2fa') {
    tabBody = window.renderTwoFactorSecurityTab({ secRes });
  } else if (tab === 'gateways') {
    tabBody = window.renderPaymentGatewaysTab({ gwRes });
  } else if (tab === 'commissions') {
    tabBody = window.renderCommissionsTab({ commissionsRes });
  } else if (tab === 'dbMonitor') {
    tabBody = window.renderDatabaseMonitoringTab(dbMonitorRes);
  } else if (tab === 'users') {
    tabBody = `
      <div class="card" style="margin-bottom:18px;">
        <h3>Create User / Staff Account</h3>
        <div class="filter-bar">
          <div class="form-group"><label>Full Name</label><input id="admNewName" placeholder="Full name" /></div>
          <div class="form-group"><label>Mobile</label><input id="admNewMobile" placeholder="10-digit mobile" /></div>
          <div class="form-group"><label>Email</label><input id="admNewEmail" placeholder="email@domain.com" /></div>
          <div class="form-group"><label>Password</label><input id="admNewPassInput" type="password" placeholder="Min 8 chars" /></div>
          <div class="form-group"><label>Role</label>
            <select id="admNewRole">
              ${['customer', 'retailer', 'distributor', 'super_distributor', 'sub_api_partner', 'company', 'support_manager', 'finance_manager', 'api_manager', 'admin', 'super_admin'].map((r) => `<option value="${r}">${r}</option>`).join('')}
            </select>
          </div>
          <button class="btn btn-primary btn-sm" onclick="createAdminUser()">Create User</button>
        </div>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <h3>User Management, KYC, Limits &amp; Suspension (${customersRes.customers.length})</h3>
          <div style="display:flex;gap:8px;">
            <input id="adminUserSearchInput" class="inline-input" value="${esc(state.adminUserSearch || '')}" placeholder="Search name, mobile, email" />
            <button class="btn btn-outline btn-sm" onclick="searchAdminUsers()">Search</button>
          </div>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>User</th><th>Wallet / Daily Limit</th><th>Role</th><th>KYC</th><th>Account Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${customersRes.customers.map((u) => `
              <tr>
                <td><strong>${esc(u.full_name || 'User')}</strong> ${u.suspicious_flag ? '<span class="pill pill-failed">Suspicious</span>' : ''}<div class="stat-label">${esc(u.mobile || '-')} | ${esc(u.email || '-')}</div>${u.suspension_reason ? `<div class="stat-label" style="color:var(--danger);">Reason: ${esc(u.suspension_reason)}</div>` : ''}</td>
                <td><strong>${inr(u.wallet_balance_paise)}</strong><div class="stat-label">Daily ₹<input id="custDaily_${esc(u.id)}" class="inline-input" style="width:78px;" value="${Math.round(Number(u.daily_txn_limit_paise || 50000000) / 100)}" /></div></td>
                <td><select id="custRole_${esc(u.id)}" class="inline-input">${['customer', 'retailer', 'distributor', 'super_distributor', 'sub_api_partner', 'company', 'company_admin', 'support_manager', 'finance_manager', 'api_manager', 'admin', 'super_admin'].map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
                <td><select id="custKyc_${esc(u.id)}" class="inline-input">${['pending', 'submitted', 'verified', 'rejected'].map((k) => `<option value="${k}" ${u.kyc_status === k ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
                <td><select id="custActive_${esc(u.id)}" class="inline-input"><option value="true" ${u.is_active ? 'selected' : ''}>Active</option><option value="false" ${!u.is_active ? 'selected' : ''}>Suspended / Blocked</option></select></td>
                <td style="white-space:nowrap;">
                  <button class="btn btn-primary btn-sm" onclick="saveCustomerAdmin('${esc(u.id)}')">Save</button>
                  <button class="btn btn-outline btn-sm" onclick="inspectUserData('${esc(u.id)}')">Full Profile &amp; Logs</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table></div>
      </div>
    `;
  } else if (tab === 'services') {
    tabBody = `
      <div class="card" style="margin-bottom:18px;">
        <h3>Recharge &amp; Bill Service Control (Immediate User &amp; Partner Enforcement)</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Service</th><th>Provider</th><th>Enabled</th><th>Maint</th><th>B2B API</th><th>Min ₹</th><th>Max ₹</th><th>Daily ₹</th><th>Save</th></tr></thead>
          <tbody>
            ${servicesRes.services.map((s) => `
              <tr>
                <td><strong>${esc(s.display_name)}</strong><div class="mono stat-label">${esc(s.service_code)}</div></td>
                <td><select id="svcProv_${esc(s.service_code)}" class="inline-input">${servicesRes.providers.map((p) => `<option value="${esc(p.provider_code)}" ${s.provider_code === p.provider_code ? 'selected' : ''}>${esc(p.provider_name)}</option>`).join('')}</select></td>
                <td><select id="svcEn_${esc(s.service_code)}" class="inline-input"><option value="true" ${s.is_enabled ? 'selected' : ''}>On</option><option value="false" ${!s.is_enabled ? 'selected' : ''}>Off</option></select></td>
                <td><select id="svcMaint_${esc(s.service_code)}" class="inline-input"><option value="false" ${!s.maintenance_mode ? 'selected' : ''}>Normal</option><option value="true" ${s.maintenance_mode ? 'selected' : ''}>Maint</option></select></td>
                <td><select id="svcB2b_${esc(s.service_code)}" class="inline-input"><option value="true" ${s.b2b_api_enabled ? 'selected' : ''}>Yes</option><option value="false" ${!s.b2b_api_enabled ? 'selected' : ''}>No</option></select></td>
                <td><input id="svcMin_${esc(s.service_code)}" class="inline-input" type="number" style="width:70px" value="${Math.round(Number(s.min_amount_paise) / 100)}" /></td>
                <td><input id="svcMax_${esc(s.service_code)}" class="inline-input" type="number" style="width:80px" value="${Math.round(Number(s.max_amount_paise) / 100)}" /></td>
                <td><input id="svcDaily_${esc(s.service_code)}" class="inline-input" type="number" style="width:88px" value="${Math.round(Number(s.daily_limit_paise) / 100)}" /></td>
                <td><button class="btn btn-primary btn-sm" onclick="saveServiceConfig('${esc(s.service_code)}')">Save</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table></div>
      </div>

      <div class="card">
        <h3>Operator Control (Jio, Airtel, Vi, BSNL, DTH &amp; BBPS)</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Operator</th><th>Service</th><th>Min ₹</th><th>Max ₹</th><th>Status</th><th>Save</th></tr></thead>
          <tbody>
            ${servicesRes.operators.map((op) => `
              <tr>
                <td><strong>${esc(op.operator_name)}</strong> <span class="mono stat-label">(${esc(op.operator_code)})</span></td>
                <td>${esc(op.service_code)}</td>
                <td><input id="opMin_${esc(op.operator_code)}" class="inline-input" type="number" style="width:70px" value="${Math.round(Number(op.min_amount_paise) / 100)}" /></td>
                <td><input id="opMax_${esc(op.operator_code)}" class="inline-input" type="number" style="width:80px" value="${Math.round(Number(op.max_amount_paise) / 100)}" /></td>
                <td><select id="opEn_${esc(op.operator_code)}" class="inline-input"><option value="true" ${op.is_enabled ? 'selected' : ''}>Enabled</option><option value="false" ${!op.is_enabled ? 'selected' : ''}>Disabled</option></select></td>
                <td><button class="btn btn-primary btn-sm" onclick="saveOperatorConfig('${esc(op.operator_code)}')">Save</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table></div>
      </div>
    `;
  } else if (tab === 'wallets') {
    tabBody = `
      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <h3>Audited Manual Wallet Adjustment</h3>
          <p class="stat-label">Requires mandatory audit reason &amp; creates an immutable ledger + audit entry.</p>
          <div class="form-group"><label>Select User</label><select id="adjUserId">${walletsRes.wallets.map((w) => `<option value="${esc(w.id)}">${esc(w.full_name)} (${esc(w.mobile || w.email)}) — ${inr(w.wallet_balance_paise)}</option>`).join('')}</select></div>
          <div class="grid-2">
            <div class="form-group"><label>Direction</label><select id="adjDirection"><option value="credit">Credit (+)</option><option value="debit">Debit (-)</option></select></div>
            <div class="form-group"><label>Amount (INR)</label><input id="adjAmount" type="number" step="0.01" placeholder="500.00" /></div>
          </div>
          <div class="form-group"><label>Unique Reference ID (optional)</label><input id="adjRef" placeholder="Auto-generated if empty" /></div>
          <div class="form-group"><label>Mandatory Audit Reason (min 5 chars)</label><input id="adjReason" placeholder="Verified NEFT deposit UTR123456" /></div>
          <button class="btn btn-primary" onclick="submitAdminWalletAdjust()">Execute Audited Adjustment</button>
        </div>

        <div class="card">
          <h3>B2B Bank Settlements (${settlementsRes.settlements.length})</h3>
          <div class="table-wrap" style="max-height:330px;"><table><thead><tr><th>Partner</th><th>Bank / IFSC</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>
            ${settlementsRes.settlements.map((s) => `
              <tr>
                <td>${esc(s.full_name)}</td>
                <td class="mono">${esc(s.bank_account_masked)} / ${esc(s.ifsc_code)}</td>
                <td>${inr(s.amount_paise)}</td>
                <td>${admStatusPill(s.status)}</td>
                <td>${s.status === 'requested' ? `<input id="utr_${esc(s.id)}" class="inline-input" placeholder="UTR Ref" style="width:90px" /> <button class="btn btn-success btn-sm" onclick="processSettlement('${esc(s.id)}','settled')">Settle</button> <button class="btn btn-danger btn-sm" onclick="processSettlement('${esc(s.id)}','rejected')">Reject</button>` : `<span class="mono stat-label">${esc(s.utr_number || '-')}</span>`}</td>
              </tr>
            `).join('') || '<tr><td colspan="5">No settlement requests.</td></tr>'}
          </tbody></table></div>
        </div>
      </div>

      <div class="card">
        <h3>Immutable Platform Wallet Ledger (Latest 60)</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>User</th><th>Category</th><th>Amount</th><th>Open &rarr; Close</th><th>Audit / Narration</th><th>Time</th></tr></thead>
          <tbody>
            ${walletsRes.ledger.slice(0, 60).map((l) => `
              <tr>
                <td>${esc(l.full_name)}</td>
                <td>${esc(l.ledger_category)}</td>
                <td style="color:${l.entry_type === 'credit' ? 'var(--success)' : 'var(--danger)'};font-weight:700;">${l.entry_type === 'credit' ? '+' : '-'}${inr(l.amount_paise)}</td>
                <td class="mono">${inr(l.balance_before_paise)} &rarr; ${inr(l.balance_after_paise)}</td>
                <td>${esc(l.narration)}</td>
                <td>${new Date(l.created_at).toLocaleString()}</td>
              </tr>
            `).join('') || '<tr><td colspan="6">No ledger entries.</td></tr>'}
          </tbody>
        </table></div>
      </div>
    `;
  } else if (tab === 'transactions') {
    tabBody = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <div>
            <h3>Live Transactions Stream &amp; Upstream Reconciliation</h3>
            <div class="stat-label">WebSocket real-time updates: <strong>${state.adminAutoLive !== false ? 'AUTO-REFRESH ON' : 'PAUSED'}</strong></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" onclick="toggleAdminLiveStream()">${state.adminAutoLive !== false ? 'Pause Live Stream' : 'Resume Live Stream'}</button>
            <button class="btn btn-outline btn-sm" onclick="exportAdminTxns('csv')">Export CSV</button>
            <button class="btn btn-outline btn-sm" onclick="exportAdminTxns('pdf')">Export PDF</button>
          </div>
        </div>
        <div class="filter-bar">
          <div class="form-group"><label>Search Txn ID / User</label><input id="admTxnQ" value="${esc(state.adminTxnQ || '')}" placeholder="Ref ID or user" /></div>
          <div class="form-group"><label>Service</label><input id="admTxnSvc" value="${esc(state.adminTxnService || '')}" placeholder="mobile_prepaid" /></div>
          <div class="form-group"><label>Status</label><select id="admTxnStatus"><option value="">All</option>${['success', 'pending', 'processing', 'failed', 'refunded'].map((s) => `<option value="${s}" ${state.adminTxnStatus === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          <button class="btn btn-primary btn-sm" onclick="applyAdminTxnFilters()">Apply Filters</button>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>Txn ID / Provider Ref</th><th>User ID &amp; Masked Number</th><th>Service / Provider</th><th>Amount / Comm</th><th>Status</th><th>Timestamps</th><th>Actions</th></tr></thead>
          <tbody>
            ${txnsRes.transactions.map((t) => `
              <tr>
                <td class="mono">${esc(t.reference_id)}<div class="stat-label">${esc(t.provider_txn_id || '-')}</div></td>
                <td><strong>${esc(t.full_name)}</strong><div class="mono stat-label">${esc(String(t.user_id).slice(0, 8))} • ${esc(t.customer_number_masked || '-')}</div></td>
                <td>${esc(t.service_code || t.txn_type)}<div class="stat-label">${esc(t.operator_label || t.provider_code || '-')}</div></td>
                <td>${inr(t.amount_paise)}<div class="stat-label">Comm: ${inr(t.commission_paise)}</div></td>
                <td>${admStatusPill(t.status)}</td>
                <td>${new Date(t.created_at).toLocaleString()}<div class="stat-label">Upd: ${new Date(t.updated_at || t.created_at).toLocaleTimeString()}</div></td>
                <td style="white-space:nowrap;">
                  ${['pending', 'processing', 'initiated'].includes(t.status) ? `<button class="btn btn-primary btn-sm" onclick="reconcileAdminTxn('${esc(t.id)}')">Verify Upstream</button>` : ''}
                  ${t.status !== 'refunded' && t.txn_type !== 'wallet_topup' ? `<button class="btn btn-danger btn-sm" onclick="processRefund('${esc(t.id)}')">Refund</button>` : ''}
                </td>
              </tr>
            `).join('') || '<tr><td colspan="7">No transactions matched.</td></tr>'}
          </tbody>
        </table></div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
          <button class="btn btn-outline btn-sm" onclick="changeAdminTxnPage(-1)">Prev Page</button>
          <span class="stat-label" style="align-self:center;">Page ${state.adminTxnPage || 1}</span>
          <button class="btn btn-outline btn-sm" onclick="changeAdminTxnPage(1)">Next Page</button>
        </div>
      </div>
    `;
  } else if (tab === 'roles') {
    tabBody = `
      <div class="card" style="margin-bottom:18px;">
        <h3>Master Role-Based Access Control Matrix (${rolesRes.roles.length} Roles)</h3>
        <div class="grid-2">
          ${rolesRes.roles.map((r) => `
            <div class="card" style="box-shadow:none;">
              <h4>${esc(r.display_name)} <span class="mono stat-label">(${esc(r.role)})</span></h4>
              <textarea id="rolePerm_${esc(r.role)}" class="mono" rows="5" style="width:100%;padding:8px;border-radius:10px;border:1px solid var(--border);font-size:11px;background:var(--card);color:var(--text);">${esc(JSON.stringify(r.permissions, null, 2))}</textarea>
              ${r.role !== 'super_admin' && isSuper ? `<button class="btn btn-primary btn-sm" style="margin-top:8px;" onclick="saveRolePermissions('${esc(r.role)}')">Save ${esc(r.role)} Permissions</button>` : '<div class="stat-label" style="margin-top:6px;">Super Admin configurable only</div>'}
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <h3>Change Admin Password</h3>
        <div class="filter-bar">
          <div class="form-group"><label>Current Password</label><input id="admCurrPass" type="password" /></div>
          <div class="form-group"><label>New Password (min 8 chars)</label><input id="admNewPass" type="password" /></div>
          <button class="btn btn-primary btn-sm" onclick="changeAdminPassword()">Update Password</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3>Immutable Audit Logs (${auditRes.auditLogs.length})</h3>
          <div class="table-wrap" style="max-height:300px;"><table><thead><tr><th>Action</th><th>Resource</th><th>IP</th><th>Severity</th><th>Time</th></tr></thead><tbody>
            ${auditRes.auditLogs.slice(0, 40).map((a) => `<tr><td><strong>${esc(a.action)}</strong></td><td class="mono">${esc(a.resource_type)}</td><td class="mono">${esc(a.ip_address || '-')}</td><td>${admStatusPill(a.severity)}</td><td>${new Date(a.created_at).toLocaleString()}</td></tr>`).join('')}
          </tbody></table></div>
        </div>
        <div class="card">
          <h3>Master API Traffic Logs (${apiLogsRes.apiLogs.length})</h3>
          <div class="table-wrap" style="max-height:300px;"><table><thead><tr><th>Endpoint</th><th>Client</th><th>Status</th><th>Latency</th></tr></thead><tbody>
            ${apiLogsRes.apiLogs.slice(0, 40).map((l) => `<tr><td class="mono">${esc(l.http_method)} ${esc(l.endpoint)}</td><td>${esc(l.client_name || l.client_id || '-')}</td><td>${l.status_code}</td><td>${l.latency_ms}ms</td></tr>`).join('') || '<tr><td colspan="4">No API logs.</td></tr>'}
          </tbody></table></div>
        </div>
      </div>
    `;
  }

  setTimeout(() => { if (window.renderAdminOneTimeModal) window.renderAdminOneTimeModal(); }, 0);

  return `
    <div class="admin-shell ${state.adminSidebarCollapsed ? 'sidebar-collapsed' : ''}">
      <aside class="admin-sidebar ${state.adminMobileMenu ? 'mobile-open' : ''}">
        <div class="admin-sidebar-brand">
          <div class="admin-sidebar-meta">
            <div style="font-weight:800;font-size:15px;color:#fff;">ABSPAY Master</div>
            <div style="font-size:11px;color:#93c5fd;">${esc(state.user?.role || '').toUpperCase()}</div>
          </div>
          <button class="btn btn-outline btn-sm" style="padding:4px 8px;" onclick="toggleAdminSidebar()" title="Collapse Sidebar">&#9776;</button>
        </div>
        ${navGroups.map((grp) => {
          const visibleItems = grp.items.filter(([, , allowed]) => allowed);
          if (!visibleItems.length) return '';
          return `
            <div class="admin-nav-group-label">${esc(grp.label)}</div>
            ${visibleItems.map(([id, label]) => `
              <button class="admin-sidebar-item ${tab === id ? 'active' : ''}" onclick="setAdminTab('${id}')">
                <span class="admin-nav-dot"></span>
                <span class="admin-nav-label">${esc(label)}</span>
              </button>
            `).join('')}
          `;
        }).join('')}
      </aside>

      <div class="admin-main">
        <div class="admin-topbar">
          <div style="display:flex;align-items:center;gap:12px;">
            <button class="btn btn-outline btn-sm mobile-sidebar-toggle" onclick="toggleAdminMobileMenu()">Menu</button>
            <div>
              <span class="badge" style="background:var(--banner-bg);color:var(--royal);border-color:var(--banner-border);margin-bottom:4px;">
                www.abspay.tech/admin • ${esc(state.user?.email || '')}
              </span>
              <h2 style="margin:0;">${esc(admT(tab))}</h2>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <button class="btn btn-outline btn-sm" onclick="toggleTheme()">${state.theme === 'dark' ? admT('lightMode') : admT('darkMode')}</button>
            <button class="btn btn-outline btn-sm" onclick="render()">Refresh</button>
            <button class="btn btn-danger btn-sm" onclick="adminLogout()">${esc(admT('signOut'))}</button>
          </div>
        </div>
        ${tabBody}
      </div>
    </div>
  `;
};
