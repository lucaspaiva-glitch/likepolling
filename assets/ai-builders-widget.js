// AI Builders widget: the most-starred AI projects created on GitHub in the last 7 days (Trending), 30 days and 12 months, with a plain-language
// title and sentence for each, saved weekly by scripts/github-routine.js (GitHub API + Gemini).
//   <section id="ai-builders" data-supabase-url="…" data-supabase-key="sb_publishable_…"></section>
(function () {
  'use strict';
  const mount = document.getElementById('ai-builders');
  if (!mount) return;
  const base = (mount.dataset.supabaseUrl || '').replace(/\/$/, '');
  const key = mount.dataset.supabaseKey || '';
  if (!base || !key) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lang = () => (window.LP_I18N && window.LP_I18N.lang) || 'en';
  const dataLang = (l) => (l === 'en-GB' ? 'en' : l);
  const num = (n) => Number(n).toLocaleString(window.LP_I18N ? window.LP_I18N.locale() : 'en');
  const get = async (path) => { const r = await fetch(`${base}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } }); if (!r.ok) throw new Error(r.status); return r.json(); };
  const tr = (s) => (window.LP_I18N ? window.LP_I18N.t(s) : s);
  const TABS = [['week', 'Trending'], ['month', 'This month'], ['year', 'This year']];
  mount.hidden = true;
  mount.classList.add('aib');
  mount.innerHTML = `
    <div class="fsh-top"><div><h2 class="fsh-h">AI Builders</h2><p class="fsh-p">New AI projects on GitHub, every week, explained in plain words.</p></div></div>
      <section class="ytt"><div class="ytt-head"><h3 class="ytt-title">Top new AI projects</h3><span class="ytt-sym" data-no-i18n>GITHUB</span></div>
        <div class="aib-tabs" role="tablist">${TABS.map(([id, label]) => `<button type="button" class="aia-chip" role="tab" data-tab="${id}" aria-selected="${id === 'week'}" aria-pressed="${id === 'week'}" hidden>${label}</button>`).join('')}</div>
        <ol class="aib-repos" data-no-i18n></ol>
        <p class="ytt-foot" data-foot="week">Most-starred AI projects created on GitHub in the last 7 days. Plain-language titles are written by AI from each project's own description.</p>
        <p class="ytt-foot" data-foot="month" hidden>Most-starred AI projects created on GitHub in the last 30 days.</p>
        <p class="ytt-foot" data-foot="year" hidden>Most-starred AI projects created on GitHub in the last 12 months.</p></section>`;
  const repos = mount.querySelector('.aib-repos');
  const D = {};
  let tab = 'week';
  function paint() {
    const R = D[tab] || [];
    repos.innerHTML = R.map((r, i) => {
      const [owner, name] = r.full_name.split('/');
      const p = r.plain && (r.plain[dataLang(lang())] || r.plain.en);
      const text = p ? p.d : r.description;
      const gh = p && r.description && r.description !== p.d ? `<h4>${esc(tr("In the creator's words"))}</h4><p class="aib-gh">${esc(r.description)}</p>` : '';
      const title = esc(p ? p.t : name);
      return `<li><div class="aib-card" role="button" tabindex="0" aria-expanded="false" aria-controls="aib-pop-${i}"><i>${r.rank}</i><b>${title}<small>${esc(p ? name : owner)}</small></b>${text ? `<span>${esc(text)}</span>` : ''}<em>★ ${num(r.stars)}</em></div>
        <div class="aib-pop" id="aib-pop-${i}" role="region" aria-label="${title}"><button type="button" class="aib-x" aria-label="${esc(tr('Close'))}">×</button>
          <span class="aib-kick">#${r.rank}</span><strong>${title}</strong><span class="aib-repo">${esc(r.full_name)}</span>
          ${text ? `<h4>${esc(tr('What it does'))}</h4><p>${esc(text)}</p>` : ''}${gh}
          <dl class="aib-facts"><div><dt>${esc(tr('GitHub stars'))}</dt><dd>★ ${num(r.stars)}</dd></div>${r.language ? `<div><dt>${esc(tr('Main language'))}</dt><dd>${esc(r.language)}</dd></div>` : ''}</dl>
          <p class="aib-note">${esc(tr('Stars are bookmarks from GitHub users, a rough sign of how popular a project is.'))}</p>
          <a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(tr('Open on GitHub'))} →</a></div></li>`;
    }).join('');
    mount.querySelectorAll('[data-tab]').forEach((b) => { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', on); b.setAttribute('aria-pressed', on); });
    mount.querySelectorAll('[data-foot]').forEach((f) => { f.hidden = f.dataset.foot !== tab; });
  }
  const box = mount.querySelector('.ytt');
  const swipe = window.matchMedia('(max-width: 560px)');
  // Keep the explanation inside the section: open upwards when it would run past the bottom.
  const place = (li) => {
    const pop = li.querySelector('.aib-pop');
    li.classList.remove('up');
    pop.style.maxHeight = '';
    if (swipe.matches || !pop.offsetHeight) return;
    const b = box.getBoundingClientRect();
    pop.style.maxHeight = `${Math.max(240, b.height - 24)}px`;
    if (pop.getBoundingClientRect().bottom > b.bottom - 8) li.classList.add('up');
  };
  const close = (li) => {
    li.classList.remove('open');
    li.firstElementChild.setAttribute('aria-expanded', 'false');
  };
  // Hide an explanation that hover or focus would otherwise keep showing, until the pointer and focus leave it.
  const shut = (li) => {
    close(li);
    if (!li.matches(':hover, :focus-within')) return;
    li.classList.add('shut');
    const reopen = () => { if (!li.matches(':hover, :focus-within')) li.classList.remove('shut'); };
    li.addEventListener('mouseleave', reopen, { once: true });
    li.addEventListener('focusout', () => setTimeout(reopen), { once: true });
  };
  const toggle = (card) => {
    const li = card.closest('li'), open = !li.classList.contains('open');
    repos.querySelectorAll('li.open').forEach(close);
    li.classList.remove('shut');
    if (open) { li.classList.add('open'); card.setAttribute('aria-expanded', 'true'); place(li); } else shut(li);
  };
  repos.addEventListener('click', (e) => {
    const x = e.target.closest('.aib-x');
    if (x) {
      const li = x.closest('li');
      shut(li);
      li.firstElementChild.focus({ preventScroll: true });
      return;
    }
    const c = e.target.closest('.aib-card');
    if (c) return toggle(c);
    // On desktop the preview covers its card, so clicking it pins it open like clicking the card.
    const pop = e.target.closest('.aib-pop');
    if (pop && !e.target.closest('a') && !pop.parentElement.classList.contains('open')) toggle(pop.parentElement.firstElementChild);
  });
  repos.addEventListener('mouseover', (e) => { const li = e.target.closest('li'); if (li && !li.contains(e.relatedTarget)) place(li); });
  repos.addEventListener('focusin', (e) => { const li = e.target.closest('li'); if (li) place(li); });
  repos.addEventListener('keydown', (e) => { const c = e.target.closest('.aib-card'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(c); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') repos.querySelectorAll('li.open, li:hover, li:focus-within').forEach(shut); });
  document.addEventListener('click', (e) => { if (!repos.contains(e.target)) repos.querySelectorAll('li.open').forEach(close); });
  mount.querySelector('.aib-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b && D[b.dataset.tab]) { tab = b.dataset.tab; paint(); } });
  const cols = 'rank,full_name,description,stars,language,url,plain';
  const latest = async (table, filter = '') => {
    const day = (await get(`${table}?select=day${filter}&order=day.desc&limit=1`))[0]?.day;
    return day ? get(`${table}?select=${cols}${filter}&day=eq.${day}&order=rank.asc&limit=10`) : [];
  };
  (async () => {
    try {
      const [w, m, y] = await Promise.all([latest('github_ai_repos_weekly'),
        latest('github_ai_repos_top', '&period=eq.month').catch(() => []), latest('github_ai_repos_top', '&period=eq.year').catch(() => [])]);
      [['week', w], ['month', m], ['year', y]].forEach(([id, rows]) => { if (rows.length) D[id] = rows; });
      if (!D.week) return;
      if (D.month || D.year) mount.querySelectorAll('[data-tab]').forEach((b) => { b.hidden = !D[b.dataset.tab]; });
      paint();
      mount.hidden = false;
    } catch { /* section stays hidden */ }
  })();
  document.addEventListener('lp:lang', () => { if (D.week) paint(); });
})();
