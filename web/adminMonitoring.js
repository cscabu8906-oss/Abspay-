// ABSPAY Admin Panel: User Data Management & Read-Only Database Monitoring Renderers
// Loaded before admin.js and app.js; uses esc(), inr(), state.

(function () {
  function fmtBytes(bytes) {
    const n = Number(bytes || 0);
    if (n <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const idx = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return `${(n / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
  }

  function statusPill(status) {
    const s = String(status || '').toLowerCase();
    const cls = ['success', 'active', 'connected', 'healthy', 'verified', 'processed', 'settled', 'approved'].includes(s)
      ? 'success'
      : ['failed', 'suspended', 'revoked', 'disconnected', 'rejected', 'attention_needed', 'critical'].includes(s)
        ? 'failed'
        : 'pending';
    return `<span class="pill pill-${cls}">${esc(status || '-')}</span>`;
  }

  window.renderUserDataManagementTab = function renderUserDataManagementTab({ userDataListRes, servicesRes, can }) {
    const users = userDataListRes?.customers || [];
    const total = Number(userDataListRes?.total ?? users.length);
    const page = Number(userDataListRes?.page || 1);
    const totalPages = Number(userDataListRes?.totalPages || 1);
    const canExport = can('admin.wallet.view');

    let detailHtml = '';
    if (state.selectedAdminUserReport) {
      const rep = state.selectedAdminUserReport;
      const u = rep.userInfo || {};
      const pp = rep.partnerProfiles || {};
      const cr = rep.commissionReport || { summary: {}, payouts: [], userOverrides: [], roleRules: [] };
      const la = rep.loginActivity || { devices: [], sessions: [], securityLogs: [] };
      const subTab = state.adminUserDataSubTab || 'profile';

      const subTabs = [
        ['profile', 'Profile & Status'],
        ['wallet', `Wallet & Ledger (${(rep.walletLedger || []).length})`],
        ['recharges', `Recharge History (${(rep.rechargeHistory || []).length})`],
        ['bills', `Electricity & Bills (${(rep.billPaymentHistory || []).length})`],
        ['commissions', `Commissions (${(cr.payouts || []).length})`],
        ['refunds', `Refunds & Settlements (${(rep.refunds || []).length + (rep.settlements || []).length})`],
        ['reports', 'Daily / Weekly / Monthly'],
        ['security', `Login & Security Logs (${(la.sessions || []).length + (la.securityLogs || []).length})`]
      ];

      let subBody = '';
      if (subTab === 'profile') {
        subBody = `
          <div class="grid-2">
            <div class="card" style="box-shadow:none;">
              <h4>Complete User Profile</h4>
              <table>
                <tbody>
                  <tr><th>User ID</th><td class="mono">${esc(u.id)}</td></tr>
                  <tr><th>Full Name</th><td><strong>${esc(u.full_name || '-')}</strong></td></tr>
                  <tr><th>Mobile Number</th><td class="mono">${esc(u.mobile || '-')}</td></tr>
                  <tr><th>Email ID</th><td>${esc(u.email || '-')}</td></tr>
                  <tr><th>Role</th><td><span class="pill pill-pending">${esc(u.role)}</span></td></tr>
                  <tr><th>Account Status</th><td>${statusPill(rep.accountStatus)} ${u.suspicious_flag ? '<span class="pill pill-failed">Suspicious</span>' : ''}</td></tr>
                  <tr><th>Registration Date</th><td>${u.created_at ? new Date(u.created_at).toLocaleString() : '-'}</td></tr>
                  <tr><th>Last Login</th><td>${u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}</td></tr>
                  <tr><th>KYC Status</th><td>${statusPill(u.kyc_status)} ${u.kyc_verified_at ? `<span class="stat-label">(${new Date(u.kyc_verified_at).toLocaleDateString()})</span>` : ''}</td></tr>
                  <tr><th>Daily / Per-Txn Limit</th><td>${inr(u.daily_txn_limit_paise)} / ${inr(u.per_txn_limit_paise)}</td></tr>
                  <tr><th>2FA / Failed Logins</th><td>${u.totp_enabled ? '2FA Enabled' : '2FA Off'} | Failed attempts: ${Number(u.failed_login_attempts || 0)}</td></tr>
                </tbody>
              </table>
            </div>

            <div class="card" style="box-shadow:none;">
              <h4>Partner, B2B &amp; API Profile</h4>
              ${pp.retailer ? `<div class="alert-banner"><strong>Retailer:</strong> ${esc(pp.retailer.shop_name)} (${esc(pp.retailer.city || '-')}) — Status: ${esc(pp.retailer.status)}</div>` : ''}
              ${pp.distributor ? `<div class="alert-banner"><strong>Distributor:</strong> Territory ${esc(pp.distributor.territory)} — Max Retailers: ${pp.distributor.max_retailers} — Status: ${esc(pp.distributor.status)}</div>` : ''}
              ${(pp.companies || []).length ? `
                <div style="margin-bottom:12px;">
                  <strong>Registered Companies (${pp.companies.length})</strong>
                  <div class="table-wrap"><table><thead><tr><th>Company</th><th>GSTIN</th><th>Status</th></tr></thead><tbody>
                    ${pp.companies.map((c) => `<tr><td>${esc(c.company_name)}</td><td class="mono">${esc(c.gstin || '-')}</td><td>${statusPill(c.approval_status)}</td></tr>`).join('')}
                  </tbody></table></div>
                </div>
              ` : '<p class="stat-label">No B2B company profile linked.</p>'}
              ${(pp.apiClients || []).length ? `
                <div style="margin-bottom:12px;">
                  <strong>API Clients (${pp.apiClients.length})</strong>
                  <div class="table-wrap"><table><thead><tr><th>Client</th><th>Client ID</th><th>Mode</th><th>Status</th></tr></thead><tbody>
                    ${pp.apiClients.map((ac) => `<tr><td>${esc(ac.client_name)}</td><td class="mono">${esc(ac.client_id)}</td><td>${ac.live_enabled ? 'Live' : 'Sandbox'}</td><td>${statusPill(ac.status)}</td></tr>`).join('')}
                  </tbody></table></div>
                </div>
              ` : ''}
              ${can('admin.users.manage') ? `
                <hr style="border:none;border-top:1px solid var(--border);margin:12px 0;" />
                <h4>Authorized Service &amp; Commission Override</h4>
                <div class="filter-bar">
                  <div class="form-group"><label>Service</label><select id="usrSvcCode">${servicesRes.services.map((s) => `<option value="${esc(s.service_code)}">${esc(s.display_name)}</option>`).join('')}</select></div>
                  <div class="form-group"><label>Access</label><select id="usrSvcAllow"><option value="true">Enabled</option><option value="false">Disabled</option></select></div>
                  <button class="btn btn-primary btn-sm" onclick="saveUserServiceOverride('${esc(u.id)}')">Save</button>
                </div>
                <div class="filter-bar">
                  <div class="form-group"><label>Service</label><input id="usrCommSvc" value="mobile_prepaid" /></div>
                  <div class="form-group"><label>Mode</label><select id="usrCommMode"><option value="percent">%</option><option value="flat">Flat ₹</option></select></div>
                  <div class="form-group"><label>Rate</label><input id="usrCommRate" type="number" step="0.01" placeholder="2.5" /></div>
                  <button class="btn btn-primary btn-sm" onclick="saveUserCommissionOverride('${esc(u.id)}')">Set Override</button>
                </div>
              ` : ''}
            </div>
          </div>
        `;
      } else if (subTab === 'wallet') {
        subBody = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
            <div><strong>Wallet Ledger</strong> — Balance: <strong>${inr(rep.walletCurrentBalancePaise)}</strong> | Credit: ${inr(rep.totalWalletCreditPaise)} | Debit: ${inr(rep.totalWalletDebitPaise)}</div>
            ${canExport ? `
              <div style="display:flex;gap:8px;">
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','ledger','csv')">Export Ledger CSV</button>
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','ledger','pdf')">Export Ledger PDF</button>
              </div>
            ` : ''}
          </div>
          <div class="table-wrap" style="max-height:380px;">
            <table>
              <thead><tr><th>Date &amp; Time</th><th>Ref No</th><th>Category</th><th>Credit</th><th>Debit</th><th>Open &rarr; Close</th><th>Status</th><th>Narration</th></tr></thead>
              <tbody>
                ${(rep.walletLedger || []).map((l) => `
                  <tr>
                    <td>${new Date(l.created_at).toLocaleString()}</td>
                    <td class="mono">${esc(l.ref_no)}</td>
                    <td>${esc(l.ledger_category)}</td>
                    <td style="color:var(--success);font-weight:700;">${l.entry_type === 'credit' ? inr(l.amount_paise) : '-'}</td>
                    <td style="color:var(--danger);font-weight:700;">${l.entry_type === 'debit' ? inr(l.amount_paise) : '-'}</td>
                    <td class="mono">${inr(l.balance_before_paise)} &rarr; ${inr(l.balance_after_paise)}</td>
                    <td>${statusPill(l.status)}</td>
                    <td>${esc(l.narration)}</td>
                  </tr>
                `).join('') || '<tr><td colspan="8">No wallet ledger entries found.</td></tr>'}
              </tbody>
            </table>
          </div>
        `;
      } else if (subTab === 'recharges') {
        subBody = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
            <div><strong>Recharge History</strong> (${rep.successfulRechargeCount}/${rep.totalRechargeCount} success | Volume: ${inr(rep.totalRechargeAmountPaise)})</div>
            ${canExport ? `
              <div style="display:flex;gap:8px;">
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','recharges','csv')">Export CSV</button>
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','recharges','pdf')">Export PDF</button>
              </div>
            ` : ''}
          </div>
          <div class="table-wrap" style="max-height:380px;">
            <table>
              <thead><tr><th>Date &amp; Time</th><th>Ref ID</th><th>Type</th><th>Operator</th><th>Subscriber No</th><th>Amount</th><th>Comm</th><th>Status</th><th>Operator Ref</th></tr></thead>
              <tbody>
                ${(rep.rechargeHistory || []).map((r) => `
                  <tr>
                    <td>${new Date(r.created_at).toLocaleString()}</td>
                    <td class="mono">${esc(r.reference_id)}</td>
                    <td>${esc(r.recharge_service_type || r.txn_type)}</td>
                    <td>${esc(r.operator_code || '-')}</td>
                    <td class="mono">${esc(r.subscriber_number || '-')}</td>
                    <td>${inr(r.amount_paise)}</td>
                    <td>${inr(r.commission_paise)}</td>
                    <td>${statusPill(r.status)}</td>
                    <td class="mono">${esc(r.operator_ref || r.provider_order_id || '-')}</td>
                  </tr>
                `).join('') || '<tr><td colspan="9">No recharge records found.</td></tr>'}
              </tbody>
            </table>
          </div>
        `;
      } else if (subTab === 'bills') {
        subBody = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
            <div><strong>Electricity &amp; Other Bill Payments</strong> (${rep.successfulBillPaymentCount}/${rep.totalBillPaymentCount} success | Volume: ${inr(rep.totalBillPaymentAmountPaise)})</div>
            ${canExport ? `
              <div style="display:flex;gap:8px;">
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','bills','csv')">Export CSV</button>
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','bills','pdf')">Export PDF</button>
              </div>
            ` : ''}
          </div>
          <div class="table-wrap" style="max-height:380px;">
            <table>
              <thead><tr><th>Date &amp; Time</th><th>Ref ID</th><th>Category</th><th>Biller</th><th>Consumer No</th><th>Amount</th><th>Comm</th><th>Status</th><th>BBPS Ref</th></tr></thead>
              <tbody>
                ${(rep.billPaymentHistory || []).map((b) => `
                  <tr>
                    <td>${new Date(b.created_at).toLocaleString()}</td>
                    <td class="mono">${esc(b.reference_id)}</td>
                    <td>${esc(b.bill_category || '-')}</td>
                    <td>${esc(b.biller_name || b.biller_id || '-')}</td>
                    <td class="mono">${esc(b.consumer_number || '-')}</td>
                    <td>${inr(b.amount_paise)}</td>
                    <td>${inr(b.commission_paise)}</td>
                    <td>${statusPill(b.status)}</td>
                    <td class="mono">${esc(b.bbps_ref_id || b.operator_ref || '-')}</td>
                  </tr>
                `).join('') || '<tr><td colspan="9">No electricity or utility bill payments found.</td></tr>'}
              </tbody>
            </table>
          </div>
        `;
      } else if (subTab === 'commissions') {
        const cs = cr.summary || {};
        subBody = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <div><strong>Commission Report</strong> — Today: <strong>${inr(cs.todayPaise)}</strong> | Week: <strong>${inr(cs.weekPaise)}</strong> | Month: <strong>${inr(cs.monthPaise)}</strong> | Lifetime: <strong>${inr(cs.lifetimePaise)}</strong></div>
            ${canExport ? `
              <div style="display:flex;gap:8px;">
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','commissions','csv')">Export CSV</button>
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','commissions','pdf')">Export PDF</button>
              </div>
            ` : ''}
          </div>
          <div class="grid-2">
            <div>
              <h4>Commission Payouts (${(cr.payouts || []).length})</h4>
              <div class="table-wrap" style="max-height:320px;">
                <table>
                  <thead><tr><th>Date</th><th>Comm Ref</th><th>Source Txn</th><th>Service / Op</th><th>Mode / Rate</th><th>Earned</th></tr></thead>
                  <tbody>
                    ${(cr.payouts || []).map((c) => `
                      <tr>
                        <td>${new Date(c.created_at).toLocaleString()}</td>
                        <td class="mono">${esc(c.reference_id)}</td>
                        <td class="mono">${esc(c.txn_reference_id || '-')}</td>
                        <td>${esc(c.service_type)} / ${esc(c.operator_code)}</td>
                        <td>${esc(c.commission_mode)} (${esc(c.rate_value)})</td>
                        <td style="color:var(--success);font-weight:700;">+${inr(c.commission_paise)}</td>
                      </tr>
                    `).join('') || '<tr><td colspan="6">No commissions earned yet.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4>Active Role Rules &amp; User Overrides</h4>
              <div class="table-wrap" style="max-height:320px;">
                <table>
                  <thead><tr><th>Type</th><th>Service</th><th>Operator</th><th>Mode</th><th>Rate</th></tr></thead>
                  <tbody>
                    ${(cr.userOverrides || []).map((o) => `<tr><td><strong>User Override</strong></td><td>${esc(o.service_type)}</td><td>${esc(o.operator_code)}</td><td>${esc(o.commission_mode)}</td><td><strong>${esc(o.rate_value)}</strong></td></tr>`).join('')}
                    ${(cr.roleRules || []).map((r) => `<tr><td>Role (${esc(r.target_role)})</td><td>${esc(r.service_type)}</td><td>${esc(r.operator_code)}</td><td>${esc(r.commission_mode)}</td><td>${esc(r.rate_value)}</td></tr>`).join('') || '<tr><td colspan="5">No commission rules matched.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        `;
      } else if (subTab === 'refunds') {
        subBody = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <div><strong>Refunds &amp; Settlements</strong> — Processed Refunds: <strong>${inr(rep.totalRefundAmountPaise)}</strong> (${rep.totalRefundCount}) | Settled: <strong>${inr(rep.totalSettledAmountPaise)}</strong> (${rep.totalSettlementCount})</div>
            ${canExport ? `
              <div style="display:flex;gap:8px;">
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','refunds_settlements','csv')">Export CSV</button>
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','refunds_settlements','pdf')">Export PDF</button>
              </div>
            ` : ''}
          </div>
          <div class="grid-2">
            <div>
              <h4>Refunds (${(rep.refunds || []).length})</h4>
              <div class="table-wrap" style="max-height:320px;">
                <table>
                  <thead><tr><th>Date</th><th>Txn Ref</th><th>Amount</th><th>Status</th><th>Reason</th></tr></thead>
                  <tbody>
                    ${(rep.refunds || []).map((r) => `
                      <tr>
                        <td>${new Date(r.created_at).toLocaleString()}</td>
                        <td class="mono">${esc(r.txn_reference_id || r.original_transaction_id)}</td>
                        <td>${inr(r.amount_paise)}</td>
                        <td>${statusPill(r.status)}</td>
                        <td>${esc(r.reason)}</td>
                      </tr>
                    `).join('') || '<tr><td colspan="5">No refunds recorded.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4>Bank Settlements (${(rep.settlements || []).length})</h4>
              <div class="table-wrap" style="max-height:320px;">
                <table>
                  <thead><tr><th>Date</th><th>Mode / Bank</th><th>Amount</th><th>UTR</th><th>Status</th></tr></thead>
                  <tbody>
                    ${(rep.settlements || []).map((s) => `
                      <tr>
                        <td>${new Date(s.created_at).toLocaleString()}</td>
                        <td class="mono">${esc(s.settlement_mode)} • ${esc(s.bank_account_masked)} (${esc(s.ifsc_code)})</td>
                        <td>${inr(s.amount_paise)}</td>
                        <td class="mono">${esc(s.utr_number || '-')}</td>
                        <td>${statusPill(s.status)}</td>
                      </tr>
                    `).join('') || '<tr><td colspan="5">No settlements recorded.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        `;
      } else if (subTab === 'reports') {
        const renderPeriodCard = (title, secKey, rows, isWeekly = false) => `
          <div class="card" style="box-shadow:none;margin-bottom:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
              <h4>${title}</h4>
              ${canExport ? `
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','${secKey}','csv')">CSV</button>
                  <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','${secKey}','pdf')">PDF</button>
                </div>
              ` : ''}
            </div>
            <div class="table-wrap" style="max-height:240px;">
              <table>
                <thead><tr><th>Period</th><th>Success / Total</th><th>Recharge Vol</th><th>Bill Vol</th><th>Total Volume</th><th>Commission</th></tr></thead>
                <tbody>
                  ${(rows || []).map((r) => `
                    <tr>
                      <td class="mono">${esc(isWeekly && r.week_start ? `${r.period} (${r.week_start})` : r.period)}</td>
                      <td>${r.success_count} / ${r.txn_count}</td>
                      <td>${inr(r.recharge_volume_paise)}</td>
                      <td>${inr(r.bill_volume_paise)}</td>
                      <td><strong>${inr(r.volume_paise)}</strong></td>
                      <td>${inr(r.commission_paise)}</td>
                    </tr>
                  `).join('') || '<tr><td colspan="6">No records in this period.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        `;
        subBody = `
          ${renderPeriodCard('Daily Business Report (Last 31 Days)', 'daily', rep.dailyBusinessReport)}
          ${renderPeriodCard('Weekly Business Report (Last 26 Weeks)', 'weekly', rep.weeklyBusinessReport, true)}
          ${renderPeriodCard('Monthly Business Report (Last 12 Months)', 'monthly', rep.monthlyBusinessReport)}
        `;
      } else if (subTab === 'security') {
        subBody = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <div><strong>Login Activity &amp; Security Logs</strong> — Devices: ${(la.devices || []).length} | Sessions: ${(la.sessions || []).length} | Security Events: ${(la.securityLogs || []).length}</div>
            ${canExport ? `
              <div style="display:flex;gap:8px;">
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','security','csv')">Export CSV</button>
                <button class="btn btn-outline btn-sm" onclick="exportUserSectionReport('${esc(u.id)}','security','pdf')">Export PDF</button>
              </div>
            ` : ''}
          </div>
          <div class="grid-2" style="margin-bottom:14px;">
            <div>
              <h4>Registered Devices (${(la.devices || []).length})</h4>
              <div class="table-wrap" style="max-height:240px;">
                <table>
                  <thead><tr><th>Device</th><th>Platform</th><th>Last IP</th><th>Status</th><th>Last Active</th></tr></thead>
                  <tbody>
                    ${(la.devices || []).map((d) => `
                      <tr>
                        <td><strong>${esc(d.device_name)}</strong><div class="mono stat-label">${esc(d.device_id)}</div></td>
                        <td>${esc(d.platform)} ${esc(d.os_version || '')}</td>
                        <td class="mono">${esc(d.last_ip || '-')}</td>
                        <td>${statusPill(d.is_revoked ? 'revoked' : 'active')}</td>
                        <td>${new Date(d.last_active_at).toLocaleString()}</td>
                      </tr>
                    `).join('') || '<tr><td colspan="5">No registered devices.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4>Login Sessions (${(la.sessions || []).length})</h4>
              <div class="table-wrap" style="max-height:240px;">
                <table>
                  <thead><tr><th>Platform / Device</th><th>IP Address</th><th>Status</th><th>Last Used</th></tr></thead>
                  <tbody>
                    ${(la.sessions || []).map((s) => `
                      <tr>
                        <td><strong>${esc(s.platform)}</strong> — ${esc(s.device_name || s.device_id || '-')}</td>
                        <td class="mono">${esc(s.ip_address || '-')}</td>
                        <td>${statusPill(s.revoked_at ? 'revoked' : 'active')}${s.revoke_reason ? `<div class="stat-label">${esc(s.revoke_reason)}</div>` : ''}</td>
                        <td>${new Date(s.last_used_at || s.created_at).toLocaleString()}</td>
                      </tr>
                    `).join('') || '<tr><td colspan="4">No session logs recorded.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <h4>Security Audit Logs (${(la.securityLogs || []).length})</h4>
          <div class="table-wrap" style="max-height:260px;">
            <table>
              <thead><tr><th>Time</th><th>Action</th><th>Resource</th><th>IP Address</th><th>Severity</th></tr></thead>
              <tbody>
                ${(la.securityLogs || []).map((l) => `
                  <tr>
                    <td>${new Date(l.created_at).toLocaleString()}</td>
                    <td><strong>${esc(l.action)}</strong></td>
                    <td class="mono">${esc(l.resource_type)}</td>
                    <td class="mono">${esc(l.ip_address || '-')}</td>
                    <td>${statusPill(l.severity)}</td>
                  </tr>
                `).join('') || '<tr><td colspan="5">No security audit logs for this user.</td></tr>'}
              </tbody>
            </table>
          </div>
        `;
      }

      detailHtml = `
        <div class="card" style="margin-bottom:20px;border:2px solid var(--electric);">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
            <div>
              <span class="badge" style="background:#e8f0ff;color:var(--royal);border-color:#bfdbfe;margin-bottom:4px;">User Data Inspector • Live PostgreSQL</span>
              <h3>${esc(u.full_name || 'ABSPAY User')} <span class="mono stat-label">(${esc(u.id)})</span></h3>
              <div class="stat-label">Mobile: <strong>${esc(u.mobile || '-')}</strong> | Email: <strong>${esc(u.email || '-')}</strong> | Registered: <strong>${u.created_at ? new Date(u.created_at).toLocaleString() : '-'}</strong></div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              ${statusPill(rep.accountStatus)}
              ${statusPill(u.kyc_status)}
              <button class="btn btn-danger btn-sm" onclick="closeUserFinancialReport()">Close Inspector</button>
            </div>
          </div>

          <div class="filter-bar" style="margin-top:14px;">
            <div class="form-group"><label>Filter From Date</label><input id="udFrom" type="date" value="${esc(state.adminUserDataFrom || '')}" /></div>
            <div class="form-group"><label>Filter To Date</label><input id="udTo" type="date" value="${esc(state.adminUserDataTo || '')}" /></div>
            <button class="btn btn-primary btn-sm" onclick="applyUserReportDateFilter('${esc(u.id)}')">Apply Date Range</button>
          </div>

          <div class="grid-4" style="margin:14px 0;">
            <div class="card"><div class="stat-label">Wallet Balance</div><div class="stat-value">${inr(rep.walletCurrentBalancePaise)}</div><div class="stat-label">Cr: ${inr(rep.totalWalletCreditPaise)} | Dr: ${inr(rep.totalWalletDebitPaise)}</div></div>
            <div class="card"><div class="stat-label">Recharges (Succ/Tot)</div><div class="stat-value">${rep.successfulRechargeCount} / ${rep.totalRechargeCount}</div><div class="stat-label">Vol: ${inr(rep.totalRechargeAmountPaise)}</div></div>
            <div class="card"><div class="stat-label">Electricity &amp; Bills</div><div class="stat-value">${rep.successfulBillPaymentCount} / ${rep.totalBillPaymentCount}</div><div class="stat-label">Vol: ${inr(rep.totalBillPaymentAmountPaise)}</div></div>
            <div class="card"><div class="stat-label">Commission &amp; Refunds</div><div class="stat-value">${inr(rep.totalCommissionEarnedPaise)}</div><div class="stat-label">Refunds: ${inr(rep.totalRefundAmountPaise)} | Settled: ${inr(rep.totalSettledAmountPaise)}</div></div>
          </div>

          <div class="admin-tabs" style="margin-bottom:14px;">
            ${subTabs.map(([id, label]) => `<button class="admin-tab ${subTab === id ? 'active' : ''}" onclick="setUserDataSubTab('${id}')">${label}</button>`).join('')}
          </div>
          ${subBody}
        </div>
      `;
    }

    return `
      ${detailHtml}
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
          <div>
            <h3>User Data Management — Registered Users Directory</h3>
            <div class="stat-label">Live Hostinger VPS PostgreSQL records (${total} total users matched)</div>
          </div>
          <div class="stat-label">Page ${page} of ${totalPages}</div>
        </div>

        <div class="filter-bar">
          <div class="form-group" style="min-width:240px;flex:1;"><label>Search Name, Mobile, Email or User ID</label><input id="udSearchQ" value="${esc(state.adminUserDataQ || '')}" placeholder="Name, 10-digit mobile, email, or UUID" /></div>
          <div class="form-group"><label>Role</label>
            <select id="udFilterRole">
              <option value="">All Roles</option>
              ${['customer', 'retailer', 'distributor', 'company', 'company_admin', 'support_manager', 'finance_manager', 'api_manager', 'admin', 'super_admin'].map((r) => `<option value="${r}" ${state.adminUserDataRole === r ? 'selected' : ''}>${r}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Account Status</label>
            <select id="udFilterStatus">
              <option value="">All</option>
              <option value="true" ${state.adminUserDataStatus === 'true' ? 'selected' : ''}>Active</option>
              <option value="false" ${state.adminUserDataStatus === 'false' ? 'selected' : ''}>Suspended</option>
            </select>
          </div>
          <div class="form-group"><label>KYC</label>
            <select id="udFilterKyc">
              <option value="">All KYC</option>
              ${['pending', 'submitted', 'verified', 'rejected'].map((k) => `<option value="${k}" ${state.adminUserDataKyc === k ? 'selected' : ''}>${k}</option>`).join('')}
            </select>
          </div>
          <button class="btn btn-primary btn-sm" onclick="applyUserDataFilters()">Search</button>
          <button class="btn btn-outline btn-sm" onclick="resetUserDataFilters()">Reset</button>
        </div>

        <div class="table-wrap">
          <table>
            <thead><tr><th>User &amp; ID</th><th>Contact</th><th>Role / KYC</th><th>Wallet Balance</th><th>Txns / Vol</th><th>Status</th><th>Registered</th><th>Inspect</th></tr></thead>
            <tbody>
              ${users.map((u) => `
                <tr>
                  <td><strong>${esc(u.full_name || 'User')}</strong><div class="mono stat-label">${esc(u.id)}</div></td>
                  <td><div>${esc(u.mobile || '-')}</div><div class="stat-label">${esc(u.email || '-')}</div></td>
                  <td><div>${esc(u.role)}</div><div>${statusPill(u.kyc_status)}</div></td>
                  <td><strong>${inr(u.wallet_balance_paise)}</strong></td>
                  <td><div>${u.successful_txns || 0} / ${u.total_txns || 0}</div><div class="stat-label">${inr(u.total_volume_paise)}</div></td>
                  <td>${statusPill(u.is_active ? 'active' : 'suspended')}</td>
                  <td>${u.created_at ? new Date(u.created_at).toLocaleDateString() : '-'}</td>
                  <td><button class="btn btn-primary btn-sm" onclick="inspectUserData('${esc(u.id)}')">View Full Data</button></td>
                </tr>
              `).join('') || '<tr><td colspan="8">No registered users matched your search criteria.</td></tr>'}
            </tbody>
          </table>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
          <button class="btn btn-outline btn-sm" ${page <= 1 ? 'disabled' : ''} onclick="changeUserDataPage(-1)">Prev Page</button>
          <span class="stat-label" style="align-self:center;">Page ${page} / ${totalPages}</span>
          <button class="btn btn-outline btn-sm" ${page >= totalPages ? 'disabled' : ''} onclick="changeUserDataPage(1)">Next Page</button>
        </div>
      </div>
    `;
  };

  window.renderDatabaseMonitoringTab = function renderDatabaseMonitoringTab(dbMon) {
    if (!dbMon || dbMon.error) {
      return `
        <div class="card">
          <span class="badge" style="background:#fee2e2;color:#991b1b;border-color:#fecaca;">Read-Only PostgreSQL Monitor</span>
          <h3>Database Monitoring Unavailable</h3>
          <p class="stat-label">${esc(dbMon?.error || 'Could not retrieve database telemetry.')}</p>
        </div>
      `;
    }

    const conn = dbMon.connection || {};
    const totals = dbMon.totals || {};
    const storage = dbMon.storage || {};
    const backup = dbMon.backup || {};
    const health = dbMon.health || {};
    const latestBackup = backup.latest;

    return `
      <div class="alert-banner">
        <strong>Read-Only Database Monitoring Mode:</strong> Connected directly to Hostinger VPS PostgreSQL (${esc(conn.databaseName || 'postgresql')}). All queries are strictly read-only diagnostics; financial mutations require authorized business workflows.
      </div>

      <div class="grid-3" style="margin-bottom:20px;">
        <div class="card">
          <div class="stat-label">Database Connection Status</div>
          <div style="margin:6px 0;">${statusPill(conn.status)} <strong style="margin-left:6px;">${Number(conn.latencyMs || 0)} ms</strong></div>
          <div class="stat-label">${esc(conn.pgVersion || 'PostgreSQL')}</div>
          <div class="stat-label">Pool Total: ${conn.pool?.totalCount ?? 0} | Idle: ${conn.pool?.idleCount ?? 0} | Waiting: ${conn.pool?.waitingCount ?? 0}</div>
        </div>

        <div class="card">
          <div class="stat-label">Database Health</div>
          <div style="margin:6px 0;">${statusPill(health.status)} <strong style="margin-left:6px;">Cache Hit: ${health.cacheHitRatioPercent ?? '-'}%</strong></div>
          <div class="stat-label">Active: ${health.activeConnections ?? 0} | Idle: ${health.idleConnections ?? 0} | Idle-in-Txn: ${health.idleInTransactionConnections ?? 0}</div>
          <div class="stat-label">Deadlocks: ${health.deadlocks ?? 0} | Dead Tuples: ${health.totalDeadTuples ?? 0}</div>
        </div>

        <div class="card">
          <div class="stat-label">Latest Backup Status (${backup.retentionDaysPolicy || 30}-Day Policy)</div>
          <div style="margin:6px 0;">${statusPill(backup.status)} ${latestBackup ? `<strong style="margin-left:6px;">${fmtBytes(latestBackup.size_bytes)}</strong>` : ''}</div>
          ${latestBackup ? `
            <div class="mono stat-label">${esc(latestBackup.file_name)}</div>
            <div class="stat-label">Completed: ${new Date(latestBackup.completed_at || latestBackup.created_at).toLocaleString()} | Verified: ${latestBackup.verified_restore_check ? 'Yes' : 'No'}</div>
          ` : '<div class="stat-label">No backup execution logged in database_backups yet. Run deploy/backup-postgres.sh on VPS cron.</div>'}
        </div>
      </div>

      <div class="grid-4" style="margin-bottom:20px;">
        <div class="card"><div class="stat-label">Total Registered Users</div><div class="stat-value">${totals.totalRegisteredUsers || 0}</div><div class="stat-label">Active: ${totals.activeUsers || 0} | Blocked: ${totals.blockedUsers || 0}</div></div>
        <div class="card"><div class="stat-label">Total Transactions</div><div class="stat-value">${totals.totalTransactions || 0}</div><div class="stat-label">Success: ${totals.successfulTransactions || 0} | Pend: ${totals.pendingTransactions || 0} | Fail: ${totals.failedTransactions || 0}</div></div>
        <div class="card"><div class="stat-label">Database Storage Usage</div><div class="stat-value">${esc(storage.databaseSizePretty || '0 B')}</div><div class="stat-label">${fmtBytes(storage.databaseSizeBytes)}</div></div>
        <div class="card"><div class="stat-label">Ledger &amp; Audit Records</div><div class="stat-value">${totals.totalWalletLedgerRows || 0}</div><div class="stat-label">Audit Logs: ${totals.totalAuditLogs || 0} | Migrations: ${health.appliedMigrationsCount || 0}</div></div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3>Table Storage &amp; Row Metrics (Live pg_stat_user_tables)</h3>
          <div class="table-wrap" style="max-height:360px;">
            <table>
              <thead><tr><th>Table</th><th>Live Rows</th><th>Dead Rows</th><th>Total Size</th><th>Index Size</th></tr></thead>
              <tbody>
                ${(storage.tables || []).map((t) => `
                  <tr>
                    <td class="mono"><strong>${esc(t.tableName)}</strong></td>
                    <td>${t.liveRows}</td>
                    <td>${t.deadRows}</td>
                    <td>${esc(t.totalSizePretty)}</td>
                    <td>${fmtBytes(t.indexSizeBytes)}</td>
                  </tr>
                `).join('') || '<tr><td colspan="5">No table storage stats available.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3>Backup History &amp; Schema Migrations</h3>
          <div class="table-wrap" style="max-height:200px;margin-bottom:14px;">
            <table>
              <thead><tr><th>Backup File</th><th>Type</th><th>Size</th><th>Status</th><th>Time</th></tr></thead>
              <tbody>
                ${(backup.history || []).map((b) => `
                  <tr>
                    <td class="mono">${esc(b.file_name)}</td>
                    <td>${esc(b.backup_type)}</td>
                    <td>${fmtBytes(b.size_bytes)}</td>
                    <td>${statusPill(b.status)}</td>
                    <td>${new Date(b.created_at).toLocaleString()}</td>
                  </tr>
                `).join('') || '<tr><td colspan="5">No backup runs recorded yet.</td></tr>'}
              </tbody>
            </table>
          </div>
          <h4>Applied Migrations (${(health.migrations || []).length})</h4>
          <div class="table-wrap" style="max-height:150px;">
            <table>
              <thead><tr><th>Version</th><th>Applied At</th></tr></thead>
              <tbody>
                ${(health.migrations || []).map((m) => `<tr><td class="mono">${esc(m.version)}</td><td>${new Date(m.applied_at).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="2">No migrations listed.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  };
})();
