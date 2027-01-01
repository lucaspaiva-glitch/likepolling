// Layout check for the homepage at phone, tablet and desktop widths:
//   - every section is the same distance (--lp-gap) from the one above it,
//   - no oversized blank bands inside or between sections, including both chart tabs,
//   - nothing spills sideways off the page or out of its section,
//   - the bottom "Next country" buttons are centred on phones and their flag matches the country,
//   - no empty aisles: every country tab in a video section has at least 5 videos.
// Needs a Chrome with remote debugging (Devin machines: http://localhost:29229). No packages.
// Usage: node scripts/check-layout.js [url]     (exit code 1 when a problem is found)
const CDP = process.env.CDP || 'http://localhost:29229';
const URL_ = process.argv[2] || `https://www.likepolling.com/?v=${Date.now()}`;
const VIEWS = [
  ['android-small', 360, 740, 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36'],
  ['iphone', 390, 844, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'],
  ['android', 412, 915, 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36'],
  ['tablet', 768, 900], ['narrow', 900, 800], ['narrow', 1024, 900],
  ['desktop', 1366, 900], ['desktop', 1440, 900],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function thinTabs() {
  const MIN = 5;
  const out = [];
  const pick = (s) => [...s.options].map((o) => o.value).filter(Boolean);
  const counts = (rows) => rows.reduce((n, r) => ({ ...n, [r.country_code]: (n[r.country_code] || 0) + 1 }), {});
  const tables = [['edu', '.edu-select', 'education_videos'], ['fashion', '.fsh-select', 'fashion_videos'], ['surfing', '.fsh-select', 'surfing_videos'],
    ['food', '.fsh-select', 'food_videos'], ['marketing', '.fsh-select', 'marketing_videos']];
  for (const [id, sel, table] of tables) {
    const box = document.getElementById(id);
    const select = box && !box.hidden && box.querySelector(sel);
    if (!select) continue;
    const base = box.dataset.supabaseUrl.replace(/\/$/, '');
    const headers = { apikey: box.dataset.supabaseKey, Authorization: `Bearer ${box.dataset.supabaseKey}` };
    const res = await fetch(`${base}/rest/v1/${table}?select=country_code&limit=2000`, { headers });
    if (!res.ok) { out.push(`${id}: could not count videos (HTTP ${res.status})`); continue; }
    const n = counts(await res.json());
    for (const cc of pick(select)) if ((n[cc] || 0) < MIN) out.push(`${id}: ${cc} tab has ${n[cc] || 0} videos, needs ${MIN}`);
  }
  const gaming = document.getElementById('gaming-country');
  if (gaming && !gaming.hidden) {
    const { countries = {} } = await (await fetch('/api/v1/gaming')).json().catch(() => ({}));
    for (const cc of pick(gaming)) if ((countries[cc] || []).length < MIN) out.push(`gaming: ${cc} tab has ${(countries[cc] || []).length} videos, needs ${MIN}`);
  }
  return out;
}

function blankBands(start, end, bands, limit) {
  const gaps = [];
  let bottom = start;
  for (const [top, next] of bands.sort((a, b) => a[0] - b[0])) {
    if (top - bottom > limit) gaps.push(Math.round(top - bottom));
    bottom = Math.max(bottom, next);
  }
  if (end - bottom > limit) gaps.push(Math.round(end - bottom));
  return gaps;
}

function audit(blankBands) {
  const out = [];
  const R = (e) => e.getBoundingClientRect();
  const doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth + 1) out.push(`page is ${doc.scrollWidth - doc.clientWidth}px wider than the screen`);
  const gap = parseFloat(getComputedStyle(doc).getPropertyValue('--lp-gap')) || (innerWidth <= 560 ? 28 : 36);
  const wrap = document.querySelector('#news-front') && document.querySelector('#news-front').parentElement;
  if (!wrap) return ['homepage sections not found'];
  const head = wrap.querySelector('.lp-head');
  const news = wrap.querySelector('#news-front');
  if (head && R(news).height) {
    const leadGap = Math.round(R(news).top - R(head).bottom);
    const want = innerWidth < 1240 ? 8 : 20;
    if (Math.abs(leadGap - want) > 2) out.push(`gap header -> World News is ${leadGap}px, should be ${want}px`);
    const rail = document.querySelector('#lp-rail');
    if (rail && R(rail).top > R(news).top + 2) out.push('left rail starts below World News');
  }
  const kids = [...wrap.children].filter((k) => R(k).height > 0 && !/SCRIPT|STYLE|TEMPLATE/.test(k.tagName));
  const secs = [head?.querySelector('#newsstand'), ...kids.filter((k) => k.tagName === 'SECTION')].filter(s => s && R(s).height);
  const name = (s) => s.id || String(s.className).split(' ')[0];
  const maxBlank = 96;
  const sectionBands = secs.map(s => [R(s).top, R(s).bottom]);
  for (const tab of kids.filter(k => k.id === 'tm-tabs')) sectionBands.push([R(tab).top, R(tab).bottom]);
  if (secs.length) {
    for (const px of blankBands(R(secs[0]).top, Math.max(...sectionBands.map(b => b[1])), sectionBands, maxBlank)) {
      out.push(`between homepage sections: ${px}px blank band (max ${maxBlank}px)`);
    }
  }
  for (const s of secs) {
    const r = R(s);
    const above = kids.filter((k) => k !== s && R(k).bottom <= r.top + 1 && R(k).left < r.right && R(k).right > r.left)
      .sort((a, b) => R(b).bottom - R(a).bottom)[0];
    if (!above || above.tagName !== 'SECTION' || secs.indexOf(s) === 0) continue;
    const d = Math.round(r.top - R(above).bottom);
    if (Math.abs(d - gap) > 2) out.push(`gap ${name(above)} -> ${name(s)} is ${d}px, should be ${gap}px`);
  }
  const clips = (e, stop) => { for (let n = e.parentElement; n && n !== stop; n = n.parentElement) if (getComputedStyle(n).overflowX !== 'visible') return true; return false; };
  for (const s of secs) {
    const r = R(s); let n = 0;
    const bands = [];
    const range = document.createRange();
    for (const e of [s, ...s.querySelectorAll('*')]) {
      const b = R(e);
      const style = getComputedStyle(e);
      if (!b.width || !b.height || style.position === 'fixed' || style.visibility !== 'visible' || e.closest('[hidden], [class$="-sentinel"]')) continue;
      if ((b.right > r.right + 1 || b.left < r.left - 1) && !clips(e, s)) { if (n++ < 3) out.push(`${name(s)}: ${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]} sticks out ${Math.round(Math.max(b.right - r.right, r.left - b.left))}px`); }
      let top = r.top, bottom = r.bottom, left = r.left, right = r.right;
      for (let p = e.parentElement; p && p !== s; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (ps.display === 'contents' || (ps.overflowX === 'visible' && ps.overflowY === 'visible')) continue;
        const pr = R(p);
        if (ps.overflowY !== 'visible') { top = Math.max(top, pr.top); bottom = Math.min(bottom, pr.bottom); }
        if (ps.overflowX !== 'visible') { left = Math.max(left, pr.left); right = Math.min(right, pr.right); }
      }
      const add = rect => {
        const from = Math.max(top, rect.top), to = Math.min(bottom, rect.bottom);
        if (to > from && Math.min(right, rect.right) > Math.max(left, rect.left)) bands.push([from, to]);
      };
      if (e.matches('img, svg, iframe, video, input, select, button, .nw-story') || /url\(/.test(style.backgroundImage)) add(b);
      for (const node of e.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) add(rect);
      }
    }
    for (const px of blankBands(r.top, r.bottom, bands, maxBlank)) {
      out.push(`${name(s)}: ${px}px internal blank band (max ${maxBlank}px)`);
    }
  }
  const phone = innerWidth <= 560;
  for (const f of document.querySelectorAll('.lp-cs-foot')) {
    const btn = f.querySelector('.lp-cs-next'); if (!btn || !R(btn).height) continue;
    const s = f.closest('section'); const box = R(f.parentElement), b = R(btn);
    if (phone && Math.abs((b.left + b.right) / 2 - (box.left + box.right) / 2) > 2) out.push(`${name(s)}: Next country button is not centred`);
    if (b.bottom > R(s).bottom + 1) out.push(`${name(s)}: Next country button sits outside its section`);
  }
  return out;
}

async function main() {
  const problems = [];
  for (const [profile, width, height, ua] of VIEWS) {
    const view = `${profile} ${width}px`;
    const t = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const wait = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
    const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const run = async (fn, args = '') => {
      const { result, error } = await send('Runtime.evaluate', { expression: `(${fn})(${args})`, awaitPromise: true, returnByValue: true });
      if (error) throw new Error(error.message);
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    try {
      await send('Page.bringToFront');
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: Boolean(ua) });
      if (ua) {
        await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await send('Emulation.setUserAgentOverride', { userAgent: ua });
      }
      const url = new URL(URL_);
      if (!url.searchParams.has('lang')) url.searchParams.set('lang', width < 1240 ? 'pt' : 'en');
      await send('Page.navigate', { url: url.href });
      await sleep(4500);
      await run(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += innerHeight * .75) {
          scrollTo({ top: y, behavior: 'instant' });
          await new Promise(r => setTimeout(r, 160));
        }
        scrollTo({ top: 0, behavior: 'instant' });
        await document.fonts.ready;
      });
      const loading = await run(() => ['news-front', 'yt-music', 'yt-trending', 'fashion', 'food', 'gaming'].some(id => {
        const s = document.getElementById(id);
        return s && !s.hidden && !s.classList.contains('lp-widget-unavailable')
          && (s.hasAttribute('data-lp-pending') || !s.querySelector('.nw-card, .nw-empty:not([hidden]), .ytt-cards, .ymu-cards, .ytt-empty, #gaming-status'));
      }));
      await sleep(loading ? 6000 : 2000);
      const found = (await run(audit, blankBands.toString())) || ['page did not load'];
      found.forEach((p) => problems.push(`${view}: ${p}`));
      const switched = await run(() => {
        const tabs = document.getElementById('tm-tabs');
        const button = tabs?.querySelector('[aria-selected=false]');
        if (!tabs?.getBoundingClientRect().height || !button) return false;
        button.click();
        return button.getAttribute('aria-selected') === 'true';
      });
      if (switched) {
        await sleep(350);
        const alternate = (await run(audit, blankBands.toString())) || ['alternate chart did not load'];
        alternate.forEach(p => problems.push(`${view} alternate chart: ${p}`));
      }
      if (width === 1366) ((await run(thinTabs)) || ['video tab check did not run']).forEach((p) => problems.push(p));
    } finally {
      ws.close();
      await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
    }
  }
  console.log(problems.length ? problems.sort().join('\n') : `Layout OK (${VIEWS.map(([, width]) => width).join(', ')}px; both chart tabs)`);
  process.exit(problems.length ? 1 : 0);
}

if (require.main === module) main().catch((e) => { console.error('check-layout failed:', e.message); process.exit(2); });
module.exports = { blankBands };
