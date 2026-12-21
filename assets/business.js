(() => {
  const banner = document.getElementById('cookieBanner');
  if (!window.VestedConsent?.getStatus()) banner.classList.add('show');
  for (const choice of ['Accept', 'Decline']) {
    document.getElementById('cookie' + choice).addEventListener('click', () => {
      window.VestedConsent?.[choice.toLowerCase()]();
      banner.classList.remove('show');
    });
  }

  const page = {
    page_type: document.body.dataset.pageType || (document.getElementById('contactForm') ? 'contact' : 'home'),
    page_path: location.pathname,
    page_locale: document.documentElement.lang,
  };
  function track(event, payload) {
    const name = window.VestedAnalytics?.eventName(event) || event;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: name, ...page, ...payload });
    window.gtag?.('event', name, { ...page, ...payload });
  }
  track('view_key_page', {});
  for (const link of document.querySelectorAll('a.path')) {
    link.addEventListener('click', () => track('service_path_select', { path_name: link.hash.slice(1) }));
  }
})();
