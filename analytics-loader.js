(function () {
  const CONSENT_KEY = 'vested-ksa-cookie-consent';
  const LEGACY_CONSENT_KEY = 'cookieConsent';
  const GA4_ID = 'G-7STG2HDV42';
  const GTM_ID = 'GTM-WL2FN4PR';
  const QA_KEY = 'vested-ksa-qa-until';
  const CAMPAIGN_KEY = 'vested-ksa-landing';
  const LIFETIME = 30 * 60 * 1000;
  const LABELS = { utm_source: 'campaign_source', utm_medium: 'campaign_medium', utm_campaign: 'campaign_name' };
  let qaDetected = false;
  let consent;
  let firstVisit;
  let expiryTimer;

  function safeLabel(value) {
    return typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/.test(value) && !/\d{9,}/.test(value);
  }

  function safePath(path) {
    return typeof path === 'string' && /^\/[a-z0-9/-]{0,99}$/.test(path) && !/\d{9,}/.test(path);
  }

  function pageCampaign() {
    const query = new URLSearchParams(window.location.search || '');
    const labels = {};
    for (const [key, field] of Object.entries(LABELS)) {
      const values = query.getAll(key);
      if (values.length === 1 && safeLabel(values[0])) labels[field] = values[0];
    }
    const canonical = document.querySelector?.('link[rel="canonical"]');
    if (canonical) {
      const path = new URL(canonical.href).pathname;
      if (safePath(path)) labels.first_landing_path = path;
    }
    return labels;
  }

  // First consented landing per tab. Never retain arbitrary URL or form input.
  function campaign() {
    if (readConsent() !== 'accepted') return {};
    const now = Date.now();
    if (!firstVisit) {
      try {
        const stored = JSON.parse(sessionStorage.getItem(CAMPAIGN_KEY));
        if (stored && stored.until > now && stored.until <= now + LIFETIME) {
          const labels = {};
          for (const key of Object.values(LABELS)) {
            if (safeLabel(stored[key])) labels[key] = stored[key];
          }
          if (safePath(stored.first_landing_path)) labels.first_landing_path = stored.first_landing_path;
          firstVisit = { ...labels, until: Number(stored.until) };
        }
      } catch (_) { /* Continue without storage. */ }
      if (!firstVisit) {
        firstVisit = { ...pageCampaign(), until: now + LIFETIME };
        try {
          if (Object.keys(firstVisit).length > 1) sessionStorage.setItem(CAMPAIGN_KEY, JSON.stringify(firstVisit));
          else sessionStorage.removeItem(CAMPAIGN_KEY);
        } catch (_) { /* Restrict attribution to this page. */ }
      }
      expiryTimer = window.setTimeout?.(() => {
        try {
          const stored = JSON.parse(sessionStorage.getItem(CAMPAIGN_KEY));
          if (stored?.until <= Date.now()) sessionStorage.removeItem(CAMPAIGN_KEY);
        } catch (_) { /* No storage available. */ }
      }, firstVisit.until - now);
    }
    const { until, ...labels } = firstVisit;
    return until > now ? labels : {};
  }

  function track(name, payload = {}) {
    if (readConsent() !== 'accepted') return;
    const event = qaEventName(name);
    const details = name.startsWith('lead_form_')
      ? { ...payload, ...campaign(), send_to: GA4_ID }
      : payload;
    window.dataLayer.push({ event, ...details });
    window.gtag('event', event, details);
  }

  function referrerOrigin() {
    try {
      const url = new URL(document.referrer);
      return /^https?:$/.test(url.protocol) ? url.origin : '';
    } catch (_) { return ''; }
  }

  function isQaTraffic() {
    const query = new URLSearchParams(window.location.search || '');
    const labelled = query.getAll('utm_source').some(value => value.toLowerCase() === 'owner_qa') ||
      query.getAll('utm_campaign').some(value => /^(?:vested_(?:delivery|attribution)_\d{8}|VES-E2E-\d{8})$/i.test(value));
    qaDetected = qaDetected || labelled || (typeof navigator !== 'undefined' && /Vested-Validation/i.test(navigator.userAgent || ''));
    if (readConsent() === 'accepted') {
      try {
        const until = Number(sessionStorage.getItem(QA_KEY));
        if (until > Date.now() && until <= Date.now() + 30 * 60 * 1000) qaDetected = true;
        if (qaDetected) sessionStorage.setItem(QA_KEY, String(Date.now() + 30 * 60 * 1000));
        else sessionStorage.removeItem(QA_KEY);
      } catch (_error) { /* Current-page QA classification still applies. */ }
    }
    return qaDetected;
  }

  function qaEventName(name) {
    return isQaTraffic() && !name.startsWith('qa_') ? `qa_${name}` : name;
  }

  window.VestedAnalytics = Object.freeze({
    isQaTraffic, campaign, track, referrerOrigin,
    eventName: qaEventName,
    markQa: function () { qaDetected = true; isQaTraffic(); },
  });

  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () {
    window.dataLayer.push(arguments);
  };

  function consentPayload(analyticsGranted) {
    return {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: analyticsGranted ? 'granted' : 'denied',
      functionality_storage: analyticsGranted ? 'granted' : 'denied',
      personalization_storage: 'denied',
      security_storage: 'granted',
    };
  }

  window.gtag('consent', 'default', {
    ...consentPayload(false),
    wait_for_update: 500,
  });
  window.gtag('set', 'ads_data_redaction', true);

  function readConsent() {
    if (consent) return consent;
    try {
      return localStorage.getItem(CONSENT_KEY) || localStorage.getItem(LEGACY_CONSENT_KEY) || '';
    } catch (_error) {
      return '';
    }
  }

  function persistConsent(value) {
    try {
      localStorage.setItem(CONSENT_KEY, value);
      localStorage.setItem(LEGACY_CONSENT_KEY, value);
    } catch (_error) {
      // Consent still applies for the current page when storage is unavailable.
    }
  }

  function loadAnalyticsScripts() {
    window['ga-disable-' + GA4_ID] = false;
    campaign();
    if (window.__vestedAnalyticsScriptsLoaded) return;
    // Do not replay diagnostic click objects that predate consent into GTM.
    for (let i = window.dataLayer.length - 1; i >= 0; i--) {
      if (window.dataLayer[i].preconsent) window.dataLayer.splice(i, 1);
    }
    window.__vestedAnalyticsScriptsLoaded = true;

    const gtagScript = document.createElement('script');
    gtagScript.async = true;
    gtagScript.src = `https://www.googletagmanager.com/gtag/js?id=${GA4_ID}`;
    document.head.appendChild(gtagScript);

    window.gtag('js', new Date());
    const current = pageCampaign();
    const labels = new URLSearchParams();
    for (const [key, field] of Object.entries(LABELS)) {
      if (current[field]) labels.set(key, current[field]);
    }
    const path = current.first_landing_path || '/';
    const query = labels.toString();
    window.gtag('config', GA4_ID, {
      page_location: (window.location.origin || '') + path + (query ? '?' + query : ''),
      page_referrer: referrerOrigin(),
    });

    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });

    const gtmScript = document.createElement('script');
    gtmScript.async = true;
    gtmScript.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
    document.head.appendChild(gtmScript);
  }

  function notify(status) {
    window.dispatchEvent(new CustomEvent('vested:consent-update', {
      detail: { status },
    }));
  }

  function updateConsent(status, persist) {
    const changed = readConsent() !== status;
    consent = status;
    if (persist) persistConsent(status);
    if (status === 'accepted') {
      window.gtag('consent', 'update', consentPayload(true));
      loadAnalyticsScripts();
      if (persist && changed) track('cookie_consent_update', { consent_status: status });
    } else {
      window['ga-disable-' + GA4_ID] = true;
      window.gtag('consent', 'update', consentPayload(false));
      firstVisit = undefined;
      window.clearTimeout?.(expiryTimer);
      try {
        sessionStorage.removeItem(QA_KEY);
        sessionStorage.removeItem(CAMPAIGN_KEY);
      } catch (_) { /* No storage available. */ }
    }
    notify(status);
  }

  function accept() { updateConsent('accepted', true); }
  function decline() { updateConsent('declined', true); }

  window.VestedConsent = Object.freeze({
    accept,
    decline,
    getStatus: readConsent,
    hasAnalyticsConsent: function () {
      return readConsent() === 'accepted';
    },
  });

  function showDirectEntryConsent() {
    if (readConsent() || document.getElementById('cookieBanner') || document.getElementById('cookieConsent')) return;
    const language = document.documentElement.lang || 'en';
    const copy = language.startsWith('ar')
      ? ['نستخدم ملفات تعريف ارتباط اختيارية لقياس استخدام الموقع. يمكنك القبول أو الرفض.', 'قبول', 'رفض', 'تفضيلات الخصوصية']
      : language.startsWith('zh')
        ? ['我们使用可选 Cookie 来衡量网站使用情况。您可以接受或拒绝。', '接受', '拒绝', '隐私偏好']
        : ['We use optional analytics cookies to measure website usage. You can accept or decline.', 'Accept', 'Decline', 'Privacy preferences'];
    const banner = document.createElement('section');
    banner.id = 'vested-direct-consent';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', copy[3]);
    if (language.startsWith('ar')) banner.dir = 'rtl';
    const style = document.createElement('style');
    style.textContent = '#vested-direct-consent{position:fixed;inset-inline-start:20px;bottom:20px;box-sizing:border-box;width:380px;max-width:calc(100% - 40px);max-height:calc(100dvh - 40px);overflow:auto;padding:20px;background:#1d1d1f;color:#fff;border-radius:8px;z-index:500;font:14px/1.6 Inter,Arial,sans-serif;letter-spacing:0;box-shadow:0 4px 20px #0003}#vested-direct-consent p{margin:0 0 16px;color:inherit;font:inherit}#vested-direct-consent div{display:flex;gap:12px;flex-wrap:wrap}#vested-direct-consent button{min-height:44px;padding:8px 16px;border:1px solid #fff;border-radius:6px;font:500 14px/1.4 Inter,Arial,sans-serif;letter-spacing:0;background:transparent;color:#fff;cursor:pointer}#vested-direct-consent button:first-child{background:#0071e3;border-color:#0071e3}#vested-direct-consent button:focus-visible{outline:3px solid #fff;outline-offset:3px}';
    const paragraph = document.createElement('p');
    paragraph.textContent = copy[0];
    const actions = document.createElement('div');
    [accept, decline].forEach(function (choice, index) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = copy[index + 1];
      button.addEventListener('click', function () {
        choice();
        banner.remove();
        style.remove();
      });
      actions.appendChild(button);
    });
    banner.appendChild(paragraph);
    banner.appendChild(actions);
    document.head.appendChild(style);
    document.body.appendChild(banner);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showDirectEntryConsent, { once: true });
  } else {
    showDirectEntryConsent();
  }

  // Prevent legacy inline loaders from bypassing this consent gate.
  window.__vestedAnalyticsLoaded = true;

  if (readConsent() === 'accepted') {
    isQaTraffic();
    window.gtag('consent', 'update', consentPayload(true));
    loadAnalyticsScripts();
  }

  window.addEventListener('storage', function (event) {
    if (event.key !== CONSENT_KEY && event.key !== LEGACY_CONSENT_KEY && event.key !== null) return;
    updateConsent(event.newValue === 'accepted' ? 'accepted' : 'declined', false);
  });

  if (typeof document.addEventListener === 'function') {
    document.addEventListener('click', function (event) {
      const link = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('a[href]')
        : null;
      if (!link) return;

      const href = String(link.getAttribute('href') || '').toLowerCase();
      const eventName = href.startsWith('tel:')
        ? 'phone_click'
        : href.startsWith('https://wa.me/')
          ? 'whatsapp_click'
          : '';
      if (!eventName) return;
      const locale = document.documentElement.lang || 'en';
      const payload = { page_path: window.location.pathname, language: locale, page_locale: locale };
      if (window.VestedConsent.hasAnalyticsConsent()) track(eventName, payload);
      else if (!window.__vestedAnalyticsScriptsLoaded) {
        window.dataLayer.push({ event: qaEventName(eventName), preconsent: true });
      }
    });
  }
}());
