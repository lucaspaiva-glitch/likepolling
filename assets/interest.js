// Anonymous interest counters for page loads, campaigns, reading and Gumroad Buy clicks. No cookies.
// Euro prices also show in the money of the chosen language: <span class="lp-local" data-eur="4"> becomes " ≈ R$49" in
// Portuguese, and a tab price <em class="lp-price" data-eur="4">€4</em> becomes "≈R$49". Checkout stays in euros.
// Rates: European Central Bank (frankfurter.dev); hryvnia from the National Bank of Ukraine. Euro languages see euros only.
(function () {
  const PAGES = { '/': 'home', '/index': 'home', '/services': 'services', '/report': 'report', '/ad': 'ad' };
  const PRODUCTS = { udjsyu: 'country', ijixxs: 'artist', linzh: 'company', laijtn: 'ad',
    'like-polling-report-pack': 'report-pack', 'like-polling-country-csv': 'country-csv',
    'like-polling-brand-csv': 'brand-csv', 'like-polling-dataset-pack': 'dataset-pack' };
  const CURRENCY = { en: 'USD', 'en-GB': 'GBP', pt: 'BRL', uk: 'UAH', ko: 'KRW', ja: 'JPY', zh: 'CNY', hi: 'INR' };
  let me = false; // the owner's own devices, opted out once with ?me=1 (undo with ?me=0)
  try {
    const flag = location.search.match(/[?&]me=([01])\b/);
    if (flag) localStorage.setItem('lp:me', flag[1]);
    me = localStorage.getItem('lp:me') === '1';
  } catch {}
  const automated = me || navigator.webdriver === true || /HeadlessChrome|Devin\//.test(navigator.userAgent); // test browsers and the owner's devices (?me=1) are not visitors
  const send = (kind, item, seconds) => {
    if (automated) return;
    const body = JSON.stringify({ kind, item, seconds });
    try {
      if (!(navigator.sendBeacon && navigator.sendBeacon('/api/visit', body))) fetch('/api/visit', { method: 'POST', body, keepalive: true }).catch(() => {});
    } catch { /* counting is best effort */ }
  };
  const store = {
    get(k) { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const params = new URLSearchParams(location.search);
  const source = params.get('utm_source')?.toLowerCase();
  const slug = (v) => /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(v || '') ? v : '';
  const landing = source === 'youtube' || source === 'tiktok'
    ? { utm_source: source, utm_medium: slug(params.get('utm_medium')), utm_campaign: slug(params.get('utm_campaign')) }
    : null;
  if (landing) {
    store.set('lp_campaign', landing);
    send('campaign', [landing.utm_source, landing.utm_medium, landing.utm_campaign].join(':'));
  }
  const campaign = landing || store.get('lp_campaign');
  const GUMROAD = 'a[href^="https://lucaspoll.gumroad.com/l/"]';
  const attributeCheckout = (a) => {
    if (!a || !campaign) return;
    const url = new URL(a.href);
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) {
      if (campaign[k] && url.searchParams.get(k) !== campaign[k]) url.searchParams.set(k, campaign[k]);
    }
    if (a.href !== url.href) a.href = url.href;
  };
  const checkoutLinks = () => {
    if (campaign) document.querySelectorAll(GUMROAD).forEach(attributeCheckout);
  };
  const rateOf = async (cur) => {
    let rate = store.get(`lp_rate_${cur}`);
    if (rate > 0) return rate;
    if (cur === 'UAH') {
      const r = await fetch('https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=EUR&json').then((x) => x.json());
      rate = r && r[0] && r[0].rate;
    } else {
      const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=EUR&symbols=${cur}`).then((x) => x.json());
      rate = r && r.rates && r.rates[cur];
    }
    if (rate > 0) store.set(`lp_rate_${cur}`, rate);
    return rate > 0 ? rate : null;
  };
  let money = null;
  const fill = () => {
    document.querySelectorAll('.lp-local[data-eur]').forEach((el) => {
      const t = money ? ` ≈ ${money(Number(el.dataset.eur))}` : '';
      if (el.textContent !== t) el.textContent = t;
    });
    document.querySelectorAll('.lp-price[data-eur]').forEach((el) => {
      const t = money ? `≈${money(Number(el.dataset.eur))}` : `€${el.dataset.eur}`;
      if (el.textContent !== t) el.textContent = t;
      el.title = money ? `€${el.dataset.eur}` : '';
    });
  };
  async function localMoney() {
    const lang = window.LP_I18N ? window.LP_I18N.lang : 'en';
    const cur = CURRENCY[lang];
    const rate = cur ? await rateOf(cur).catch(() => null) : null;
    if (lang !== (window.LP_I18N ? window.LP_I18N.lang : 'en')) return;
    const fmt = rate && new Intl.NumberFormat(window.LP_I18N ? window.LP_I18N.locale() : 'en', { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 });
    money = fmt ? (eur) => fmt.format(eur * rate) : null;
    fill();
  }
  localMoney();
  document.addEventListener('lp:lang', localMoney);
  checkoutLinks();
  new MutationObserver(() => { fill(); checkoutLinks(); }).observe(document.body, {
    childList: true, subtree: true, ...(campaign ? { attributeFilter: ['href'] } : {}),
  });
  const page = PAGES[location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/'];
  if (page && !automated) {
    fetch('/api/visit', { method: 'POST', body: JSON.stringify({ kind: 'visit', item: page }), keepalive: true }).catch(() => {});
  }
  if (page === 'services' && !automated) {
    const chart = document.querySelector('#projections');
    let viewed = false, observer;
    const track = () => {
      if (viewed) return;
      viewed = true;
      observer?.disconnect();
      send('preview', 'services');
    };
    const ready = () => {
      if (viewed || observer || !chart?.querySelector('.svc-forecast-band')) return;
      if (!('IntersectionObserver' in window)) return track();
      observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) track(); });
      observer.observe(chart.querySelector('.svc-forecast-band').closest('.svc-plot'));
    };
    document.addEventListener('lp:coverage-ready', ready);
    ready();
  }
  // Count time while at least half the section or half the viewport is on screen.
  if (page === 'home' && !automated) {
    const READ = {
      news: '#news-front', fashion: '#fashion', gaming: '#gaming', music: '#yt-music',
      trending: '#yt-trending', education: '#edu', food: '#food', surf: '#surfing',
      politics: '#pol-pop', marketing: '#marketing', 'ai-builders': '#ai-builders',
      'creator-news': '#news-wire', search: '#lps', 'global-trending': '#tr-pop',
      'music-share': '#music-share-panel', 'ad-share': '#ad-share-panel',
      sponsor: '#ad-pop', extension: '#cp-pop', 'channel-search': '#search-pop', 'channel-report': '#search-drawer',
    };
    const sections = Object.entries(READ).map(([key, selector]) => ({ key, el: document.querySelector(selector), since: null, ms: 0 })).filter((s) => s.el);
    const drawer = sections.find((s) => s.key === 'channel-report');
    const tick = (s, now) => { if (s.since !== null) s.ms += now - s.since; };
    const onScreen = (el) => {
      const r = el.getBoundingClientRect();
      const height = Math.min(innerHeight, r.bottom) - Math.max(0, r.top);
      return r.height > 0 && r.width > 0 && r.right > 0 && r.left < innerWidth
        && el.getAttribute('aria-hidden') !== 'true' && height >= Math.min(innerHeight, r.height) / 2;
    };
    let frame = null;
    const measure = () => {
      frame = null;
      if (document.visibilityState !== 'visible') return;
      const now = performance.now();
      const drawerOn = drawer && onScreen(drawer.el);
      for (const s of sections) {
        const on = drawerOn ? s === drawer : s !== drawer && onScreen(s.el);
        tick(s, now);
        s.since = on ? now : null;
      }
    };
    const schedule = () => { if (frame === null) frame = requestAnimationFrame(measure); };
    const flush = () => {
      const now = performance.now(), out = {};
      for (const s of sections) {
        tick(s, now);
        if (s.ms >= 1000) out[s.key] = Math.round(s.ms / 1000);
        s.since = null;
        s.ms = 0;
      }
      if (Object.keys(out).length) send('read', undefined, out);
    };
    if ('ResizeObserver' in window) {
      const resize = new ResizeObserver(schedule);
      resize.observe(document.body);
      sections.forEach(({ el }) => resize.observe(el));
    }
    if (drawer) new MutationObserver(schedule).observe(drawer.el, { attributeFilter: ['aria-hidden'] });
    addEventListener('scroll', schedule, { passive: true });
    addEventListener('resize', schedule);
    document.addEventListener('transitionend', (e) => {
      if (e.target.id === 'search-drawer') schedule();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') schedule();
      else flush();
    });
    addEventListener('pagehide', flush);
    addEventListener('pageshow', schedule);
    schedule();
  }
  if (campaign) document.addEventListener('click', (e) => attributeCheckout(e.target.closest?.(GUMROAD)));
  document.addEventListener('click', (e) => {
    if (page === 'services' && e.target.closest?.('a[data-sample-download]')) send('download', 'services');
    const a = e.target.closest && e.target.closest('a[href*="gumroad.com/l/"]');
    const id = a && (a.getAttribute('href').match(/gumroad\.com\/l\/([a-z0-9-]+)/i) || [])[1];
    const pocketBot = window.LP_POCKET_BOT_URL;
    const item = id && (pocketBot && a.getAttribute('href').startsWith(pocketBot) ? 'pocketbot' : PRODUCTS[id]);
    if (item) {
      send('buy', item);
      if (page === 'services') send('checkout', item);
    }
  }, true);
})();
