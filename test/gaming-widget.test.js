const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
function option(text, value) { Object.assign(this, { text, value, setAttribute() {} }); }
const node = () => ({
  children: [],
  get firstElementChild() { return this.children[0]; },
  get lastElementChild() { return this.children.at(-1); },
  setAttribute() {},
  append(...children) { this.children.push(...children); },
  replaceChildren(...children) { this.children = children; },
});

test('Gaming fetches the snapshot even without AbortSignal.timeout', async () => {
  const source = readFileSync(join(__dirname, '../assets/gaming.js'), 'utf8');
  const requests = [];
  const status = {}, section = { setAttribute(name, value) { this[name] = value; } };
  await runInNewContext(source, {
    AbortSignal: function AbortSignal() {},
    document: { getElementById: (id) => ({ 'gaming-status': status, gaming: section }[id] || {}) },
    fetch: async (url, { signal }) => {
      requests.push({ url, signal });
      return { ok: false };
    },
  });
  assert.deepEqual(requests, [{ url: '/api/v1/gaming', signal: undefined }]);
  assert.equal(status.textContent, 'The Gaming Index is unavailable right now.');
  assert.equal(section.hidden, '');
});

test('Gaming thumbnails are wired for in-place video previews on desktop and touch', () => {
  const thumbs = readFileSync(join(__dirname, '../assets/video-thumbs.js'), 'utf8');
  const css = readFileSync(join(__dirname, '../assets/gaming.css'), 'utf8');
  const js = readFileSync(join(__dirname, '../assets/gaming.js'), 'utf8');
  assert.match(thumbs, /const SEL = '[^']*\.gaming-thumb[^']*';/);
  assert.match(css, /\.gaming-thumb\s*\{[^}]*position:\s*relative/);
  assert.match(js, /element\('span', 'gaming-thumb'\)/);
  assert.match(js, /link\.target = '_blank';/);
  assert.match(js, /link\.rel = 'noopener';/);
});

test('Gaming lists only countries with at least 5 videos, so empty Russia and China tabs stay hidden', async () => {
  const source = readFileSync(join(__dirname, '../assets/gaming.js'), 'utf8');
  const options = [];
  const elements = { 'gaming-videos': node(), 'gaming-asof': node() };
  const select = { replaceChildren: (...children) => options.push(...children.map((o) => o.value)), addEventListener() {} };
  const row = { rank: 1, video_id: 'abc', title: 'T', channel_title: 'C', view_count: 1, fetched_at: '2026-12-15T00:00:00Z' };
  const countries = { US: Array(6).fill(row), BR: Array(5).fill(row), JP: Array(4).fill(row), RU: [], CN: [] };
  await runInNewContext(source, {
    Intl,
    AbortSignal: function AbortSignal() {},
    Option: option,
    document: {
      getElementById: (id) => (id === 'gaming-country' ? select : elements[id] || {}), createElement: node, addEventListener() {},
    },
    fetch: async () => ({ ok: true, json: async () => ({ countries }) }),
  });
  assert.deepEqual(options, ['BR', 'US']);
  assert.equal(select.value, 'US');
});

test('Gaming joins the phone carousel and starts at the first rank on a country change', async () => {
  const source = readFileSync(join(__dirname, '../assets/gaming.js'), 'utf8');
  const swipe = readFileSync(join(__dirname, '../assets/swipe.css'), 'utf8');
  const thumbs = readFileSync(join(__dirname, '../assets/video-thumbs.js'), 'utf8');
  assert.match(thumbs, /const VIDEO_ROWS = '[^']*\.gaming-videos/);
  assert.match(swipe, /\.gaming-videos:where\(:not\(\[data-lp-deck\]\)\)[^{]*\{[^}]*touch-action: pan-y/);
  assert.match(swipe, /\.gaming-videos > li\s*\{[^}]*scroll-snap-align: center/);
  let change, changeLanguage;
  const list = node();
  const status = {}, asof = node();
  const select = { ...node(), addEventListener(_, fn) { change = fn; } };
  const root = { lang: 'en' };
  const rows = (code) => Array.from({ length: 5 }, (_, i) => ({
    rank: i + 1, title: code + i, video_id: code + i, channel_title: code,
    view_count: i === 0 ? 123456 : null,
    fetched_at: code === 'US' ? '2026-12-15T00:00:00Z' : '2026-12-14T22:30:00-03:00',
  }));
  await runInNewContext(source, {
    Intl, AbortSignal, Option: option,
    LP_I18N: { t: (s) => root.lang === 'pt-BR'
      ? s.replace('views', 'visualizações').replace('on YouTube’s chart', 'no ranking do YouTube').replace('As of', 'Às')
      : s },
    document: {
      documentElement: root,
      addEventListener(_, fn) { changeLanguage = fn; },
      getElementById: (id) => ({
        'gaming-country': select, 'gaming-videos': list, 'gaming-status': status, 'gaming-asof': asof,
      }[id] || {}),
      createElement: node,
    },
    fetch: async () => ({ ok: true, json: async () => ({ countries: { US: rows('US'), BR: rows('BR') } }) }),
  });
  assert.equal(asof.textContent, 'As of 00:00 UTC');
  assert.equal(status.hidden, true);
  list.scrollLeft = 300;
  select.value = 'BR';
  change();
  assert.equal(asof.textContent, 'As of 01:30 UTC');
  assert.equal(list.scrollLeft, 0);
  assert.deepEqual(list.children.map((li) => {
    const [[thumb, details]] = li.children.map((link) => link.children);
    return [thumb.children[1].textContent, details.children[1].textContent];
  }), [['01', 'BR0'], ['02', 'BR1'], ['03', 'BR2'], ['04', 'BR3'], ['05', 'BR4']]);
  const first = list.children[0];
  root.lang = 'pt-BR';
  list.scrollLeft = 19;
  changeLanguage();
  assert.equal(select.value, 'BR');
  assert.equal(select.children[0].text, 'Brasil');
  assert.equal(list.children[0], first);
  assert.equal(list.scrollLeft, 19);
  assert.equal(asof.textContent, 'Às 01:30 UTC');
  assert.equal(first.firstElementChild.lastElementChild.children[0].textContent, '#1 no ranking do YouTube');
  assert.equal(first.firstElementChild.lastElementChild.children[2].textContent, 'BR · 123.456 visualizações');
  assert.equal(list.children[1].firstElementChild.lastElementChild.children[2].textContent, 'BR');
  root.lang = 'not_a_locale';
  assert.doesNotThrow(changeLanguage);
  assert.equal(select.value, 'BR');
  assert.equal(select.children[0].text, 'Brazil');
  assert.equal(first.firstElementChild.lastElementChild.children[2].textContent, 'BR · 123,456 views');
});
