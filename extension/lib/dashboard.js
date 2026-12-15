// Creators + channel dashboard, shared by the YouTube
// overlay (content.js, inside a Shadow DOM) and the toolbar popup.
(function (root) {
  'use strict';
  const CP = root.CP;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LOGO = '<svg class="cp-logo" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#b0000e"/><polyline points="5,21 8,19 10.5,20.2 13.5,16.5 15.5,17.6 18.5,12.5 20.5,13.6 23,6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="23" cy="6" r="1.9" fill="#fff"/></svg>';
  const ICON = {
    gear: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.8M8 12.4v1.8M1.8 8h1.8M12.4 8h1.8M3.6 3.6l1.3 1.3M11.1 11.1l1.3 1.3M3.6 12.4l1.3-1.3M11.1 4.9l1.3-1.3"/></svg>',
  };
  const SITE = 'https://www.likepolling.com';

  function Dashboard(container, opts) {
    let t = CP.translator(opts.lang);
    let f = CP.formatter(opts.lang);
    const st = {
      full: false, active: false, settings: false, ref: null, ch: null, sel: null,
      refreshTried: {}, showPill: opts.showPill !== false,
    };
    function setLang(l) { opts.lang = l; t = CP.translator(l); f = CP.formatter(l); render(); }

    // ---------- data ----------
    async function loadChannel(refresh) {
      const ref = st.ref;
      if (!ref) return;
      const key = CP.refKey(ref);
      const prev = st.ch && st.ch.key === key ? st.ch : null;
      const pending = st.ch = { key, status: refresh ? 'refreshing' : 'loading', body: prev?.body || null };
      render();
      const r = await opts.request(`channel?${CP.refQuery(ref)}${refresh ? '&refresh=1' : ''}`, { refresh }).catch(() => ({ ok: false, status: 0 }));
      if (st.ch !== pending) return;
      if (r.ok) st.ch = { key, status: 'ok', body: r.body };
      else if (r.status === 404 && !st.ch.body) st.ch = { key, status: 'nodata', msg: refresh ? r.body?.error : null };
      else st.ch = { key, status: st.ch.body ? 'ok' : 'error', body: st.ch.body, msg: r.body?.error, warn: st.ch.body ? t('offline') : null };
      maybeRefresh();
      render();
    }
    // Saved data older than 6 h is refreshed once, only while the panel is open.
    function maybeRefresh() {
      const b = st.ch?.body;
      if (!st.active || !b?.stale || st.refreshTried[st.ch.key]) return;
      st.refreshTried[st.ch.key] = true;
      loadChannel(true);
    }

    function updateChannel() {
      if (!st.active) return;
      if (st.ref && !st.ch) loadChannel(false);
      else { maybeRefresh(); render(); }
    }

    // ---------- views ----------
    const stat = (label, value, sub, title) => `<div class="cp-stat"${title ? ` title="${esc(title)}"` : ''}><span class="cp-k">${esc(label)}</span><b class="cp-n">${value}</b><span class="cp-s">${esc(sub)}</span></div>`;
    const msg = (text, action) => `<div class="cp-msg"><p>${esc(text)}</p>${action || ''}</div>`;
    const skeleton = (n = 4) => `<div class="cp-skel">${'<i></i>'.repeat(n)}</div>`;

    function graph(videos, cls, label, x0, x1) {
      if (!videos.length) return '';
      const W = 320, H = st.full ? 110 : 64, P = 6;
      const max = Math.max(...videos.map((v) => v.views), 1);
      const pts = videos.map((v) => ({ v, x: P + ((Date.parse(v.published_at) - x0) / Math.max(1, x1 - x0)) * (W - 2 * P), y: H - P - (v.views / max) * (H - 2 * P) }));
      const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const area = `${pts[0].x.toFixed(1)},${H - P} ${line} ${pts[pts.length - 1].x.toFixed(1)},${H - P}`;
      const r = videos.length > 40 ? 1.8 : 2.8;
      const dots = pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${st.sel === p.v.id ? r + 2 : r}" class="${st.sel === p.v.id ? 'on' : ''}"/>`).join('');
      const selP = pts.find((p) => p.v.id === st.sel);
      const marker = selP ? `<line x1="${selP.x.toFixed(1)}" x2="${selP.x.toFixed(1)}" y1="0" y2="${H}" class="cp-mark"/>` : '';
      return `<div class="cp-graph ${cls}"><div class="cp-gh"><span>${esc(label)}</span><span>${t('views')} max ${f.num(max)}</span></div>
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" data-act="graph" data-ids="${esc(pts.map((p) => `${p.x.toFixed(1)}:${p.v.id}`).join(','))}" role="img" aria-label="${esc(label)}">
        ${marker}<polygon points="${area}" class="cp-area"/><polyline points="${line}" class="cp-line"/>${dots}</svg></div>`;
    }

    function creators() {
      if (!st.ref) return msg(t('open_channel'), `<a href="https://www.youtube.com/" target="_blank" rel="noopener">${esc(t('open_yt'))} ↗</a>`);
      const ch = st.ch;
      if (!ch || ch.status === 'loading') return skeleton(5);
      if (ch.status === 'nodata') return msg(ch.msg || t('nodata'), `<button class="cp-btn" data-act="load-now">${t('load_now')}</button>`);
      if (ch.status === 'refreshing' && !ch.body) return msg(t('refreshing'));
      if (ch.status === 'error' && !ch.body) return msg(ch.msg || t('offline'), `<button class="cp-btn ghost" data-act="retry">${t('retry')}</button>`);
      const b = ch.body, c = b.channel, m = b.metrics || {};
      const vids = b.videos || [];
      const x0 = Math.min(...vids.map((v) => Date.parse(v.published_at)), Date.now() - 30 * 864e5);
      const x1 = Math.max(Date.now(), ...vids.map((v) => Date.parse(v.published_at)));
      const longV = vids.filter((v) => !v.shorts_length), shortV = vids.filter((v) => v.shorts_length);
      const sel = vids.find((v) => v.id === st.sel);
      const top = [...vids].sort((a, z) => z.views - a.views).slice(0, st.full ? 5 : 3);
      const status = ch.status === 'refreshing' ? `<span class="cp-live">${t('refreshing')}</span>`
        : b.updated_at ? `<span class="${b.stale ? 'cp-stale' : ''}">${t('updated', { t: f.ago(b.updated_at) })}${b.stale ? ` · ${t('saved')}` : ''}</span>` : '';
      return `<div class="cp-creator">
        <div class="cp-who">${c.avatar ? `<img src="${esc(c.avatar)}" alt="" referrerpolicy="no-referrer">` : '<i class="cp-av"></i>'}
          <div><b>${esc(c.name)}</b><span>${esc(c.handle || '')}${c.country ? ` · ${esc(f.country(c.country))}` : ''}</span></div></div>
        <div class="cp-head"><span class="cp-k">${t('views30')}</span><b class="cp-big">${f.num(m.views_30d)}</b><span class="cp-s">${status}</span></div>
        <div class="cp-stats">
          ${stat(t('subs'), f.num(c.subscribers), t('subs_sub'))}
          ${stat(t('earn'), m.earnings_usd ? `${f.usd(m.earnings_usd.low)}–${f.usd(m.earnings_usd.high)}` : '—', t('earn_sub'), t('earn_note'))}
          ${stat(t('avg'), f.num(m.avg_views_per_video), t('avg_sub'))}
          ${stat(t('comments'), f.num(m.comments_30d), t('last30'))}
        </div>
        ${vids.length ? `<div class="cp-sec"><h3>${t('graph')}</h3>${graph(longV, 'long', t('long'), x0, x1)}${graph(shortV, 'short', t('shorts'), x0, x1)}
          <div class="cp-pick">${sel ? `<a href="https://www.youtube.com/watch?v=${esc(sel.id)}" target="_blank" rel="noopener"><b>${esc(sel.title)}</b><span>${f.num(sel.views)} ${t('views')} · ${f.date(sel.published_at)}</span></a>` : `<span class="cp-s">${t('tap_dot')}</span>`}</div></div>` : ''}
        ${top.length ? `<div class="cp-sec"><h3>${t('top')}</h3><ol class="cp-top">${top.map((v) => `<li><a href="https://www.youtube.com/watch?v=${esc(v.id)}" target="_blank" rel="noopener">
          <img src="https://i.ytimg.com/vi/${esc(v.id)}/mqdefault.jpg" alt="" decoding="async"><span><b>${esc(v.title)}</b><em>${f.num(v.views)} ${t('views')}${v.shorts_length ? ' · Shorts' : ''}</em></span></a></li>`).join('')}</ol></div>` : ''}
        ${ch.warn ? `<p class="cp-warn">${esc(ch.warn)}</p>` : ''}
      </div>`;
    }

    const LANG_NAMES = { en: 'English', pt: 'Português (Brasil)', 'pt-PT': 'Português (Portugal)', es: 'Español', de: 'Deutsch', ru: 'Русский', uk: 'Українська', ko: '한국어', ja: '日本語' };
    function settingsView() {
      return `<div class="cp-settings"><label>${t('language')}<select data-act="lang">${CP.LANGS.map((k) => `<option value="${k}"${k === opts.lang ? ' selected' : ''}>${LANG_NAMES[k]}</option>`).join('')}</select></label>
        <label class="cp-check"><input type="checkbox" data-act="pill"${st.showPill ? ' checked' : ''}> ${t('show_pill')}</label></div>`;
    }

    function render() {
      if (!st.active) return;
      const hud = opts.mode === 'hud';
      const tools = hud
        ? `<button type="button" class="cp-ico cp-collapse" data-act="collapse" aria-controls="cp-panel" aria-expanded="true" title="${t('collapse_panel')}" aria-label="${t('collapse_panel')}"></button>`
        : `${opts.canShowOnPage ? `<button class="cp-btn small" data-act="show-on-page">${t('show_on_page')}</button>` : ''}<button class="cp-ico" data-act="settings" title="${t('settings')}" aria-label="${t('settings')}">${ICON.gear}</button>`;
      const view = st.settings ? settingsView() : creators();
      const report = st.ch?.body?.channel.report_url;
      const scrollTop = container.querySelector('.cp-body')?.scrollTop || 0;
      const footer = hud ? `<button type="button" data-act="settings">${t('settings')}</button><button type="button" data-act="full">${t(st.full ? 'exit_full' : 'full')}</button>` : '<span>likepolling.com</span>';
      const html = `<div class="cp ${hud ? 'hud' : 'popup'}${st.full ? ' full' : ''}" lang="${esc(CP.LOCALE[opts.lang] || 'en')}">
        <header class="cp-bar" data-drag>${LOGO}<span class="cp-name">Creators <i>+</i> <small>by Like Polling</small></span><span class="cp-tools">${tools}</span></header>
        <div class="cp-body">${view}</div>
        <footer class="cp-foot">${footer}${report ? `<a href="${esc(report)}" target="_blank" rel="noopener">${t('report')} ↗</a>` : `<a href="${SITE}" target="_blank" rel="noopener">Like Polling ↗</a>`}</footer>
      </div>`;
      // Re-rendering identical markup would reload every thumbnail and flash the list.
      if (container.__cpHtml === html) return;
      const collapse = '[data-act="collapse"]';
      const focused = container.getRootNode().activeElement;
      const restoreCollapseFocus = focused && container.querySelector(collapse) === focused;
      container.__cpHtml = html;
      container.innerHTML = html;
      if (restoreCollapseFocus) container.querySelector(collapse)?.focus();
      const body = container.querySelector('.cp-body');
      if (body) body.scrollTop = scrollTop;
      opts.onRender?.();
    }

    // ---------- events ----------
    container.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el || !container.contains(el)) return;
      const act = el.dataset.act;
      if (act === 'load-now') loadChannel(true);
      else if (act === 'retry') loadChannel(false);
      else if (act === 'graph') {
        const box = el.getBoundingClientRect();
        const x = ((e.clientX - box.left) / box.width) * 320;
        const pts = el.dataset.ids.split(',').map((s) => { const i = s.indexOf(':'); return { x: +s.slice(0, i), id: s.slice(i + 1) }; });
        const near = pts.reduce((a, p) => (Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a));
        st.sel = near.id; render();
      }
      else if (act === 'settings') { st.settings = !st.settings; render(); }
      else if (act === 'full') { st.full = !st.full; opts.onAction && opts.onAction(st.full ? 'full' : 'panel'); render(); }
      else if (act === 'collapse') {
        const rect = el.getBoundingClientRect();
        const point = e.detail ? { x: e.clientX, y: e.clientY } : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        opts.onAction?.(act, point);
      }
      else if (act === 'show-on-page') opts.onAction?.(act);
    });
    container.addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.act === 'pill') { st.showPill = el.checked; opts.onAction && opts.onAction('pill', el.checked); }
      if (el.dataset.act === 'lang') { setLang(el.value); opts.onAction && opts.onAction('lang', el.value); }
    });

    return {
      setChannel(ref) {
        if (CP.refKey(ref) === CP.refKey(st.ref)) return;
        st.ref = ref; st.sel = null; st.ch = null;
        updateChannel();
      },
      setLang,
      setFull(on) { st.full = !!on; render(); },
      setShowPill(on) { st.showPill = on; render(); },
      activate(on = true) { st.active = on; updateChannel(); },
    };
  }

  CP.Dashboard = Dashboard;
})(typeof globalThis !== 'undefined' ? globalThis : self);
