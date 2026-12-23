(() => {
  const locale = document.documentElement.lang;
  const page = location.pathname;
  const choice = document.querySelector('#service');
  const languageLinks = [...document.querySelectorAll('.vested-language-link')];
  const leaveWarning = {
    en: 'Changing language will clear your unfinished request. Continue?',
    ar: 'سيؤدي تغيير اللغة إلى مسح بيانات الطلب التي أدخلتموها. هل تريدون المتابعة؟',
    'zh-Hans': '切换语言将清除尚未提交的内容。是否继续？',
  };

  // The server supplies real links. Enhance them without copying arbitrary query strings.
  for (const link of languageLinks) {
    const destination = new URL(link.href, location.href);
    function refresh() {
      destination.search = '';
      destination.hash = '';
      if (choice?.value) destination.searchParams.set('service', choice.value);
      else if (!choice && location.hash && document.getElementById(location.hash.slice(1))) {
        destination.hash = location.hash;
      }
      link.href = destination.pathname + destination.search + destination.hash;
    }
    refresh();
    window.addEventListener('hashchange', refresh);
    window.addEventListener('pageshow', refresh);
    choice?.addEventListener('change', refresh);
    choice?.form.addEventListener('reset', () => queueMicrotask(refresh));

    link.addEventListener('click', event => {
      refresh();
      const to = link.hreflang || link.lang;
      if (to === locale) {
        event.preventDefault();
        return;
      }
      const wouldLeave = !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
      if (wouldLeave && choice && [...choice.form.querySelectorAll('input:not([tabindex="-1"]),textarea')]
        .some(field => field.value) && !window.confirm(leaveWarning[locale] || leaveWarning.en)) {
        event.preventDefault();
        return;
      }
      window.VestedAnalytics?.track('language_switch_click', {
        from_locale: locale, to_locale: to, page_path: page, page_locale: locale,
      });
    });
  }

  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link || event.defaultPrevented || link.classList.contains('vested-language-link')) return;
    const params = { page_locale: locale, page_path: page };
    if (link.protocol === 'mailto:') {
      window.VestedAnalytics?.track('email_click', params);
    } else if (link.origin === location.origin && link.hasAttribute('download')) {
      window.VestedAnalytics?.track('checklist_download_click', {
        ...params, asset_id: link.pathname.split('/').pop(),
      });
    } else if (link.origin === location.origin && /^\/(?:ar\/|zh\/)?contact\/?$/.test(link.pathname)) {
      window.VestedAnalytics?.track('lead_cta_click', {
        ...params, destination: link.pathname,
        service_interest: new URL(link.href).searchParams.get('service') || '',
      });
    }
  });
})();
