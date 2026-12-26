(function () {
  'use strict';
  const T = (s) => window.LP_I18N?.t(s) || s;
  const buyUrl = window.LP_POCKET_BOT_URL;
  const cta = document.getElementById('ns-cta');
  if (buyUrl) {
    document.querySelectorAll('[data-pb-buy]').forEach((link) => {
      link.href = `${buyUrl}${buyUrl.includes('?') ? '&' : '?'}utm_source=lp_${link.dataset.pbBuy}`;
    });
    cta.textContent = T('Buy Pocket Bot');
  }

  const ticker = document.getElementById('ns-ticker');
  const source = document.getElementById('ns-source');
  const run = document.getElementById('ns-run');
  const motion = document.getElementById('ns-motion');
  let paused = false;
  let request = 0;

  function label() {
    motion.textContent = T(paused ? 'Play' : 'Pause');
    motion.setAttribute('aria-label', T(paused ? 'Play motion' : 'Pause motion'));
    motion.setAttribute('aria-pressed', String(paused));
  }

  function copy(rows, total, hidden) {
    const list = document.createElement('ul');
    list.className = 'ns-copy';
    if (hidden) list.setAttribute('aria-hidden', 'true');
    const percent = new Intl.NumberFormat(window.LP_I18N?.locale() || 'en-US', { style: 'percent', maximumFractionDigits: 1 });
    list.append(...rows.map((row) => {
      const item = document.createElement('li');
      const share = document.createElement('b');
      share.textContent = percent.format(row.count / total);
      item.append(`${T(row.label)} `, share);
      return item;
    }));
    return list;
  }

  async function load() {
    const current = ++request;
    const country = window.LP_I18N?.country || 'US';
    ticker.hidden = true;
    label();
    let rows = [];
    try {
      const response = await fetch(`/api/share-bars?country=${encodeURIComponent(country)}`);
      if (response.ok) rows = (await response.json()).video || [];
    } catch { /* the ticker stays hidden */ }
    const total = rows.reduce((sum, row) => sum + row.count, 0);
    if (current !== request || !total) return;
    const place = new Intl.DisplayNames([window.LP_I18N?.locale() || 'en-US'], { type: 'region' }).of(country);
    source.textContent = `${T('Video share by category')} · ${place} · ${T("According to YouTube's trending chart")}`;
    run.replaceChildren(copy(rows, total), copy(rows, total, true));
    run.style.setProperty('--duration', `${Math.max(24, rows.length * 4)}s`);
    ticker.hidden = false;
  }

  motion.addEventListener('click', () => {
    paused = !paused;
    ticker.classList.toggle('paused', paused);
    label();
  });
  document.addEventListener('lp:lang', () => {
    if (buyUrl) cta.textContent = T('Buy Pocket Bot');
    load();
  });
  load();
})();
