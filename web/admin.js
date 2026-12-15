// ABSPAY Master Admin Control Center Module
// Loaded before app.js; uses shared state, api(), esc(), downloadWithAuth(), showToast(), render().

window.renderAdminModule = async function renderAdminModule() {
  const ADMIN_ROLES = ['super_admin', 'admin', 'finance_manager', 'support_manager', 'api_manager'];
  if (!state.token || !ADMIN_ROLES.includes(state.user?.role)) {
    return `
      <section class="section">
        <div class="container">
          <div class="card admin-login-card">
            <span class="badge" style="background:#e8f0ff;color:var(--royal);border-color:#bfdbfe;">ABSPAY Master Control • www.abspay.tech/admin</span>
            <h2>Master Admin Sign In</h2>
            <p class="stat-label">Authenticate using your Admin / Finance / Support / API Manager credentials${state.adminRequires2fa ? ' + 6-digit TOTP code' : ''}.</p>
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

  const [
    ov, customersRes, companiesRes, distRes, retRes,
    clientsRes, servicesRes, txnsRes, walletsRes, settlementsRes,
    refundsRes, commissionsRes, offersRes, ticketsRes,
    rolesRes, settingsRes, auditRes, apiLogsRes,
    userDataListRes, dbMonitorRes
  ] = await Promise.all([
    can('admin.dashboard.view') ? api('/api/v1/admin/overview').catch(() => ({ metrics: {} })) : Promise.resolve({ metrics: {} }),
    can('admin.users.view') ? api(`/api/v1/admin/customers?q=${encodeURIComponent(state.adminUserSearch || '')}`).catch(() => ({ customers: [] })) : Promise.resolve({ customers: [] }),
    can('admin.api.manage') || can('admin.users.view') ? api('/api/v1/admin/companies').catch(() => ({ companies: [] })) : Promise.resolve({ companies: [] }),
    can('admin.users.view') ? api('/api/v1/admin/distributors').catch(() => ({ distributors: [] })) : Promise.resolve({ distributors: [] }),
    can('admin.users.view') ? api('/api/v1/admin/retailers').catch(() => ({ retailers: [] })) : Promise.resolve({ retailers: [] }),
    can('admin.api.manage') ? api('/api/v1/admin/api-clients').catch(() => ({ apiClients: [] })) : Promise.resolve({ apiClients: [] }),
    can('admin.services.manage') || can('admin.dashboard.view') ? api('/api/v1/admin/services').catch(() => ({ services: [], operators: [], providers: [] })) : Promise.resolve({ services: [], operators: [], providers: [] }),
    can('admin.transactions.view') ? api(`/api/v1/admin/transactions?page=${state.adminTxnPage || 1}&limit=25&q=${encodeURIComponent(state.adminTxnQ || '')}&status=${encodeURIComponent(state.adminTxnStatus || '')}&service=${encodeURIComponent(state.adminTxnService || '')}`).catch(() => ({ transactions: [], total: 0 })) : Promise.resolve({ transactions: [], total: 0 }),
    can('admin.wallet.view') ? api('/api/v1/admin/wallets').catch(() => ({ wallets: [], ledger: [] })) : Promise.resolve({ wallets: [], ledger: [] }),
    can('admin.wallet.view') || can('admin.settlements.process') ? api('/api/v1/admin/settlements').catch(() => ({ settlements: [] })) : Promise.resolve({ settlements: [] }),
    can('admin.wallet.view') || can('admin.refunds.process') ? api('/api/v1/admin/refunds').catch(() => ({ refunds: [] })) : Promise.resolve({ refunds: [] }),
    can('admin.commissions.manage') || can('admin.dashboard.view') ? api('/api/v1/admin/commissions').catch(() => ({ commissions: [] })) : Promise.resolve({ commissions: [] }),
    can('admin.dashboard.view') ? api('/api/v1/admin/offers').catch(() => ({ offers: [] })) : Promise.resolve({ offers: [] }),
    can('admin.support.manage') ? api('/api/v1/admin/tickets').catch(() => ({ tickets: [] })) : Promise.resolve({ tickets: [] }),
    can('admin.roles.manage') || can('admin.dashboard.view') ? api('/api/v1/admin/roles').catch(() => ({ roles: [] })) : Promise.resolve({ roles: [] }),
    can('admin.dashboard.view') ? api('/api/v1/admin/settings').catch(() => ({ settings: [] })) : Promise.resolve({ settings: [] }),
    can('admin.audit.view') ? api('/api/v1/admin/audit-logs').catch(() => ({ auditLogs: [] })) : Promise.resolve({ auditLogs: [] }),
    can('admin.api.manage') || can('admin.audit.view') ? api('/api/v1/admin/api-logs').catch(() => ({ apiLogs: [] })) : Promise.resolve({ apiLogs: [] }),
    can('admin.users.view') && tab === 'userData' ? api(`/api/v1/admin/user-data/users?${userDataQs}`).catch(() => ({ customers: [], total: 0, page: 1, totalPages: 1 })) : Promise.resolve(null),
    can('admin.db.monitor') && tab === 'dbMonitor' ? api('/api/v1/admin/db-monitoring').catch((e) => ({ error: e.message })) : Promise.resolve(null)
  ]);

  const m = ov.metrics || {};
  const tabs = [
    ['overview', 'Dashboard (17 KPIs)'],
    ...(can('admin.users.view') ? [['userData', 'User Data Management']] : []),
    ['users', `Users & Roles (${customersRes.customers.length})`],
    ['services', `Services & Operators (${servicesRes.services.length})`],
    ['wallets', `Wallets & Ledger (${walletsRes.wallets.length})`],
    ['transactions', `Live Transactions (${txnsRes.total || txnsRes.transactions.length})`],
    ['api', `B2B API & Providers (${clientsRes.apiClients.length})`],
    ...(can('admin.db.monitor') ? [['dbMonitor', 'Database Monitoring']] : []),
    ['roles', `RBAC Roles, Settings & Logs`]
  ];

  const inr = (p) => `₹${(Number(p || 0) / 100).toFixed(2)}`;
  let tabBody = '';

  if (tab === 'overview') {
    tabBody = `
      ${!state.user?.totpEnabled ? `
        <div class="alert-banner">
          <strong>Security Recommendation:</strong> Two-Factor Authentication (TOTP) is off.
          <button class="btn btn-outline btn-sm" style="margin-left:8px;" onclick="setAdminTab('roles')">Enable 2FA Now</button>
        </div>
      ` : ''}
      <div class="grid-4" style="margin-bottom:20px;">
        <div class="card"><div class="stat-label">Total Registered Users</div><div class="stat-value">${m.totalRegisteredUsers || 0}</div><div class="stat-label">Active: ${m.activeUsers || 0} | Blocked: ${m.blockedUsers || 0}</div></div>
        <div class="card"><div class="stat-label">Companies / Dist / Ret</div><div class="stat-value">${m.totalCompanies || 0} / ${m.totalDistributors || 0} / ${m.totalRetailers || 0}</div><div class="stat-label">Pending Cos: ${m.pendingCompanies || 0}</div></div>
        <div class="card"><div class="stat-label">Total Transactions</div><div class="stat-value">${m.totalTransactions || 0}</div><div class="stat-label">Success: ${m.successfulTransactions || 0} | Pend: ${m.pendingTransactions || 0} | Fail: ${m.failedTransactions || 0}</div></div>
        <div class="card"><div class="stat-label">Total Recharge Amount</div><div class="stat-value">${inr(m.totalRechargeAmountPaise)}</div></div>
        <div class="card"><div class="stat-label">Total Bill Payment Amount</div><div class="stat-value">${inr(m.totalBillPaymentAmountPaise)}</div></div>
        <div class="card"><div class="stat-label">Total Wallet Credit</div><div class="stat-value">${inr(m.totalWalletCreditPaise)}</div></div>
        <div class="card"><div class="stat-label">Total Wallet Debit</div><div class="stat-value">${inr(m.totalWalletDebitPaise)}</div><div class="stat-label">Live Float: ${inr(m.totalWalletFloatPaise)}</div></div>
        <div class="card"><div class="stat-label">Commission &amp; Net Revenue</div><div class="stat-value">${inr(m.netBusinessRevenuePaise)}</div><div class="stat-label">Comm: ${inr(m.totalCommissionPaise)} | Prov Charges: ${inr(m.providerChargesPaise)}</div></div>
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
          <h3>Offers, Tickets &amp; FCM Broadcast</h3>
          <div class="form-group"><label>FCM Push Title</label><input id="fcmTitle" placeholder="System Notice" /></div>
          <div class="form-group"><label>FCM Push Message</label><input id="fcmBody" placeholder="Announcement to ABSPAY apps" /></div>
          <button class="btn btn-primary btn-sm" onclick="broadcastFcm()">Send FCM Push</button>
          <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />
          <div class="stat-label">Open Support Tickets: <strong>${ticketsRes.tickets.filter((t) => t.status === 'open').length}</strong> | Active Offers: <strong>${offersRes.offers.filter((o) => o.is_active).length}</strong></div>
        </div>
      </div>
    `;
  } else if (tab === 'userData') {
    tabBody = window.renderUserDataManagementTab({ userDataListRes, servicesRes, can });
  } else if (tab === 'dbMonitor') {
    tabBody = window.renderDatabaseMonitoringTab(dbMonitorRes);
  } else if (tab === 'users') {
    let userReportHtml = '';
    if (state.selectedAdminUserReport) {
      const rep = state.selectedAdminUserReport;
      const u = rep.userInfo;
      userReportHtml = `
        <div class="card" style="margin-bottom:20px;border:2px solid var(--electric);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
            <div>
              <span class="badge" style="background:#e8f0ff;color:var(--royal);border-color:#bfdbfe;margin-bottom:4px;">18-Section User Financial Report</span>
              <h3>${esc(u.full_name)} (${esc(u.role)}) — ${esc(u.mobile || u.email)}</h3>
              <div class="stat-label">Registered: ${new Date(rep.registrationDate).toLocaleString()} | Account: <strong>${esc(rep.accountStatus.toUpperCase())}</strong> | KYC: <strong>${esc(u.kyc_status)}</strong></div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn btn-outline btn-sm" onclick="exportUserReport('${esc(u.id)}','csv')">Export CSV</button>
              <button class="btn btn-outline btn-sm" onclick="exportUserReport('${esc(u.id)}','pdf')">Export PDF</button>
              <button class="btn btn-danger btn-sm" onclick="closeUserFinancialReport()">Close</button>
            </div>
          </div>

          <div class="grid-4" style="margin:14px 0;">
            <div class="card"><div class="stat-label">Wallet Balance</div><div class="stat-value">${inr(rep.walletCurrentBalancePaise)}</div><div class="stat-label">Credit: ${inr(rep.totalWalletCreditPaise)} | Debit: ${inr(rep.totalWalletDebitPaise)}</div></div>
            <div class="card"><div class="stat-label">Recharges (Succ/Fail/Tot)</div><div class="stat-value">${rep.successfulRechargeCount}/${rep.failedRechargeCount}/${rep.totalRechargeCount}</div><div class="stat-label">Amount: ${inr(rep.totalRechargeAmountPaise)}</div></div>
            <div class="card"><div class="stat-label">Bill Payments</div><div class="stat-value">${rep.totalBillPaymentCount}</div><div class="stat-label">Amount: ${inr(rep.totalBillPaymentAmountPaise)}</div></div>
            <div class="card"><div class="stat-label">Commission &amp; Refunds</div><div class="stat-value">${inr(rep.totalCommissionEarnedPaise)}</div><div class="stat-label">Refunds: ${inr(rep.totalRefundAmountPaise)}</div></div>
          </div>

          <div class="grid-2" style="margin-bottom:14px;">
            <div class="card" style="box-shadow:none;">
              <h4>Daily Business Report</h4>
              <div class="table-wrap"><table><thead><tr><th>Date</th><th>Txns</th><th>Volume</th><th>Comm</th></tr></thead><tbody>
                ${rep.dailyBusinessReport.map((d) => `<tr><td>${esc(d.period)}</td><td>${d.success_count}/${d.txn_count}</td><td>${inr(d.volume_paise)}</td><td>${inr(d.commission_paise)}</td></tr>`).join('') || '<tr><td colspan="4">No daily activity.</td></tr>'}
              </tbody></table></div>
            </div>
            <div class="card" style="box-shadow:none;">
              <h4>Monthly Business Report</h4>
              <div class="table-wrap"><table><thead><tr><th>Month</th><th>Txns</th><th>Volume</th><th>Comm</th></tr></thead><tbody>
                ${rep.monthlyBusinessReport.map((d) => `<tr><td>${esc(d.period)}</td><td>${d.success_count}/${d.txn_count}</td><td>${inr(d.volume_paise)}</td><td>${inr(d.commission_paise)}</td></tr>`).join('') || '<tr><td colspan="4">No monthly activity.</td></tr>'}
              </tbody></table></div>
            </div>
          </div>

          <div class="grid-2">
            <div class="card" style="box-shadow:none;">
              <h4>Complete Wallet Ledger (${rep.walletLedger.length})</h4>
              <div class="table-wrap" style="max-height:260px;"><table><thead><tr><th>Ref</th><th>Cat</th><th>Amt</th><th>Close</th><th>Time</th></tr></thead><tbody>
                ${rep.walletLedger.map((l) => `<tr><td class="mono">${esc(l.ref_no)}</td><td>${esc(l.ledger_category)}</td><td>${l.entry_type === 'credit' ? '+' : '-'}${inr(l.amount_paise)}</td><td>${inr(l.balance_after_paise)}</td><td>${new Date(l.created_at).toLocaleDateString()}</td></tr>`).join('') || '<tr><td colspan="5">No entries.</td></tr>'}
              </tbody></table></div>
            </div>
            <div class="card" style="box-shadow:none;">
              <h4>User Service Access &amp; Commission Override</h4>
              <div class="filter-bar">
                <div class="form-group"><label>Service</label><select id="usrSvcCode">${servicesRes.services.map((s) => `<option value="${esc(s.service_code)}">${esc(s.display_name)}</option>`).join('')}</select></div>
                <div class="form-group"><label>Allowed</label><select id="usrSvcAllow"><option value="true">Enabled</option><option value="false">Disabled</option></select></div>
                <button class="btn btn-primary btn-sm" onclick="saveUserServiceOverride('${esc(u.id)}')">Save Access</button>
              </div>
              <div class="filter-bar">
                <div class="form-group"><label>Comm Service</label><input id="usrCommSvc" value="mobile_prepaid" /></div>
                <div class="form-group"><label>Mode</label><select id="usrCommMode"><option value="percent">%</option><option value="flat">Flat ₹</option></select></div>
                <div class="form-group"><label>Rate</label><input id="usrCommRate" type="number" step="0.01" placeholder="2.5" /></div>
                <button class="btn btn-primary btn-sm" onclick="saveUserCommissionOverride('${esc(u.id)}')">Set Rate</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    tabBody = `
      ${userReportHtml}
      <div class="card" style="margin-bottom:20px;">
        <h3>Create User / Staff Account</h3>
        <div class="filter-bar">
          <div class="form-group"><label>Full Name</label><input id="admNewName" placeholder="Full name" /></div>
          <div class="form-group"><label>Mobile</label><input id="admNewMobile" placeholder="10-digit mobile" /></div>
          <div class="form-group"><label>Email</label><input id="admNewEmail" placeholder="email@domain.com" /></div>
          <div class="form-group"><label>Password</label><input id="admNewPassInput" type="password" placeholder="Min 8 chars" /></div>
          <div class="form-group"><label>Role</label>
            <select id="admNewRole">
              ${['customer', 'retailer', 'distributor', 'company', 'support_manager', 'finance_manager', 'api_manager', 'admin', 'super_admin'].map((r) => `<option value="${r}">${r}</option>`).join('')}
            </select>
          </div>
          <button class="btn btn-primary btn-sm" onclick="createAdminUser()">Create User</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <h3>User Management, KYC, Limits &amp; Roles</h3>
          <div style="display:flex;gap:8px;">
            <input id="adminUserSearchInput" class="inline-input" value="${esc(state.adminUserSearch || '')}" placeholder="Search name, mobile, email" />
            <button class="btn btn-outline btn-sm" onclick="searchAdminUsers()">Search</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>User</th><th>Wallet / Limits</th><th>Role</th><th>KYC</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              ${customersRes.customers.map((u) => `
                <tr>
                  <td>
                    <strong>${esc(u.full_name || 'User')}</strong>
                    ${u.suspicious_flag ? `<span class="pill pill-failed">Suspicious</span>` : ''}
                    <div class="stat-label">${esc(u.mobile || '-')} | ${esc(u.email || '-')}</div>
                  </td>
                  <td>
                    <strong>${inr(u.wallet_balance_paise)}</strong>
                    <div class="stat-label">Daily ₹<input id="custDaily_${esc(u.id)}" class="inline-input" style="width:78px;" value="${Math.round(Number(u.daily_txn_limit_paise || 50000000) / 100)}" /></div>
                  </td>
                  <td>
                    <select id="custRole_${esc(u.id)}" class="inline-input">
                      ${['customer', 'retailer', 'distributor', 'company', 'company_admin', 'support_manager', 'finance_manager', 'api_manager', 'admin', 'super_admin'].map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}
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
                  <td style="white-space:nowrap;">
                    <button class="btn btn-primary btn-sm" onclick="saveCustomerAdmin('${esc(u.id)}')">Save</button>
                    <button class="btn btn-outline btn-sm" onclick="inspectUserData('${esc(u.id)}')">Full User Data</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3>Distributors (${distRes.distributors.length})</h3>
          <div class="table-wrap"><table><thead><tr><th>Name</th><th>Territory</th><th>Status</th><th>Action</th></tr></thead><tbody>
            ${distRes.distributors.map((d) => `<tr><td>${esc(d.full_name)}</td><td>${esc(d.territory)}</td><td><span class="pill pill-${d.status === 'active' ? 'success' : 'pending'}">${esc(d.status)}</span></td><td><button class="btn btn-outline btn-sm" onclick="updatePartnerStatus('distributors','${esc(d.id)}','${d.status === 'active' ? 'suspended' : 'active'}')">${d.status === 'active' ? 'Suspend' : 'Activate'}</button></td></tr>`).join('') || '<tr><td colspan="4">No distributors yet.</td></tr>'}
          </tbody></table></div>
        </div>
        <div class="card">
          <h3>Retailers (${retRes.retailers.length})</h3>
          <div class="table-wrap"><table><thead><tr><th>Shop &amp; Owner</th><th>City</th><th>Status</th><th>Action</th></tr></thead><tbody>
            ${retRes.retailers.map((r) => `<tr><td><strong>${esc(r.shop_name)}</strong><div class="stat-label">${esc(r.full_name)}</div></td><td>${esc(r.city || '-')}</td><td><span class="pill pill-${r.status === 'active' ? 'success' : 'pending'}">${esc(r.status)}</span></td><td><button class="btn btn-outline btn-sm" onclick="updatePartnerStatus('retailers','${esc(r.id)}','${r.status === 'active' ? 'suspended' : 'active'}')">${r.status === 'active' ? 'Suspend' : 'Activate'}</button></td></tr>`).join('') || '<tr><td colspan="4">No retailers yet.</td></tr>'}
          </tbody></table></div>
        </div>
      </div>
    `;
  } else if (tab === 'services') {
    tabBody = `
      <div class="card" style="margin-bottom:20px;">
        <h3>Master Service Control (Immediate User &amp; B2B Enforcement)</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Service</th><th>Provider</th><th>Enabled</th><th>Maint</th><th>B2B API</th><th>Min ₹</th><th>Max ₹</th><th>Daily ₹</th><th>Save</th></tr></thead>
            <tbody>
              ${servicesRes.services.map((s) => `
                <tr>
                  <td><strong>${esc(s.display_name)}</strong><div class="mono stat-label">${esc(s.service_code)}</div></td>
                  <td>
                    <select id="svcProv_${esc(s.service_code)}" class="inline-input">
                      ${servicesRes.providers.map((p) => `<option value="${esc(p.provider_code)}" ${s.provider_code === p.provider_code ? 'selected' : ''}>${esc(p.provider_name)}</option>`).join('')}
                    </select>
                  </td>
                  <td><select id="svcEn_${esc(s.service_code)}" class="inline-input"><option value="true" ${s.is_enabled ? 'selected' : ''}>On</option><option value="false" ${!s.is_enabled ? 'selected' : ''}>Off</option></select></td>
                  <td><select id="svcMaint_${esc(s.service_code)}" class="inline-input"><option value="false" ${!s.maintenance_mode ? 'selected' : ''}>Normal</option><option value="true" ${s.maintenance_mode ? 'selected' : ''}>Maint</option></select></td>
                  <td><select id="svcB2b_${esc(s.service_code)}" class="inline-input"><option value="true" ${s.b2b_api_enabled ? 'selected' : ''}>Yes</option><option value="false" ${!s.b2b_api_enabled ? 'selected' : ''}>No</option></select></td>
                  <td><input id="svcMin_${esc(s.service_code)}" class="inline-input" type="number" style="width:72px" value="${Math.round(Number(s.min_amount_paise) / 100)}" /></td>
                  <td><input id="svcMax_${esc(s.service_code)}" class="inline-input" type="number" style="width:82px" value="${Math.round(Number(s.max_amount_paise) / 100)}" /></td>
                  <td><input id="svcDaily_${esc(s.service_code)}" class="inline-input" type="number" style="width:90px" value="${Math.round(Number(s.daily_limit_paise) / 100)}" /></td>
                  <td><button class="btn btn-primary btn-sm" onclick="saveServiceConfig('${esc(s.service_code)}')">Save</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3>Operator Control (Jio, Airtel, Vi, BSNL, DTH &amp; BBPS)</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Operator</th><th>Service</th><th>Min ₹</th><th>Max ₹</th><th>Status</th><th>Save</th></tr></thead>
            <tbody>
              ${servicesRes.operators.map((op) => `
                <tr>
                  <td><strong>${esc(op.operator_name)}</strong> <span class="mono stat-label">(${esc(op.operator_code)})</span></td>
                  <td>${esc(op.service_code)}</td>
                  <td><input id="opMin_${esc(op.operator_code)}" class="inline-input" type="number" style="width:72px" value="${Math.round(Number(op.min_amount_paise) / 100)}" /></td>
                  <td><input id="opMax_${esc(op.operator_code)}" class="inline-input" type="number" style="width:82px" value="${Math.round(Number(op.max_amount_paise) / 100)}" /></td>
                  <td><select id="opEn_${esc(op.operator_code)}" class="inline-input"><option value="true" ${op.is_enabled ? 'selected' : ''}>Enabled</option><option value="false" ${!op.is_enabled ? 'selected' : ''}>Disabled</option></select></td>
                  <td><button class="btn btn-primary btn-sm" onclick="saveOperatorConfig('${esc(op.operator_code)}')">Save</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (tab === 'wallets') {
    tabBody = `
      <div class="grid-2" style="margin-bottom:20px;">
        <div class="card">
          <h3>Audited Manual Wallet Adjustment</h3>
          <p class="stat-label">Requires mandatory audit reason &amp; creates an immutable ledger + audit entry.</p>
          <div class="form-group">
            <label>Select User</label>
            <select id="adjUserId">
              ${walletsRes.wallets.map((w) => `<option value="${esc(w.id)}">${esc(w.full_name)} (${esc(w.mobile || w.email)}) — ${inr(w.wallet_balance_paise)}</option>`).join('')}
            </select>
          </div>
          <div class="grid-2">
            <div class="form-group"><label>Direction</label><select id="adjDirection"><option value="credit">Credit (+)</option><option value="debit">Debit (-)</option></select></div>
            <div class="form-group"><label>Amount (INR)</label><input id="adjAmount" type="number" step="0.01" placeholder="500.00" /></div>
          </div>
          <div class="form-group"><label>Unique Reference ID (optional)</label><input id="adjRef" placeholder="Auto-generated if empty" /></div>
          <div class="form-group"><label>Mandatory Audit Reason (min 5 chars)</label><input id="adjReason" placeholder="e.g. Verified NEFT deposit UTR123456" /></div>
          <button class="btn btn-primary" onclick="submitAdminWalletAdjust()">Execute Audited Adjustment</button>
        </div>

        <div class="card">
          <h3>Commission Rules Management</h3>
          <div class="form-group"><label>Rule Name</label><input id="commRuleName" placeholder="Retailer Jio Prepaid 2.5%" /></div>
          <div class="grid-2">
            <div class="form-group"><label>Target Role</label><select id="commTargetRole"><option value="retailer">Retailer</option><option value="distributor">Distributor</option><option value="company">Company</option><option value="api_client">Master API</option><option value="customer">Customer</option></select></div>
            <div class="form-group"><label>Service</label><input id="commServiceType" value="mobile_prepaid" /></div>
          </div>
          <div class="grid-3">
            <div class="form-group"><label>Operator</label><input id="commOperator" value="ALL" /></div>
            <div class="form-group"><label>Mode</label><select id="commMode"><option value="percent">Percent (%)</option><option value="flat">Flat (₹)</option></select></div>
            <div class="form-group"><label>Rate</label><input id="commRate" type="number" step="0.01" placeholder="2.5" /></div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="createCommissionRule()">Add Commission Rule</button>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:20px;">
        <div class="card">
          <h3>B2B Bank Settlements (${settlementsRes.settlements.length})</h3>
          <div class="table-wrap"><table><thead><tr><th>Partner</th><th>Bank / IFSC</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>
            ${settlementsRes.settlements.map((s) => `
              <tr>
                <td>${esc(s.full_name)}</td>
                <td class="mono">${esc(s.bank_account_masked)} / ${esc(s.ifsc_code)}</td>
                <td>${inr(s.amount_paise)}</td>
                <td><span class="pill pill-${s.status === 'settled' ? 'success' : s.status === 'rejected' ? 'failed' : 'pending'}">${esc(s.status)}</span></td>
                <td>${s.status === 'requested' ? `<input id="utr_${esc(s.id)}" class="inline-input" placeholder="UTR Ref" style="width:90px" /> <button class="btn btn-success btn-sm" onclick="processSettlement('${esc(s.id)}','settled')">Settle</button> <button class="btn btn-danger btn-sm" onclick="processSettlement('${esc(s.id)}','rejected')">Reject</button>` : `<span class="mono stat-label">${esc(s.utr_number || '-')}</span>`}</td>
              </tr>
            `).join('') || '<tr><td colspan="5">No settlement requests.</td></tr>'}
          </tbody></table></div>
        </div>

        <div class="card">
          <h3>Immutable Platform Wallet Ledger (Latest 50)</h3>
          <div class="table-wrap" style="max-height:320px;">
            <table>
              <thead><tr><th>User</th><th>Category</th><th>Amount</th><th>Open -> Close</th><th>Audit / Narration</th></tr></thead>
              <tbody>
                ${walletsRes.ledger.slice(0, 50).map((l) => `
                  <tr>
                    <td>${esc(l.full_name)}</td>
                    <td>${esc(l.ledger_category)}</td>
                    <td style="color:${l.entry_type === 'credit' ? 'var(--success)' : 'var(--danger)'};font-weight:700;">${l.entry_type === 'credit' ? '+' : '-'}${inr(l.amount_paise)}</td>
                    <td class="mono">${inr(l.balance_before_paise)} &rarr; ${inr(l.balance_after_paise)}</td>
                    <td>${esc(l.narration)}</td>
                  </tr>
                `).join('') || '<tr><td colspan="5">No ledger entries.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  } else if (tab === 'transactions') {
    tabBody = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <h3>Live Platform Transactions &amp; Provider Reconciliation</h3>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-outline btn-sm" onclick="exportAdminTxns('csv')">Export CSV</button>
            <button class="btn btn-outline btn-sm" onclick="exportAdminTxns('pdf')">Export PDF</button>
          </div>
        </div>
        <div class="filter-bar">
          <div class="form-group"><label>Search Ref / Number / User</label><input id="admTxnQ" value="${esc(state.adminTxnQ || '')}" placeholder="Ref ID or mobile" /></div>
          <div class="form-group"><label>Service</label><input id="admTxnSvc" value="${esc(state.adminTxnService || '')}" placeholder="e.g. mobile_prepaid" /></div>
          <div class="form-group"><label>Status</label>
            <select id="admTxnStatus">
              <option value="">All</option>
              ${['success', 'pending', 'processing', 'failed', 'refunded'].map((s) => `<option value="${s}" ${state.adminTxnStatus === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <button class="btn btn-primary btn-sm" onclick="applyAdminTxnFilters()">Apply Filters</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Ref ID</th><th>User</th><th>Number</th><th>Service / Prov</th><th>Amount / Comm</th><th>Status</th><th>Time</th><th>Actions</th></tr></thead>
            <tbody>
              ${txnsRes.transactions.map((t) => `
                <tr>
                  <td class="mono">${esc(t.reference_id)}<div class="stat-label">${esc(t.provider_txn_id || '-')}</div></td>
                  <td>${esc(t.full_name)}<div class="stat-label">${esc(t.mobile || '')}</div></td>
                  <td class="mono">${esc(t.customer_number || '-')}</td>
                  <td>${esc(t.service_code || t.txn_type)}<div class="stat-label">${esc(t.provider_code || '-')}</div></td>
                  <td>${inr(t.amount_paise)}<div class="stat-label">Comm: ${inr(t.commission_paise)}</div></td>
                  <td><span class="pill pill-${t.status === 'success' ? 'success' : t.status === 'failed' || t.status === 'refunded' ? 'failed' : 'pending'}">${esc(t.status)}</span></td>
                  <td>${new Date(t.created_at).toLocaleString()}</td>
                  <td style="white-space:nowrap;">
                    ${['pending', 'processing', 'initiated'].includes(t.status) ? `<button class="btn btn-primary btn-sm" onclick="reconcileAdminTxn('${esc(t.id)}')">Verify Provider</button>` : ''}
                    ${t.status !== 'refunded' && t.txn_type !== 'wallet_topup' ? `<button class="btn btn-danger btn-sm" onclick="processRefund('${esc(t.id)}')">Refund</button>` : ''}
                  </td>
                </tr>
              `).join('') || '<tr><td colspan="8">No transactions matched.</td></tr>'}
            </tbody>
          </table>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
          <button class="btn btn-outline btn-sm" onclick="changeAdminTxnPage(-1)">Prev Page</button>
          <span class="stat-label" style="align-self:center;">Page ${state.adminTxnPage || 1}</span>
          <button class="btn btn-outline btn-sm" onclick="changeAdminTxnPage(1)">Next Page</button>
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
                  <td><select id="apiStatus_${esc(c.id)}" class="inline-input">${['pending', 'active', 'suspended', 'revoked'].map((s) => `<option value="${s}" ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
                  <td><select id="apiLive_${esc(c.id)}" class="inline-input"><option value="false" ${!c.live_enabled ? 'selected' : ''}>Sandbox Only</option><option value="true" ${c.live_enabled ? 'selected' : ''}>Live Enabled</option></select></td>
                  <td><button class="btn btn-primary btn-sm" onclick="saveApiClient('${esc(c.id)}')">Save</button></td>
                </tr>
              `).join('') || '<tr><td colspan="6">No API clients generated yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3>Authorized Upstream Providers, Gateways, DLT SMS &amp; SMTP</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Provider</th><th>Category</th><th>Base URL</th><th>Mode</th><th>State</th><th>Save</th></tr></thead>
            <tbody>
              ${servicesRes.providers.length ? servicesRes.providers.map((p) => `
                <tr>
                  <td><strong>${esc(p.provider_name)}</strong><div class="mono stat-label">${esc(p.provider_code)}</div></td>
                  <td>${esc(p.category)}</td>
                  <td><input id="provUrl_${esc(p.provider_code)}" class="inline-input" style="min-width:220px;width:100%;" value="${esc(p.base_url || '')}" /></td>
                  <td><select id="provSandbox_${esc(p.provider_code)}" class="inline-input"><option value="true" ${p.is_sandbox ? 'selected' : ''}>Sandbox</option><option value="false" ${!p.is_sandbox ? 'selected' : ''}>Production</option></select></td>
                  <td><select id="provActive_${esc(p.provider_code)}" class="inline-input"><option value="true" ${p.is_active ? 'selected' : ''}>Active</option><option value="false" ${!p.is_active ? 'selected' : ''}>Disabled</option></select></td>
                  <td><button class="btn btn-primary btn-sm" onclick="saveProvider('${esc(p.provider_code)}')">Save</button></td>
                </tr>
              `).join('') : '<tr><td colspan="6">Load provider list in Services tab.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (tab === 'roles') {
    tabBody = `
      <div class="card" style="margin-bottom:20px;">
        <h3>Role-Based Security Permissions (9 Roles)</h3>
        <div class="grid-2">
          ${rolesRes.roles.map((r) => `
            <div class="card" style="box-shadow:none;">
              <h4>${esc(r.display_name)} <span class="mono stat-label">(${esc(r.role)})</span></h4>
              <textarea id="rolePerm_${esc(r.role)}" class="mono" rows="5" style="width:100%;padding:8px;border-radius:10px;border:1px solid var(--border);font-size:11px;">${esc(JSON.stringify(r.permissions, null, 2))}</textarea>
              ${r.role !== 'super_admin' && isSuper ? `<button class="btn btn-primary btn-sm" style="margin-top:8px;" onclick="saveRolePermissions('${esc(r.role)}')">Save ${esc(r.role)} Permissions</button>` : '<div class="stat-label" style="margin-top:6px;">Super Admin configurable only</div>'}
            </div>
          `).join('')}
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:20px;">
        <div class="card">
          <h3>Two-Factor Authentication (TOTP)</h3>
          <p class="stat-label">Status: <strong>${state.user?.totpEnabled ? '2FA Enabled' : 'Not Enrolled'}</strong></p>
          ${!state.user?.totpEnabled ? `
            <button class="btn btn-primary btn-sm" onclick="setupAdmin2fa()">Generate Authenticator Secret</button>
            ${state.pending2faSetup ? `
              <div style="margin-top:12px;">
                <pre>${esc(state.pending2faSetup.secret)}\n\n${esc(state.pending2faSetup.otpauthUrl)}</pre>
                <div class="form-group"><label>Verify 6-digit Code</label><input id="enable2faCode" maxlength="6" placeholder="123456" /></div>
                <button class="btn btn-success btn-sm" onclick="enableAdmin2fa()">Verify &amp; Enable 2FA</button>
              </div>
            ` : ''}
          ` : `
            <div class="form-group"><label>Current Password</label><input id="disable2faPass" type="password" /></div>
            <button class="btn btn-danger btn-sm" onclick="disableAdmin2fa()">Disable 2FA</button>
          `}
        </div>

        <div class="card">
          <h3>Change Admin Password</h3>
          <div class="form-group"><label>Current Password</label><input id="admCurrPass" type="password" /></div>
          <div class="form-group"><label>New Password (min 8 chars)</label><input id="admNewPass" type="password" /></div>
          <button class="btn btn-primary btn-sm" onclick="changeAdminPassword()">Update Password</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3>Security Audit Logs (Latest 30)</h3>
          <div class="table-wrap"><table><thead><tr><th>Action</th><th>Resource</th><th>IP</th><th>Severity</th><th>Time</th></tr></thead><tbody>
            ${auditRes.auditLogs.slice(0, 30).map((a) => `<tr><td><strong>${esc(a.action)}</strong></td><td class="mono">${esc(a.resource_type)}</td><td class="mono">${esc(a.ip_address || '-')}</td><td>${esc(a.severity)}</td><td>${new Date(a.created_at).toLocaleString()}</td></tr>`).join('')}
          </tbody></table></div>
        </div>
        <div class="card">
          <h3>Master API Logs (Latest 30)</h3>
          <div class="table-wrap"><table><thead><tr><th>Endpoint</th><th>Client</th><th>Status</th><th>Latency</th></tr></thead><tbody>
            ${apiLogsRes.apiLogs.slice(0, 30).map((l) => `<tr><td class="mono">${esc(l.http_method)} ${esc(l.endpoint)}</td><td>${esc(l.client_name || l.client_id || '-')}</td><td>${l.status_code}</td><td>${l.latency_ms}ms</td></tr>`).join('') || '<tr><td colspan="4">No API logs.</td></tr>'}
          </tbody></table></div>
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
          ${tabs.map(([id, label]) => `<button class="admin-tab ${tab === id ? 'active' : ''}" onclick="setAdminTab('${id}')">${label}</button>`).join('')}
        </div>
        ${tabBody}
      </div>
    </section>
  `;
};
