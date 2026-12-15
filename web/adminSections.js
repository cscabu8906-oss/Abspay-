// ABSPAY Master Admin Modular Section Renderers
// Uses shared esc(), inr(), admStatusPill(), state.

(function () {
  window.renderSuperDistributorsTab = function renderSuperDistributorsTab({ superDistRes }) {
    const list = superDistRes?.superDistributors || [];
    const hier = state.selectedSuperDistHierarchy;
    return `
      ${hier ? `
        <div class="card" style="margin-bottom:18px;border:2px solid var(--electric);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
            <div>
              <span class="badge" style="background:var(--banner-bg);color:var(--royal);border-color:var(--banner-border);">Super Distributor Hierarchy &amp; Business Report</span>
              <h3>${esc(hier.superDistributor.business_name)} (${esc(hier.superDistributor.full_name)})</h3>
              <div class="stat-label">Region: ${esc(hier.superDistributor.region)} | Share: ${hier.superDistributor.commission_share_percent || 0}% | Wallet: <strong>${inr(hier.superDistributor.wallet_balance_paise)}</strong></div>
            </div>
            <button class="btn btn-outline btn-sm" onclick="closeSuperDistHierarchy()">Close</button>
          </div>
          <div class="grid-3" style="margin:14px 0;">
            <div class="card"><div class="stat-label">Downline Txns</div><div class="stat-value">${hier.businessSummary?.total_txns || 0}</div></div>
            <div class="card"><div class="stat-label">Downline Volume</div><div class="stat-value">${inr(hier.businessSummary?.volume_paise)}</div></div>
            <div class="card"><div class="stat-label">Commission / Profit</div><div class="stat-value">${inr(hier.businessSummary?.commission_paise)}</div></div>
          </div>
          <h4>Assigned Distributors (${(hier.distributors || []).length})</h4>
          <div class="table-wrap"><table><thead><tr><th>Business</th><th>Owner</th><th>Territory</th><th>Retailers</th><th>Wallet</th><th>Status</th></tr></thead><tbody>
            ${(hier.distributors || []).map((d) => `<tr><td>${esc(d.business_name)}</td><td>${esc(d.full_name)} (${esc(d.mobile || '-')})</td><td>${esc(d.territory)}</td><td>${d.retailer_count || 0}</td><td>${inr(d.wallet_balance_paise)}</td><td>${admStatusPill(d.status)}</td></tr>`).join('') || '<tr><td colspan="6">No distributors assigned yet.</td></tr>'}
          </tbody></table></div>
        </div>
      ` : ''}

      <div class="card" style="margin-bottom:18px;">
        <h3>Create / Onboard Super Distributor</h3>
        <div class="filter-bar">
          <div class="form-group"><label>Full Name</label><input id="sdName" placeholder="Full name" /></div>
          <div class="form-group"><label>Business Name</label><input id="sdBiz" placeholder="Enterprise Name" /></div>
          <div class="form-group"><label>Mobile</label><input id="sdMobile" placeholder="10-digit mobile" /></div>
          <div class="form-group"><label>Email</label><input id="sdEmail" type="email" placeholder="sd@domain.com" /></div>
          <div class="form-group"><label>Password</label><input id="sdPass" type="password" placeholder="Min 8 chars" /></div>
          <div class="form-group"><label>Region</label><input id="sdRegion" value="IN-EAST" /></div>
          <div class="form-group"><label>Share %</label><input id="sdShare" type="number" step="0.01" value="0.50" /></div>
          <button class="btn btn-primary btn-sm" onclick="createSuperDistributor()">Create Super Distributor</button>
        </div>
      </div>

      <div class="card">
        <h3>Super Distributors (${list.length})</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Business / Owner</th><th>Region / Tier</th><th>Distributors</th><th>Wallet / Volume</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${list.map((sd) => `
              <tr>
                <td><strong>${esc(sd.business_name)}</strong><div class="stat-label">${esc(sd.full_name)} • ${esc(sd.email || sd.mobile || '')}</div></td>
                <td>${esc(sd.region)}<div class="stat-label">${esc(sd.commission_tier)} (${sd.commission_share_percent || 0}%)</div></td>
                <td>${sd.distributor_count || 0} / ${sd.max_distributors}</td>
                <td>${inr(sd.wallet_balance_paise)}<div class="stat-label">Vol: ${inr(sd.own_volume_paise)}</div></td>
                <td>${admStatusPill(sd.status)}</td>
                <td style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button class="btn btn-outline btn-sm" onclick="viewSuperDistHierarchy('${esc(sd.id)}')">Hierarchy</button>
                  <button class="btn btn-outline btn-sm" onclick="inspectUserData('${esc(sd.user_id)}')">Ledger &amp; Txns</button>
                  ${sd.status !== 'active'
                    ? `<button class="btn btn-primary btn-sm" onclick="setSuperDistStatus('${esc(sd.id)}','active')">Activate</button>`
                    : `<button class="btn btn-danger btn-sm" onclick="setSuperDistStatus('${esc(sd.id)}','suspended')">Suspend</button>`}
                </td>
              </tr>
            `).join('') || '<tr><td colspan="6">No super distributors created yet.</td></tr>'}
          </tbody>
        </table></div>
      </div>
    `;
  };

  window.renderDistributorsTab = function renderDistributorsTab({ distRes, superDistRes }) {
    const dists = distRes?.distributors || [];
    const sds = superDistRes?.superDistributors || [];
    const rep = state.selectedDistReport;
    return `
      ${rep ? `
        <div class="card" style="margin-bottom:18px;border:2px solid var(--electric);">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div><h3>Distributor Report: ${esc(rep.distributor.business_name)}</h3><div class="stat-label">Parent Super Dist: ${esc(rep.distributor.super_distributor_name || 'Direct')} | Wallet: ${inr(rep.distributor.wallet_balance_paise)}</div></div>
            <button class="btn btn-outline btn-sm" onclick="closeDistReport()">Close</button>
          </div>
          <div class="grid-2" style="margin-top:12px;">
            <div class="table-wrap"><h4>Managed Retailers (${(rep.retailers || []).length})</h4><table><thead><tr><th>Shop</th><th>Owner</th><th>Wallet</th><th>Status</th></tr></thead><tbody>
              ${(rep.retailers || []).map((r) => `<tr><td>${esc(r.shop_name)}</td><td>${esc(r.full_name)}</td><td>${inr(r.wallet_balance_paise)}</td><td>${admStatusPill(r.status)}</td></tr>`).join('') || '<tr><td colspan="4">No retailers.</td></tr>'}
            </tbody></table></div>
            <div class="table-wrap"><h4>Recent Transactions (${(rep.transactions || []).length})</h4><table><thead><tr><th>Ref</th><th>Service</th><th>Amount</th><th>Status</th></tr></thead><tbody>
              ${(rep.transactions || []).slice(0, 15).map((t) => `<tr><td class="mono">${esc(t.reference_id)}</td><td>${esc(t.service_code)}</td><td>${inr(t.amount_paise)}</td><td>${admStatusPill(t.status)}</td></tr>`).join('') || '<tr><td colspan="4">No transactions.</td></tr>'}
            </tbody></table></div>
          </div>
        </div>
      ` : ''}

      <div class="card" style="margin-bottom:18px;">
        <h3>Create / Approve Distributor</h3>
        <div class="filter-bar">
          <div class="form-group"><label>Full Name</label><input id="distName" placeholder="Distributor Name" /></div>
          <div class="form-group"><label>Business Name</label><input id="distBiz" placeholder="Agency Name" /></div>
          <div class="form-group"><label>Mobile</label><input id="distMobile" placeholder="10-digit mobile" /></div>
          <div class="form-group"><label>Email</label><input id="distEmail" type="email" placeholder="dist@domain.com" /></div>
          <div class="form-group"><label>Password</label><input id="distPass" type="password" placeholder="Min 8 chars" /></div>
          <div class="form-group"><label>Territory</label><input id="distTerr" value="WB-KOL" /></div>
          <div class="form-group"><label>Super Distributor</label>
            <select id="distParentSd"><option value="">Direct (None)</option>${sds.map((s) => `<option value="${esc(s.id)}">${esc(s.business_name)}</option>`).join('')}</select>
          </div>
          <div class="form-group"><label>Share %</label><input id="distShare" type="number" step="0.01" value="0.25" /></div>
          <button class="btn btn-primary btn-sm" onclick="createDistributor()">Create Distributor</button>
        </div>
      </div>

      <div class="card">
        <h3>Distributors (${dists.length})</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Distributor</th><th>Super Distributor</th><th>Tier &amp; Share %</th><th>Retailers</th><th>Wallet</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${dists.map((d) => `
              <tr>
                <td><strong>${esc(d.business_name)}</strong><div class="stat-label">${esc(d.full_name)} • ${esc(d.territory)}</div></td>
                <td>
                  <select id="distSd_${esc(d.id)}" class="inline-input">
                    <option value="">Direct</option>
                    ${sds.map((s) => `<option value="${esc(s.id)}" ${d.super_distributor_id === s.id ? 'selected' : ''}>${esc(s.business_name)}</option>`).join('')}
                  </select>
                </td>
                <td>
                  <input id="distShare_${esc(d.id)}" class="inline-input" type="number" step="0.01" style="width:70px;" value="${Number(d.commission_share_percent || 0)}" />%
                </td>
                <td>${d.retailer_count || 0} / ${d.max_retailers}</td>
                <td>${inr(d.wallet_balance_paise)}</td>
                <td>
                  <select id="distStat_${esc(d.id)}" class="inline-input">
                    ${['active', 'pending', 'suspended'].map((st) => `<option value="${st}" ${d.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                  </select>
                </td>
                <td style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button class="btn btn-primary btn-sm" onclick="saveDistributor('${esc(d.id)}')">Save</button>
                  <button class="btn btn-outline btn-sm" onclick="viewDistributorReport('${esc(d.id)}')">Report</button>
                  <button class="btn btn-outline btn-sm" onclick="inspectUserData('${esc(d.user_id)}')">Wallet/KYC</button>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="7">No distributors registered.</td></tr>'}
          </tbody>
        </table></div>
      </div>
    `;
  };

  window.renderSubApiPartnersTab = function renderSubApiPartnersTab({ partnersRes }) {
    const partners = partnersRes?.partners || [];
    const logs = partnersRes?.webhookLogs || [];
    return `
      <div class="card" style="margin-bottom:18px;">
        <h3>Create Sub API Partner (One-Time Secret + HMAC Provisioning)</h3>
        <div class="filter-bar">
          <div class="form-group"><label>Owner Name</label><input id="sapName" placeholder="Partner Contact" /></div>
          <div class="form-group"><label>Partner / Brand Name</label><input id="sapBrand" placeholder="FinTech Co." /></div>
          <div class="form-group"><label>Email</label><input id="sapEmail" type="email" placeholder="api@partner.com" /></div>
          <div class="form-group"><label>Mobile</label><input id="sapMobile" placeholder="10-digit mobile" /></div>
          <div class="form-group"><label>Password</label><input id="sapPass" type="password" placeholder="Min 8 chars" /></div>
          <div class="form-group"><label>Webhook URL (HTTPS)</label><input id="sapWebhook" placeholder="https://partner.com/abspay-webhook" /></div>
          <div class="form-group"><label>IP Allowlist (comma)</label><input id="sapIps" placeholder="203.0.113.10" /></div>
          <div class="form-group"><label>Allowed Services (comma)</label><input id="sapSvcs" value="mobile_prepaid,dth,electricity" /></div>
          <div class="form-group"><label>Rate/min</label><input id="sapRate" type="number" value="120" /></div>
          <button class="btn btn-primary btn-sm" onclick="createSubApiPartner()">Create &amp; Issue Keys</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <h3>Sub API Partners (${partners.length})</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Partner</th><th>Client ID &amp; Preview</th><th>Volume / Wallet</th><th>Rate / Live</th><th>IPs &amp; Webhook</th><th>Actions</th></tr></thead>
          <tbody>
            ${partners.map((p) => `
              <tr>
                <td><strong>${esc(p.partner_name)}</strong><div class="stat-label">${esc(p.full_name)} • ${esc(p.email || '')}</div></td>
                <td class="mono">${esc(p.client_id || '-')}<div class="stat-label">Key: ${esc(p.api_key_preview || 'masked')}</div></td>
                <td>${p.total_api_txns || 0} txns (${inr(p.api_volume_paise)})<div class="stat-label">Bal: ${inr(p.wallet_balance_paise)}</div></td>
                <td>
                  <input id="sapRate_${esc(p.id)}" class="inline-input" type="number" style="width:65px;" value="${p.rate_limit_per_min || 60}" />/m
                  <select id="sapLive_${esc(p.id)}" class="inline-input">
                    <option value="true" ${p.live_enabled ? 'selected' : ''}>Live ON</option>
                    <option value="false" ${!p.live_enabled ? 'selected' : ''}>Sandbox Only</option>
                  </select>
                </td>
                <td>
                  <input id="sapIp_${esc(p.id)}" class="inline-input" style="width:140px;" value="${esc((p.ip_whitelist || []).join(', '))}" placeholder="IPs" />
                  <input id="sapWh_${esc(p.id)}" class="inline-input" style="width:160px;margin-top:4px;" value="${esc(p.webhook_url || '')}" placeholder="https://..." />
                </td>
                <td style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button class="btn btn-primary btn-sm" onclick="saveSubApiPartner('${esc(p.id)}')">Save</button>
                  ${p.api_client_id ? `
                    <button class="btn btn-outline btn-sm" onclick="rotateSubPartnerSecret('${esc(p.api_client_id)}')">Rotate Key</button>
                    <button class="btn btn-danger btn-sm" onclick="revokeSubPartnerClient('${esc(p.api_client_id)}')">Revoke</button>
                  ` : ''}
                </td>
              </tr>
            `).join('') || '<tr><td colspan="6">No Sub API Partners yet.</td></tr>'}
          </tbody>
        </table></div>
      </div>

      <div class="card">
        <h3>Webhook Delivery Logs (${logs.length})</h3>
        <div class="table-wrap"><table><thead><tr><th>Client</th><th>Event</th><th>Target URL</th><th>HTTP</th><th>Status</th><th>Time</th></tr></thead><tbody>
          ${logs.map((w) => `<tr><td>${esc(w.client_name || w.client_id || '-')}</td><td>${esc(w.event_type)}</td><td class="mono">${esc(w.target_url)}</td><td>${w.http_status || '-'}</td><td>${admStatusPill(w.status)}</td><td>${new Date(w.created_at).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="6">No webhook deliveries logged yet.</td></tr>'}
        </tbody></table></div>
      </div>
    `;
  };

  window.renderAllServiceApisTab = function renderAllServiceApisTab({ apiProvidersRes, svcAnalyticsRes }) {
    const providers = apiProvidersRes?.providers || [];
    const analytics = svcAnalyticsRes?.analytics || [];
    return `
      <div class="card" style="margin-bottom:18px;">
        <h3>Add Authorized Upstream Service Provider</h3>
        <div class="filter-bar">
          <div class="form-group"><label>Provider Code</label><input id="newProvCode" placeholder="recharge_backup_1" /></div>
          <div class="form-group"><label>Provider Name</label><input id="newProvName" placeholder="Authorized Recharge API" /></div>
          <div class="form-group"><label>Category</label><select id="newProvCat"><option value="recharge">Recharge</option><option value="bbps">BBPS</option><option value="otp">OTP</option></select></div>
          <div class="form-group"><label>Base URL</label><input id="newProvUrl" placeholder="https://api.provider.in/v1" /></div>
          <div class="form-group"><label>API Key (Encrypted)</label><input id="newProvKey" type="password" placeholder="Optional" /></div>
          <div class="form-group"><label>API Secret (Encrypted)</label><input id="newProvSec" type="password" placeholder="Optional" /></div>
          <div class="form-group"><label>Weight</label><input id="newProvWeight" type="number" value="100" /></div>
          <button class="btn btn-primary btn-sm" onclick="addApiProvider()">Add Provider</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <h3>Upstream Service Providers &amp; Health Monitor (${providers.length})</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Provider</th><th>Base URL &amp; Masked Key</th><th>Timeout / Retry / Weight</th><th>Health &amp; Latency</th><th>Mode / Active</th><th>Actions</th></tr></thead>
          <tbody>
            ${providers.map((p) => `
              <tr>
                <td><strong>${esc(p.provider_name)}</strong><div class="mono stat-label">${esc(p.provider_code)} (${esc(p.category)})</div></td>
                <td>
                  <input id="apUrl_${esc(p.provider_code)}" class="inline-input" style="width:210px;" value="${esc(p.base_url || '')}" />
                  <div class="stat-label">Key: ${p.hasApiKey ? esc(p.maskedApiKey || 'Configured') : 'Using .env fallback'} | Secret: ${p.hasApiSecret ? 'Encrypted' : 'None'}</div>
                  <input id="apKey_${esc(p.provider_code)}" class="inline-input" type="password" style="width:140px;margin-top:4px;" placeholder="New API key (optional)" />
                </td>
                <td>
                  <input id="apTo_${esc(p.provider_code)}" class="inline-input" type="number" style="width:72px;" value="${p.timeout_ms || 15000}" />ms
                  <input id="apWt_${esc(p.provider_code)}" class="inline-input" type="number" style="width:58px;" value="${p.routing_weight || 100}" />wt
                </td>
                <td>${admStatusPill(p.last_health_status || 'unknown')}<div class="stat-label">${p.last_latency_ms != null ? `${p.last_latency_ms} ms` : '-'}</div></td>
                <td>
                  <select id="apSbx_${esc(p.provider_code)}" class="inline-input"><option value="true" ${p.is_sandbox ? 'selected' : ''}>Sandbox</option><option value="false" ${!p.is_sandbox ? 'selected' : ''}>Live</option></select>
                  <select id="apAct_${esc(p.provider_code)}" class="inline-input"><option value="true" ${p.is_active ? 'selected' : ''}>Active</option><option value="false" ${!p.is_active ? 'selected' : ''}>Disabled</option></select>
                </td>
                <td style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button class="btn btn-primary btn-sm" onclick="saveApiProvider('${esc(p.provider_code)}')">Save</button>
                  <button class="btn btn-outline btn-sm" onclick="pingApiProvider('${esc(p.provider_code)}')">Health Check</button>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="6">No providers found.</td></tr>'}
          </tbody>
        </table></div>
      </div>

      <div class="card">
        <h3>Service Success / Failure Ratio Report</h3>
        <div class="table-wrap"><table><thead><tr><th>Service</th><th>Total</th><th>Success</th><th>Pending</th><th>Failed</th><th>Success Rate</th><th>Success Volume</th></tr></thead><tbody>
          ${analytics.map((a) => {
            const pct = a.total > 0 ? ((a.success_count / a.total) * 100).toFixed(1) : '0.0';
            return `<tr><td class="mono">${esc(a.service_code)}</td><td>${a.total}</td><td>${a.success_count}</td><td>${a.pending_count}</td><td>${a.failed_count}</td><td><strong>${pct}%</strong></td><td>${inr(a.success_volume_paise)}</td></tr>`;
          }).join('') || '<tr><td colspan="7">No transaction analytics recorded yet.</td></tr>'}
        </tbody></table></div>
      </div>
    `;
  };

  window.renderOtpSetupTab = function renderOtpSetupTab({ otpRes }) {
    const em = otpRes?.emailOtp || {};
    const sm = otpRes?.smsOtp || {};
    const logs = otpRes?.deliveryLogs || [];
    return `
      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <h3>Email OTP Setup (Hostinger SMTP)</h3>
          <div class="grid-2">
            <div class="form-group"><label>SMTP Host</label><input id="emHost" value="${esc(em.host || '')}" placeholder="smtp.hostinger.com" /></div>
            <div class="form-group"><label>Port</label><input id="emPort" type="number" value="${em.port || 465}" /></div>
            <div class="form-group"><label>SMTP Username</label><input id="emUser" value="${esc(em.username || '')}" /></div>
            <div class="form-group"><label>SMTP Password (${em.hasPassword ? 'Encrypted in DB' : 'Not set'})</label><input id="emPass" type="password" placeholder="Leave blank to keep existing" /></div>
            <div class="form-group"><label>Sender Name</label><input id="emSenderName" value="${esc(em.senderName || 'ABSPAY Security')}" /></div>
            <div class="form-group"><label>Sender Email</label><input id="emSenderEmail" value="${esc(em.senderEmail || 'noreply@abspay.tech')}" /></div>
            <div class="form-group"><label>OTP Expiry (min)</label><input id="emExpiry" type="number" value="${em.expiryMinutes || 10}" /></div>
            <div class="form-group"><label>Resend Cooldown (sec)</label><input id="emCooldown" type="number" value="${em.resendCooldownSeconds || 60}" /></div>
          </div>
          <div class="form-group"><label>Login OTP Template</label><input id="emTplLogin" value="${esc(em.templates?.login || '')}" /></div>
          <div class="filter-bar">
            <button class="btn btn-primary btn-sm" onclick="saveEmailOtpConfig()">Save Email OTP</button>
            <input id="emTestAddr" class="inline-input" style="flex:1;" placeholder="test@domain.com" />
            <button class="btn btn-outline btn-sm" onclick="sendTestEmailOtpAdmin()">Send Test Email</button>
          </div>
        </div>

        <div class="card">
          <h3>Mobile OTP Setup (Indian DLT SMS)</h3>
          <div class="grid-2">
            <div class="form-group"><label>Provider Name</label><input id="smProv" value="${esc(sm.providerName || 'DLT SMS Gateway')}" /></div>
            <div class="form-group"><label>Provider Endpoint URL</label><input id="smUrl" value="${esc(sm.providerUrl || '')}" /></div>
            <div class="form-group"><label>Auth Key (${sm.hasAuthKey ? 'Encrypted in DB' : 'Not set'})</label><input id="smKey" type="password" placeholder="Leave blank to keep existing" /></div>
            <div class="form-group"><label>DLT Entity ID</label><input id="smEntity" value="${esc(sm.entityId || '')}" /></div>
            <div class="form-group"><label>Sender ID (6 chars)</label><input id="smSender" value="${esc(sm.senderId || 'ABSPAY')}" /></div>
            <div class="form-group"><label>Max OTP / Hour</label><input id="smMaxHr" type="number" value="${sm.maxPerHour || 5}" /></div>
            <div class="form-group"><label>OTP Expiry (min)</label><input id="smExpiry" type="number" value="${sm.expiryMinutes || 10}" /></div>
            <div class="form-group"><label>Resend Cooldown (sec)</label><input id="smCooldown" type="number" value="${sm.resendCooldownSeconds || 60}" /></div>
          </div>
          <div class="form-group"><label>DLT Login Template ID</label><input id="smTplId" value="${esc(sm.templates?.login?.dltTemplateId || '')}" placeholder="1707..." /></div>
          <div class="filter-bar">
            <button class="btn btn-primary btn-sm" onclick="saveSmsOtpConfig()">Save Mobile OTP</button>
            <input id="smTestMob" class="inline-input" style="flex:1;" placeholder="10-digit mobile" />
            <button class="btn btn-outline btn-sm" onclick="sendTestSmsOtpAdmin()">Send Test SMS</button>
          </div>
        </div>
      </div>

      <div class="card">
        <h3>Masked OTP Delivery Logs (${logs.length} — OTP values are NEVER exposed)</h3>
        <div class="table-wrap"><table><thead><tr><th>Channel</th><th>Recipient (Masked)</th><th>Purpose</th><th>Provider</th><th>Status</th><th>Time</th></tr></thead><tbody>
          ${logs.map((l) => `<tr><td>${esc(l.channel.toUpperCase())}</td><td class="mono">${esc(l.recipient_masked)}</td><td>${esc(l.purpose)}</td><td>${esc(l.provider_name || '-')}</td><td>${admStatusPill(l.status)}</td><td>${new Date(l.created_at).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="6">No OTP deliveries logged yet.</td></tr>'}
        </tbody></table></div>
      </div>
    `;
  };

  window.renderTwoFactorSecurityTab = function renderTwoFactorSecurityTab({ secRes }) {
    const pol = secRes?.policy || {};
    const st = secRes?.stats || {};
    const sessions = secRes?.activeSessions || [];
    const susp = secRes?.suspiciousUsers || [];
    const logs = secRes?.securityLogs || [];
    return `
      <div class="grid-4" style="margin-bottom:18px;">
        <div class="card"><div class="stat-label">2FA Enrolled Users</div><div class="stat-value">${st.totp_enabled_users || 0} / ${st.total_users || 0}</div></div>
        <div class="card"><div class="stat-label">Admin 2FA Coverage</div><div class="stat-value">${st.admin_totp_enabled || 0} / ${st.total_admins || 0}</div></div>
        <div class="card"><div class="stat-label">Active Device Sessions</div><div class="stat-value">${sessions.length}</div></div>
        <div class="card"><div class="stat-label">My Backup Codes Left</div><div class="stat-value">${secRes?.myRemainingBackupCodes ?? 0}</div></div>
      </div>

      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <h3>Global &amp; Privileged 2FA Policy</h3>
          <div class="form-group"><label>Global User Enforcement</label>
            <select id="pol2faGlobal">
              ${['optional', 'required_for_admins', 'required_all'].map((v) => `<option value="${v}" ${pol.globalEnforcement === v ? 'selected' : ''}>${v}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Enforce Mandatory 2FA for Privileged Admin Roles</label>
            <select id="pol2faPriv"><option value="true" ${pol.enforcePrivilegedRoles !== false ? 'selected' : ''}>Yes (Enforced)</option><option value="false" ${pol.enforcePrivilegedRoles === false ? 'selected' : ''}>Optional</option></select>
          </div>
          <button class="btn btn-primary btn-sm" onclick="saveGlobal2faPolicy()">Save Global 2FA Policy</button>
        </div>

        <div class="card">
          <h3>My Admin Authenticator &amp; Single-Use Backup Codes</h3>
          ${state.user?.totpEnabled ? `
            <p class="stat-label">TOTP 2FA is <strong>ENABLED</strong> on your account.</p>
            <div class="filter-bar">
              <button class="btn btn-primary btn-sm" onclick="generateAdminBackupCodes()">Generate 8 Single-Use Backup Codes</button>
              <input id="disable2faPass" type="password" class="inline-input" placeholder="Password to disable" />
              <button class="btn btn-danger btn-sm" onclick="disableAdmin2fa()">Disable 2FA</button>
            </div>
          ` : `
            <button class="btn btn-primary btn-sm" onclick="setupAdmin2fa()">Generate Authenticator Secret</button>
            ${state.pending2faSetup ? `
              <div style="margin-top:10px;">
                <div class="stat-label">Secret: <code class="mono">${esc(state.pending2faSetup.secret)}</code></div>
                <div class="filter-bar" style="margin-top:8px;">
                  <input id="enable2faCode" class="inline-input" placeholder="6-digit code" />
                  <button class="btn btn-success btn-sm" onclick="enableAdmin2fa()">Verify &amp; Enable 2FA</button>
                </div>
              </div>
            ` : ''}
          `}
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <h3>Active Sessions &amp; Device Revocation (${sessions.length})</h3>
          <div class="table-wrap" style="max-height:290px;"><table><thead><tr><th>User</th><th>Device / IP</th><th>Last Active</th><th>Action</th></tr></thead><tbody>
            ${sessions.map((s) => `<tr><td><strong>${esc(s.full_name)}</strong><div class="stat-label">${esc(s.role)}</div></td><td>${esc(s.device_name || s.platform)}<div class="mono stat-label">${esc(s.ip_address || '-')}</div></td><td>${new Date(s.last_used_at).toLocaleString()}</td><td><button class="btn btn-danger btn-sm" onclick="revokeUserSession('${esc(s.id)}')">Revoke</button></td></tr>`).join('') || '<tr><td colspan="4">No active sessions.</td></tr>'}
          </tbody></table></div>
        </div>

        <div class="card">
          <h3>Suspicious Accounts &amp; Emergency 2FA Reset</h3>
          <div class="table-wrap" style="max-height:290px;"><table><thead><tr><th>User</th><th>Failed / Flag</th><th>Actions</th></tr></thead><tbody>
            ${susp.map((u) => `<tr><td><strong>${esc(u.full_name)}</strong><div class="stat-label">${esc(u.email || u.mobile)}</div></td><td>${u.failed_login_attempts || 0} fails ${u.suspicious_flag ? '<span class="pill pill-failed">Flagged</span>' : ''}</td><td><button class="btn btn-danger btn-sm" onclick="emergencyResetUser2fa('${esc(u.id)}')">Emergency 2FA Reset</button></td></tr>`).join('') || '<tr><td colspan="3">No suspicious accounts flagged.</td></tr>'}
          </tbody></table></div>
        </div>
      </div>

      <div class="card">
        <h3>Security &amp; Login Audit Logs (${logs.length})</h3>
        <div class="table-wrap" style="max-height:260px;"><table><thead><tr><th>Actor Role</th><th>Action</th><th>Severity</th><th>IP</th><th>Time</th></tr></thead><tbody>
          ${logs.map((l) => `<tr><td>${esc(l.actor_role || '-')}</td><td class="mono">${esc(l.action)}</td><td>${admStatusPill(l.severity)}</td><td class="mono">${esc(l.ip_address || '-')}</td><td>${new Date(l.created_at).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="5">No security logs.</td></tr>'}
        </tbody></table></div>
      </div>
    `;
  };

  window.renderPaymentGatewaysTab = function renderPaymentGatewaysTab({ gwRes }) {
    const gateways = gwRes?.gateways || [];
    const records = gwRes?.paymentRecords || [];
    const s = gwRes?.summary || {};
    return `
      <div class="grid-4" style="margin-bottom:18px;">
        <div class="card"><div class="stat-label">Captured Payments</div><div class="stat-value">${s.captured_count || 0}</div></div>
        <div class="card"><div class="stat-label">Captured Volume</div><div class="stat-value">${inr(s.captured_volume_paise)}</div></div>
        <div class="card"><div class="stat-label">Pending Orders</div><div class="stat-value">${s.pending_count || 0}</div></div>
        <div class="card"><div class="stat-label">Failed Payments</div><div class="stat-value">${s.failed_count || 0}</div></div>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <h3>Configured Payment Gateways (Credentials AES-256-GCM Encrypted)</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Gateway</th><th>Base URL &amp; Keys</th><th>Allowed Methods (comma)</th><th>Mode / Active</th><th>Action</th></tr></thead>
          <tbody>
            ${gateways.map((g) => `
              <tr>
                <td><strong>${esc(g.provider_name)}</strong><div class="mono stat-label">${esc(g.provider_code)}</div></td>
                <td>
                  <input id="gwUrl_${esc(g.provider_code)}" class="inline-input" style="width:190px;" value="${esc(g.base_url || '')}" />
                  <div class="stat-label">Key ID: ${g.hasApiKey ? esc(g.maskedApiKey) : 'Not set'} | Webhook: ${g.hasWebhookSecret ? 'Encrypted' : 'Not set'}</div>
                  <div style="display:flex;gap:4px;margin-top:4px;">
                    <input id="gwKeyId_${esc(g.provider_code)}" class="inline-input" style="width:110px;" placeholder="Key ID" />
                    <input id="gwSecret_${esc(g.provider_code)}" class="inline-input" type="password" style="width:110px;" placeholder="Key Secret" />
                    <input id="gwWh_${esc(g.provider_code)}" class="inline-input" type="password" style="width:110px;" placeholder="Webhook Secret" />
                  </div>
                </td>
                <td><input id="gwMethods_${esc(g.provider_code)}" class="inline-input" style="width:180px;" value="${esc((g.supported_methods || ['upi', 'wallet', 'card', 'netbanking']).join(','))}" /></td>
                <td>
                  <select id="gwSbx_${esc(g.provider_code)}" class="inline-input"><option value="true" ${g.is_sandbox ? 'selected' : ''}>Test/Sandbox</option><option value="false" ${!g.is_sandbox ? 'selected' : ''}>Live</option></select>
                  <select id="gwAct_${esc(g.provider_code)}" class="inline-input"><option value="true" ${g.is_active ? 'selected' : ''}>Enabled</option><option value="false" ${!g.is_active ? 'selected' : ''}>Disabled</option></select>
                </td>
                <td><button class="btn btn-primary btn-sm" onclick="savePaymentGateway('${esc(g.provider_code)}')">Save</button></td>
              </tr>
            `).join('') || '<tr><td colspan="5">No payment gateways configured.</td></tr>'}
          </tbody>
        </table></div>
      </div>

      <div class="card">
        <h3>Payment Gateway Orders &amp; Webhook Verification Logs (${records.length})</h3>
        <div class="table-wrap"><table><thead><tr><th>User</th><th>Gateway</th><th>Order / Payment ID</th><th>Amount</th><th>Verified</th><th>Status</th><th>Time</th></tr></thead><tbody>
          ${records.map((r) => `<tr><td>${esc(r.full_name)}<div class="stat-label">${esc(r.mobile || '')}</div></td><td>${esc(r.gateway_code)}</td><td class="mono">${esc(r.gateway_order_id)}<div class="stat-label">${esc(r.gateway_payment_id || '-')}</div></td><td>${inr(r.amount_paise)}</td><td>Sig:${r.signature_verified ? 'Yes' : 'No'} | WH:${r.webhook_verified ? 'Yes' : 'No'}</td><td>${admStatusPill(r.status)}</td><td>${new Date(r.created_at).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="7">No payment gateway records yet.</td></tr>'}
        </tbody></table></div>
      </div>
    `;
  };

  window.renderCommissionsTab = function renderCommissionsTab({ commissionsRes }) {
    const rules = commissionsRes?.commissions || [];
    const prev = state.commissionPreviewResult;
    return `
      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <h3>Create Commission / Surcharge / Hierarchy Rule</h3>
          <div class="grid-2">
            <div class="form-group"><label>Rule Name</label><input id="commRuleName" placeholder="Retailer Jio 2.5%" /></div>
            <div class="form-group"><label>Target Role</label>
              <select id="commTargetRole">
                ${['global', 'retailer', 'distributor', 'super_distributor', 'sub_api_partner', 'company', 'customer'].map((r) => `<option value="${r}">${r}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>Service Type</label><input id="commServiceType" value="mobile_prepaid" /></div>
            <div class="form-group"><label>Operator (or ALL)</label><input id="commOperator" value="ALL" /></div>
            <div class="form-group"><label>Mode</label><select id="commMode"><option value="percent">Percent (%)</option><option value="flat">Flat (INR)</option></select></div>
            <div class="form-group"><label>Rate Value</label><input id="commRate" type="number" step="0.01" value="2.0" /></div>
            <div class="form-group"><label>Distributor Share (%)</label><input id="commDistShare" type="number" step="0.01" value="0.25" /></div>
            <div class="form-group"><label>Super Dist Share (%)</label><input id="commSdShare" type="number" step="0.01" value="0.15" /></div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="createCommissionRule()">Create Rule</button>
        </div>

        <div class="card">
          <h3>Live Commission Preview Calculator</h3>
          <div class="grid-2">
            <div class="form-group"><label>Role</label>
              <select id="prevRole">
                ${['retailer', 'distributor', 'super_distributor', 'sub_api_partner', 'company', 'customer'].map((r) => `<option value="${r}">${r}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>Service</label><input id="prevSvc" value="mobile_prepaid" /></div>
            <div class="form-group"><label>Operator</label><input id="prevOp" value="JIO" /></div>
            <div class="form-group"><label>Amount (INR)</label><input id="prevAmt" type="number" value="299" /></div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="previewCommissionLive()">Calculate Preview</button>
          ${prev ? `
            <div class="alert-banner" style="margin-top:12px;">
              <strong>Rule Source:</strong> ${esc(prev.source)} | <strong>Commission:</strong> ₹${prev.commissionRupees} (${prev.rateValue}${prev.commissionMode === 'percent' ? '%' : ' flat'})<br/>
              <strong>Dist Share:</strong> ₹${prev.distributorShareRupees} | <strong>Super Dist Share:</strong> ₹${prev.superDistributorShareRupees} | <strong>Net Payable:</strong> ₹${prev.netPayableRupees}
            </div>
          ` : ''}
        </div>
      </div>

      <div class="card">
        <h3>Configured Commission Rules (${rules.length})</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Rule Name</th><th>Target Role</th><th>Service / Operator</th><th>Rate</th><th>Dist / SD Share %</th><th>Status</th></tr></thead>
          <tbody>
            ${rules.map((c) => `<tr><td><strong>${esc(c.rule_name)}</strong></td><td>${esc(c.target_role)}</td><td class="mono">${esc(c.service_type)} / ${esc(c.operator_code)}</td><td>${c.rate_value}${c.commission_mode === 'percent' ? '%' : ' flat'}</td><td>${c.distributor_share_percent || 0}% / ${c.super_distributor_share_percent || 0}%</td><td>${admStatusPill(c.is_active ? 'active' : 'disabled')}</td></tr>`).join('') || '<tr><td colspan="6">No commission rules yet.</td></tr>'}
          </tbody>
        </table></div>
      </div>
    `;
  };
})();
