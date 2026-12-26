'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const read = (p) => readFileSync(require.resolve(`../${p}`), 'utf8');
const homepage = read('index.html');
const count = (re) => (homepage.match(re) || []).length;

test('homepage has one strip and one Pocket Bot card with safe fallbacks and no forms or checkout overlay', () => {
  assert.equal(count(/class="pb-strip" href="\/services" data-pb-buy="top"/g), 1);
  assert.equal(count(/id="ns-cta" href="\/services" data-pb-buy="newsstand">Launching on Gumroad</g), 1);
  assert.equal(count(/class="ns-card"/g), 1);
  assert.equal(count(/>Futuristic Newsstand</g), 1);
  const head = homepage.slice(homepage.indexOf('<div class="lp-head">'), homepage.indexOf('id="news-front"'));
  assert.ok(head.indexOf('pb-strip') < head.indexOf('<header'));
  assert.ok(head.indexOf('id="newsstand"') > head.indexOf('</header>'));
  assert.doesNotMatch(head, /<form|<input|<iframe|wikipedia/i);
  assert.doesNotMatch(homepage, /gumroad\.com\/js|gumroad\.js/);
  assert.ok(homepage.indexOf('/assets/services.js') < homepage.indexOf('/assets/newsstand.js'));
});

async function run({ url = '', video = [], ok = true } = {}) {
  const element = () => ({
    children: [], hidden: false, textContent: '', href: '/services', style: { setProperty() {} },
    classList: { toggle() {} }, setAttribute() {}, addEventListener() {},
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
  });
  const ids = Object.fromEntries(['ns-cta', 'ns-ticker', 'ns-source', 'ns-run', 'ns-motion'].map((id) => [id, element()]));
  const strip = element();
  strip.dataset = { pbBuy: 'top' };
  ids['ns-cta'].dataset = { pbBuy: 'newsstand' };
  vm.runInNewContext(read('assets/newsstand.js'), {
    window: { LP_POCKET_BOT_URL: url },
    document: {
      getElementById: (id) => ids[id], createElement: element, addEventListener() {},
      querySelectorAll: () => [strip, ids['ns-cta']],
    },
    fetch: async () => ({ ok, json: async () => ({ video }) }),
    Intl, encodeURIComponent,
  });
  await new Promise((resolve) => setImmediate(resolve));
  return { ...ids, strip };
}

test('a configured Gumroad URL becomes a direct link on both buy CTAs', async () => {
  const url = 'https://lucaspoll.gumroad.com/l/example';
  const page = await run({ url });
  assert.equal(page.strip.href, `${url}?utm_source=lp_top`);
  assert.equal(page['ns-cta'].href, `${url}?utm_source=lp_newsstand`);
  assert.equal(page['ns-cta'].textContent, 'Buy Pocket Bot');
});

test('ticker shows video category shares and hides when there is no data', async () => {
  const page = await run({ video: [{ label: 'Gaming', count: 3 }, { label: 'Music', count: 1 }] });
  assert.equal(page['ns-ticker'].hidden, false);
  assert.equal(page.strip.href, '/services');
  assert.match(page['ns-source'].textContent, /United States/);
  const [first] = page['ns-run'].children;
  assert.deepEqual(first.children.map((li) => `${li.children[0]}${li.children[1].textContent}`), ['Gaming 75%', 'Music 25%']);
  assert.equal((await run())['ns-ticker'].hidden, true);
  assert.equal((await run({ ok: false }))['ns-ticker'].hidden, true);
});

test('the media slot stays hidden until there is a clip', () => {
  assert.match(homepage, /<figure class="ns-proof" id="ns-proof" hidden><\/figure>/);
});

test('every new homepage string is translated in all languages', () => {
  const dictionary = read('assets/i18n.js');
  for (const key of [
    'Turn PDFs and market signals into clear brand decisions — offline, on your device.',
    '€5 once · Offline · No subscription',
    'Clear decisions in your pocket.',
    'Launching on Gumroad',
    'Futuristic Newsstand',
    'Buying on your phone? Gumroad emails the Windows PC installer (macOS/mobile coming) right away: one click on your computer. Brand owners get an automatic Gumroad VAT receipt.',
  ]) {
    const row = dictionary.match(new RegExp(`^\\s*"${key.replace(/[.?()]/g, '\\$&')}": (\\[.*\\]),?$`, 'm'));
    assert.ok(row, key);
    assert.equal(JSON.parse(row[1]).filter(Boolean).length, 10, key);
  }
});

test('Pocket Bot checkout taps are counted as pocketbot', async () => {
  const url = 'https://lucaspoll.gumroad.com/l/example';
  const sent = [];
  const clicks = [];
  vm.runInNewContext(read('assets/interest.js'), {
    window: { LP_POCKET_BOT_URL: url },
    location: { pathname: '/about', search: '' },
    navigator: { userAgent: 'Safari', sendBeacon: (path, body) => { sent.push(JSON.parse(body)); return true; } },
    localStorage: { getItem: () => null }, sessionStorage: { getItem: () => null, setItem() {} },
    document: { body: {}, querySelectorAll: () => [], addEventListener: (type, fn) => { if (type === 'click') clicks.push(fn); } },
    MutationObserver: class { observe() {} },
    URL, URLSearchParams,
  });
  const link = { getAttribute: () => `${url}?utm_source=lp_top`, closest: (selector) => selector.startsWith('a[href*=') ? link : null };
  clicks.forEach((fn) => fn({ target: link }));
  assert.deepEqual(sent.map(({ kind, item }) => [kind, item]), [['buy', 'pocketbot']]);
  const { ITEMS } = require('../api/visit');
  assert.ok(ITEMS.buy.includes('pocketbot') && ITEMS.checkout.includes('pocketbot'));
});
