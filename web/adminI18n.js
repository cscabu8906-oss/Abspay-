// ABSPAY Admin Localization, Charts & Shared Modals
(function () {
  const ADMIN_DICT = {
    en: {
      overview: 'Dashboard Overview',
      userData: 'User Data Management',
      users: 'Users & Suspension',
      distributors: 'Distributors',
      superDistributors: 'Super Distributors',
      partners: 'Sub API Partners',
      services: 'Recharge & Bill Services',
      apis: 'All Service APIs',
      otp: 'Email & Mobile OTP',
      security2fa: 'All User 2FA & Security',
      transactions: 'Live Transactions',
      gateways: 'Payment Gateways',
      commissions: 'Commission Setup',
      wallets: 'Wallets, Refunds & Settlements',
      dbMonitor: 'Database Monitoring',
      roles: 'Master RBAC & Audit Logs',
      liveStream: 'Live Feed',
      darkMode: 'Dark Mode',
      lightMode: 'Light Mode',
      signOut: 'Sign Out'
    },
    bn: {
      overview: 'ড্যাশবোর্ড ওভারভিউ',
      userData: 'ইউজার ডেটা ম্যানেজমেন্ট',
      users: 'ইউজার ও অ্যাকাউন্ট',
      distributors: 'ডিস্ট্রিবিউটর',
      superDistributors: 'সুপার ডিস্ট্রিবিউটর',
      partners: 'সাব এপিআই পার্টনার',
      services: 'রিচার্জ ও বিল সার্ভিস',
      apis: 'সকল সার্ভিস এপিআই',
      otp: 'ইমেইল ও মোবাইল ওটিপি',
      security2fa: '২এফএ ও সিকিউরিটি',
      transactions: 'লাইভ ট্রানজেকশন',
      gateways: 'পেমেন্ট গেটওয়ে',
      commissions: 'কমিশন সেটআপ',
      wallets: 'ওয়ালেট, রিফান্ড ও সেটেলমেন্ট',
      dbMonitor: 'ডাটাবেস মনিটরিং',
      roles: 'RBAC রোল ও অডিট লগ',
      liveStream: 'লাইভ ফিড',
      darkMode: 'ডার্ক মোড',
      lightMode: 'লাইট মোড',
      signOut: 'লগ আউট'
    },
    hi: {
      overview: 'डैशबोर्ड ओवरव्यू',
      userData: 'यूज़र डेटा प्रबंधन',
      users: 'यूज़र और निलंबन',
      distributors: 'डिस्ट्रीब्यूटर',
      superDistributors: 'सुपर डिस्ट्रीब्यूटर',
      partners: 'सब API पार्टनर',
      services: 'रिचार्ज और बिल सेवाएं',
      apis: 'सभी सर्विस API',
      otp: 'ईमेल और मोबाइल OTP',
      security2fa: '2FA और सुरक्षा केंद्र',
      transactions: 'लाइव लेनदेन',
      gateways: 'पेमेंट गेटवे',
      commissions: 'कमीशन सेटअप',
      wallets: 'वॉलेट, रिफंड और सेटलमेंट',
      dbMonitor: 'डेटाबेस मॉनिटरिंग',
      roles: 'RBAC रोल और ऑडिट लॉग',
      liveStream: 'लाइव फ़ीड',
      darkMode: 'डार्क मोड',
      lightMode: 'लाइट मोड',
      signOut: 'लॉग आउट'
    }
  };

  window.admT = function admT(key) {
    const lang = state.lang || 'en';
    return (ADMIN_DICT[lang] && ADMIN_DICT[lang][key]) || ADMIN_DICT.en[key] || key;
  };

  window.admStatusPill = function admStatusPill(status) {
    const s = String(status || '').toLowerCase();
    const cls = ['success', 'active', 'connected', 'healthy', 'verified', 'processed', 'settled', 'approved', 'captured', 'sent'].includes(s)
      ? 'success'
      : ['failed', 'suspended', 'revoked', 'disconnected', 'rejected', 'critical', 'unhealthy', 'blocked'].includes(s)
        ? 'failed'
        : 'pending';
    return `<span class="pill pill-${cls}">${esc(status || '-')}</span>`;
  };

  window.renderVolumeBarChart = function renderVolumeBarChart(series = []) {
    if (!Array.isArray(series) || series.length === 0) {
      return '<div class="stat-label">No transaction activity recorded in the last 7 days.</div>';
    }
    const maxVol = Math.max(1, ...series.map((d) => Number(d.volume_paise || 0)));
    return `
      <div class="chart-bars">
        ${series.map((d) => {
          const vol = Number(d.volume_paise || 0);
          const pct = Math.max(6, Math.round((vol / maxVol) * 100));
          return `
            <div class="chart-col" title="${esc(d.day)}: ${inr(vol)} (${d.txn_count} txns)">
              <div class="stat-label" style="font-size:10px;">${inr(vol)}</div>
              <div class="chart-bar-wrap">
                <div class="chart-bar-fill" style="height:${pct}%"></div>
              </div>
              <div class="chart-label">${esc(String(d.day).slice(5))}</div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  };

  window.renderAdminOneTimeModal = function renderAdminOneTimeModal() {
    const rootModal = document.getElementById('adminModalRoot');
    if (!rootModal) return;
    const modal = state.oneTimeSecretModal;
    if (!modal) {
      rootModal.innerHTML = '';
      return;
    }
    rootModal.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <span class="badge" style="background:#fef3c7;color:#92400e;border-color:#fde68a;">Shown Once — Save Immediately</span>
          <h3>${esc(modal.title || 'One-Time Credentials')}</h3>
          <p class="stat-label">${esc(modal.note || 'For your security, plaintext secrets cannot be viewed again after closing this window.')}</p>
          <pre style="white-space:pre-wrap;word-break:break-all;">${esc(modal.bodyText || '')}</pre>
          <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px;">
            <button class="btn btn-outline btn-sm" onclick="copyOneTimeSecret()">Copy to Clipboard</button>
            <button class="btn btn-primary btn-sm" onclick="closeOneTimeModal()">I Have Saved These Safely</button>
          </div>
        </div>
      </div>
    `;
  };
})();
