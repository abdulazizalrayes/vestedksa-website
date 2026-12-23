(() => {
  const locale = document.documentElement.lang;
  const copy = {
    en: ['Menu', 'Cookie preferences'],
    ar: ['القائمة', 'تفضيلات ملفات تعريف الارتباط'],
    'zh-Hans': ['菜单', 'Cookie 偏好设置'],
  }[locale];
  const nav = document.querySelector('.nav-container');
  const links = nav?.querySelector('.nav-links');
  if (links) {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'menu-toggle';
    toggle.setAttribute('aria-label', copy[0]);
    links.id = 'navigationLinks';
    toggle.setAttribute('aria-controls', links.id);
    links.before(toggle);
    function setMenu(open) {
      toggle.setAttribute('aria-expanded', String(open));
      nav.classList.toggle('menu-open', open);
    }
    setMenu(false);
    toggle.addEventListener('click', () => setMenu(!nav.classList.contains('menu-open')));
    document.addEventListener('click', event => {
      if (!toggle.contains(event.target)) setMenu(false);
    });
    nav.addEventListener('focusout', event => {
      if (!nav.contains(event.relatedTarget)) setMenu(false);
    });
    nav.addEventListener('keydown', event => {
      if (event.key === 'Escape' && nav.classList.contains('menu-open')) {
        setMenu(false);
        toggle.focus();
      }
    });
    window.matchMedia('(min-width: 768px)').addEventListener?.('change', () => setMenu(false));
  }

  const banner = document.getElementById('cookieBanner');
  if (banner) {
    const settings = document.createElement('button');
    settings.type = 'button';
    settings.className = 'cookie-preferences';
    settings.textContent = copy[1];
    settings.setAttribute('aria-controls', banner.id);
    document.querySelector('footer .wrap')?.appendChild(settings);
    let returnFocus = false;
    function reserveSpace() {
      const height = banner.getBoundingClientRect().height;
      document.documentElement.style.setProperty('--consent-reserve', height ? (height + 12) + 'px' : '0px');
    }
    function showBanner(open) {
      banner.classList.toggle('show', open);
      settings.setAttribute('aria-expanded', String(open));
      reserveSpace();
      if (!open && returnFocus) {
        settings.focus();
        returnFocus = false;
      }
    }
    showBanner(!window.VestedConsent?.getStatus());
    // WebKit can ignore scroll padding when tabbing between form fields.
    document.addEventListener('focusin', event => {
      const field = event.target;
      if (banner.contains(field) || nav?.contains(field) || field.matches('.skip')) return;
      requestAnimationFrame(() => {
        if (field !== document.activeElement || !field.matches(':focus-visible')) return;
        const top = (nav?.getBoundingClientRect().bottom || 0) + 10;
        const bottom = (banner.offsetHeight ? banner.getBoundingClientRect().top : innerHeight) - 10;
        const rect = field.getBoundingClientRect();
        if (rect.height > bottom - top) return;
        if (rect.bottom > bottom) window.scrollBy(0, Math.ceil(rect.bottom - bottom));
        else if (rect.top < top) window.scrollBy(0, Math.floor(rect.top - top));
      });
    });
    if (window.ResizeObserver) new ResizeObserver(reserveSpace).observe(banner);
    else window.addEventListener('resize', reserveSpace);
    settings.addEventListener('click', () => {
      returnFocus = true;
      showBanner(true);
      document.getElementById('cookieAccept').focus({preventScroll: true});
    });
    window.addEventListener('vested:consent-update', () => showBanner(false));
    for (const choice of ['Accept', 'Decline']) {
      document.getElementById('cookie' + choice).addEventListener('click', () => {
        window.VestedConsent?.[choice.toLowerCase()]();
        showBanner(false);
      });
    }
  }

  const page = {
    page_type: document.body.dataset.pageType || (document.getElementById('contactForm') ? 'contact' : 'home'),
    page_path: location.pathname,
    page_locale: locale,
  };
  let measured = false;
  function measurePage() {
    if (measured || !window.VestedConsent?.hasAnalyticsConsent()) return;
    measured = true;
    window.VestedAnalytics?.track('view_key_page', page);
  }
  measurePage();
  window.addEventListener('vested:consent-update', measurePage);
  for (const link of document.querySelectorAll('a.path')) {
    link.addEventListener('click', () => window.VestedAnalytics?.track('service_path_select', {
      ...page, path_name: link.hash.slice(1),
    }));
  }
})();
