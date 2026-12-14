// Creators + on YouTube: finds the channel of the current channel/video/Shorts page locally,
// shows the floating dot (left-middle by default) and the dashboard in a Shadow DOM.
// Only the channel ID/handle leaves the page (to the Like Polling API via background.js).
(function () {
  'use strict';
  if (window.top !== window || document.getElementById('creators-plus-root')) return;
  const CP = globalThis.CP;
  let lang = CP.detectLang(navigator.languages || navigator.language);
  let t = CP.translator(lang);
  const request = (path, opt = {}) => chrome.runtime.sendMessage({ type: 'api', path, refresh: !!opt.refresh });

  for (const [family, file, weight] of [['CP Inter', 'inter-var-latin.woff2', '100 900'], ['CP Chakra', 'chakra-petch-bold-latin.woff2', '700']]) {
    const face = new FontFace(family, `url(${chrome.runtime.getURL('fonts/' + file)})`, { weight, display: 'swap' });
    face.load().then((ff) => document.fonts.add(ff)).catch(() => {});
  }

  const host = document.createElement('div');
  host.id = 'creators-plus-root';
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483000;left:0;top:0;width:0;height:0;';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('lib/dashboard.css')}"><div class="wrap" style="position:fixed;display:none"></div>`;
  const wrap = shadow.querySelector('.wrap');
  document.documentElement.appendChild(host);

  let settings = { country: CP.HOME_COUNTRY[lang] || 'US', showPill: true, pos: null };
  let state = 'hidden';   // hidden | dot | panel | full
  let ref = null;

  const dot = document.createElement('button');
  dot.type = 'button';
  dot.className = 'cp-dot';
  dot.setAttribute('aria-controls', 'cp-panel');
  dot.setAttribute('aria-expanded', 'false');
  labelDot();
  const panel = document.createElement('div');
  panel.id = 'cp-panel';
  wrap.append(dot, panel);

  const dash = CP.Dashboard(panel, {
    mode: 'hud', lang, country: settings.country, request,
    onAction: (act, value) => {
      if (act === 'collapse') { setState('dot'); dot.focus(); }
      else if (act === 'full') setState('full');
      else if (act === 'panel') setState('panel');
      else if (act === 'lang') applyLang(value, true);
      else if (act === 'pill') chrome.storage.local.set({ showPill: value });
      else if (act === 'country') { settings.country = value; chrome.storage.local.set({ country: value }); }
    },
  });

  // Language chosen in the extension overrides the browser language.
  function applyLang(l, fromDash) {
    if (!CP.LANGS.includes(l)) return;
    lang = l; t = CP.translator(l);
    if (fromDash) chrome.storage.local.set({ lang: l }); else dash.setLang(l);
    labelDot();
  }

  function labelDot() {
    dot.title = t('open_panel');
    dot.setAttribute('aria-label', dot.title);
  }

  function place() {
    const el = state === 'dot' ? dot : panel.firstElementChild;
    if (state === 'full') { Object.assign(wrap.style, { left: '24px', top: '24px', width: 'calc(100vw - 48px)', height: 'calc(100vh - 48px)' }); return; }
    Object.assign(wrap.style, { width: 'auto', height: 'auto' });
    const w = el?.offsetWidth || 360, h = el?.offsetHeight || 40;
    const p = settings.pos || { x: 16, y: Math.round(innerHeight / 2 - h / 2) };
    wrap.style.left = Math.max(8, Math.min(p.x, innerWidth - w - 8)) + 'px';
    wrap.style.top = Math.max(8, Math.min(p.y, innerHeight - h - 8)) + 'px';
  }

  function setState(next) {
    state = next;
    const visible = state !== 'hidden';
    wrap.style.display = visible ? 'block' : 'none';
    dot.hidden = state !== 'dot';
    panel.style.display = state === 'panel' || state === 'full' ? 'block' : 'none';
    // Full view: the panel must fill the window so its list scrolls instead of running off-screen.
    panel.style.height = state === 'full' ? '100%' : '';
    if (state === 'panel' || state === 'full') {
      dash.setFull(state === 'full');
      dash.activate(true);
      if (state === 'panel' && panel.firstElementChild) panel.firstElementChild.style.height = '';
    } else dash.activate(false);
    requestAnimationFrame(place);
  }

  let draggedDot = false;
  dot.addEventListener('click', (e) => {
    if (e.detail && draggedDot) return;
    setState('panel');
    panel.querySelector('[data-act="collapse"]')?.focus();
  });

  function startDrag(e) {
    if (e.button !== 0 || state === 'full') return;
    const onDot = e.target === dot;
    const onBar = e.target.closest('[data-drag]') && !e.target.closest('button');
    if (!onDot && !onBar) return;
    if (onDot) draggedDot = false;
    const sx = e.clientX, sy = e.clientY, ox = parseFloat(wrap.style.left), oy = parseFloat(wrap.style.top);
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      moved = true;
      if (onDot) draggedDot = true;
      settings.pos = { x: Math.round(ox + ev.clientX - sx), y: Math.round(oy + ev.clientY - sy) };
      place();
    };
    const end = () => {
      removeEventListener('pointermove', move, true);
      removeEventListener('pointerup', end, true);
      removeEventListener('pointercancel', end, true);
      if (moved) { settings.pos = { x: parseFloat(wrap.style.left), y: parseFloat(wrap.style.top) }; chrome.storage.local.set({ pos: settings.pos }); }
    };
    addEventListener('pointermove', move, true);
    addEventListener('pointerup', end, true);
    addEventListener('pointercancel', end, true);
    if (onBar) e.preventDefault();
  }
  wrap.addEventListener('pointerdown', startDrag);
  function keepToggleKeys(e) {
    if ((e.key === ' ' || e.key === 'Enter') && (e.target === dot || e.target.matches('[data-act="collapse"]'))) e.stopPropagation();
  }
  wrap.addEventListener('keydown', (e) => {
    keepToggleKeys(e);
    if (e.key === 'Escape' && state === 'full') setState('panel');
  });
  wrap.addEventListener('keyup', keepToggleKeys);
  addEventListener('resize', () => state !== 'hidden' && place());

  // ---------- channel detection (local, structured page data only) ----------
  function detect() {
    const kind = CP.pageKind(location.href);
    if (kind.type === 'channel') return kind.ref;
    if (kind.type === 'watch') {
      const flexy = document.querySelector('ytd-watch-flexy');
      if (!flexy || flexy.getAttribute('video-id') !== kind.videoId) return null;
      const a = document.querySelector('ytd-watch-metadata ytd-video-owner-renderer a[href], #owner ytd-video-owner-renderer a[href]');
      return CP.channelRefFromHref(a?.getAttribute('href'));
    }
    if (kind.type === 'shorts') {
      const reel = document.querySelector('ytd-reel-video-renderer[is-active]') || document;
      const a = reel.querySelector('a[href^="/@"], a[href^="/channel/UC"]');
      return CP.channelRefFromHref(a?.getAttribute('href'));
    }
    if (kind.type === 'legacy-channel') {
      const canon = document.querySelector('link[rel="canonical"]')?.href || '';
      return /\/(c|user)\//.test(location.pathname) && canon ? CP.channelRefFromHref(canon) : null;
    }
    return null;
  }

  let lastHref = '', timer = null;
  function onNavigate() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    clearInterval(timer);
    const kind = CP.pageKind(location.href).type;
    if (kind === 'other') return show(null);
    let tries = 0;
    timer = setInterval(() => {
      const found = detect();
      if (found || ++tries > 30) { clearInterval(timer); show(found); }
    }, 250);
  }

  // The dot stays on every YouTube page; without a channel the panel opens on Trending.
  let autoTab = false;
  function show(next) {
    ref = next;
    dash.setChannel(next);
    if (!next && dash.state.tab === 'creators') { autoTab = true; dash.setTab('trending'); }
    else if (next && autoTab) { autoTab = false; dash.setTab('creators'); }
    if (state === 'panel' || state === 'full') return;
    setState(settings.showPill ? 'dot' : 'hidden');
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type === 'getChannel') reply({ ref });
    if (msg?.type === 'showPanel') { setState('panel'); reply({ ok: true }); }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.lang?.newValue && changes.lang.newValue !== lang) applyLang(changes.lang.newValue, false);
    if (changes.showPill) { settings.showPill = changes.showPill.newValue !== false; if (!settings.showPill && state === 'dot') setState('hidden'); else if (settings.showPill && state === 'hidden') setState('dot'); }
  });

  chrome.storage.local.get(['country', 'showPill', 'pos', 'lang']).then((s) => {
    settings = { ...settings, ...s, showPill: s.showPill !== false };
    if (s.country) dash.state.country = s.country;
    dash.state.showPill = settings.showPill;
    if (s.lang && s.lang !== lang) applyLang(s.lang, false);
    document.addEventListener('yt-navigate-finish', onNavigate);
    addEventListener('popstate', onNavigate);
    setInterval(onNavigate, 1000);
    onNavigate();
  });
})();
