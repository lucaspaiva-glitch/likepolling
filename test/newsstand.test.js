'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const read = (p) => readFileSync(require.resolve(`../${p}`), 'utf8');
const homepage = read('index.html');
const count = (re) => (homepage.match(re) || []).length;

test('homepage has one strip and one unified Newsstand card with safe fallbacks and no forms or checkout overlay', () => {
  assert.equal(count(/class="pb-strip" href="\/services" data-pb-buy="top"/g), 1);
  assert.equal(count(/class="ns-cta" id="ns-cta" href="\/services" data-pb-buy="newsstand">Get Pocket Bot · €5</g), 1);
  assert.equal(count(/>Newsstand</g), 1);
  assert.equal(count(/<section class="ns"/g), 1);
  const head = homepage.slice(homepage.indexOf('<div class="lp-head">'), homepage.indexOf('id="news-front"'));
  const card = head.slice(head.indexOf('<section class="ns"'), head.indexOf('</section>'));
  assert.ok(head.indexOf('pb-strip') < head.indexOf('<header'));
  assert.ok(head.indexOf('id="newsstand"') > head.indexOf('</header>'));
  assert.ok(card.includes('id="ns-ticker"') && card.includes('class="ns-action"'));
  assert.doesNotMatch(head, /<form|<input|<iframe|wikipedia|Launching on Gumroad/i);
  assert.doesNotMatch(homepage, /gumroad\.com\/js|gumroad\.js/);
  assert.ok(homepage.indexOf('/assets/services.js') < homepage.indexOf('/assets/newsstand.js'));
});

test('the Newsstand styles stay inside the red, white, black and neutral gray palette', () => {
  const styles = read('assets/newsstand.css');
  const hex = new Set(styles.match(/#[0-9a-f]{3,8}\b/gi));
  assert.deepEqual([...hex].sort(), ['#0a0a0a', '#4b5563', '#b91c1c', '#e5e7eb', '#fff']);
  for (const [, rgb] of styles.matchAll(/rgba\((\d+, \d+, \d+)/g)) {
    assert.ok(['255, 255, 255', '229, 231, 235', '10, 10, 10', '185, 28, 28'].includes(rgb), rgb);
  }
});

async function run({ url = '', video = [], ok = true, stored = null } = {}) {
  const element = (extra = {}) => {
    const attributes = {};
    const listeners = {};
    const classes = new Set();
    return {
      children: [], hidden: false, textContent: '', href: '/services', style: { setProperty() {} }, dataset: {},
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle() {} },
      setAttribute(name, value) { attributes[name] = value; },
      getAttribute: (name) => attributes[name] ?? null,
      addEventListener(type, fn) { listeners[type] = fn; },
      click() { listeners.click?.(); },
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      ...extra,
    };
  };
  const ids = Object.fromEntries(['ns-ticker', 'ns-source', 'ns-run', 'ns-sound', 'ns-head', 'ns-tap'].map((id) => [id, element()]));
  ids['ns-motion'] = element({ parentNode: element() });
  const strip = element({ dataset: { pbBuy: 'top' } });
  const cta = element({ dataset: { pbBuy: 'newsstand' } });
  ids['ns-cta'] = cta;
  const personas = ['youtubers', 'artists', 'brands'];
  const pills = personas.map((persona) => element({ dataset: { persona } }));
  const flows = personas.map((flow) => element({ dataset: { flow }, hidden: flow !== 'youtubers' }));
  const played = [];
  const storage = new Map(stored ? [['lp:sound', stored]] : []);
  let contexts = 0;
  class AudioContext {
    constructor() { contexts += 1; }
    createGain() { return { gain: { value: 1 }, connect(to) { this.to = to; } }; }
    createBufferSource() {
      return {
        connect(gain) { this.gain = gain; },
        start() { played.push([this.buffer, this.gain.gain.value, this.gain.to.gain.value]); },
      };
    }
    resume() {}
    async decodeAudioData(name) { return name; }
  }
  vm.runInNewContext(read('assets/newsstand.js'), {
    window: { LP_POCKET_BOT_URL: url, AudioContext },
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    document: {
      getElementById: (id) => ids[id], createElement: () => element(), addEventListener() {},
      querySelectorAll: (selector) => ({ '[data-pb-buy]': [strip, cta], '[data-persona]': pills, '[data-flow]': flows })[selector],
    },
    fetch: async (path) => ({ ok, json: async () => ({ video }), arrayBuffer: async () => path }),
    Intl, encodeURIComponent,
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await settle();
  const click = async (node) => { node.click(); await settle(); };
  return { ...ids, strip, cta, pills, flows, played, storage, click, contexts: () => contexts };
}

test('sound is muted on load, the orb always answers a tap, and other cues wait for the toggle', async () => {
  const page = await run({ video: [{ label: 'Music', count: 1 }] });
  assert.equal(page.contexts(), 0);
  await page.click(page.pills[1]);
  await page.click(page.cta);
  assert.deepEqual(page.played, []);
  await page.click(page['ns-tap']);
  await page.click(page['ns-tap']);
  await page.click(page['ns-sound']);
  assert.equal(page.storage.get('lp:sound'), '1');
  await page.click(page.pills[2]);
  await page.click(page.pills[0]);
  await page.click(page.cta);
  assert.deepEqual(page.played, [
    ['/assets/audio/bubble_wake.mp3', 1, 0.55],
    ['/assets/audio/bubble_tap.mp3', 1, 0.55],
    ['/assets/audio/bubble_absorb.mp3', 0.35, 0.55],
    ['/assets/audio/bubble_done.mp3', 0.5, 0.55],
  ]);
  const restored = await run({ stored: '1' });
  assert.equal(restored['ns-sound'].getAttribute('aria-pressed'), 'true');
  assert.equal(restored.contexts(), 0);
});

test('persona pills swap the preview line and default to YouTubers', async () => {
  assert.match(homepage, /data-flow="youtubers">Drop script or clip → Hook \+ thumbnail brief</);
  assert.match(homepage, /data-persona="youtubers" aria-pressed="true"/);
  assert.match(homepage, /data-flow="artists" hidden>Drop tracks or folder → Clean \+ undo \+ release kit</);
  assert.match(homepage, /data-flow="brands" hidden>Drop company PDF → Copy check \+ 1-page brief</);
  const page = await run();
  await page.click(page.pills[1]);
  assert.deepEqual(page.flows.map((f) => f.hidden), [true, false, true]);
  assert.deepEqual(page.pills.map((p) => p.getAttribute('aria-pressed')), ['false', 'true', 'false']);
});

test('every audio cue is in the repo', () => {
  for (const name of ['wake', 'tap', 'absorb', 'done']) assert.ok(read(`assets/audio/bubble_${name}.mp3`).length);
});

test('a configured Gumroad URL becomes a direct link on both buy CTAs', async () => {
  const url = 'https://lucaspoll.gumroad.com/l/example';
  const page = await run({ url });
  assert.equal(page.strip.href, `${url}?utm_source=lp_top`);
  assert.equal(page.cta.href, `${url}?utm_source=lp_newsstand`);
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
    'Drop your files. Clear brand decisions offline.',
    '€5 once',
    'Get Pocket Bot',
    'Get Pocket Bot · €5',
    'Newsstand',
    'Live · Pocket Bot',
    'Offline brand manager',
    'Drop your files. Get clear brand decisions in seconds.',
    'YouTubers',
    'Artists',
    'Brand Owners',
    'Windows PC installer emailed immediately · Instant VAT receipt',
    'Tap to hear',
    'Sound',
    'Drop script or clip → Hook + thumbnail brief',
    'Drop tracks or folder → Clean + undo + release kit',
    'Drop company PDF → Copy check + 1-page brief',
    '€5 once · Offline · No subscription',
  ]) {
    const row = dictionary.match(new RegExp(`^\\s*"${key.replace(/[.?()+]/g, '\\$&')}": (\\[.*\\]),?$`, 'm'));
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
