'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const read = (p) => readFileSync(require.resolve(`../${p}`), 'utf8');
const homepage = read('index.html');
const count = (re) => (homepage.match(re) || []).length;
const bots = ['carlos', 'arnold', 'alan'];

test('homepage has one strip and one unified Newsstand card with safe fallbacks and no forms or checkout overlay', () => {
  assert.equal(count(/class="pb-strip" href="\/services" data-pb-buy="top"/g), 1);
  assert.equal(count(/class="ns-cta" id="ns-cta" href="\/services" data-pb-buy="newsstand">Get Pocket Bot · €5</g), 1);
  assert.equal(count(/>Newsstand</g), 1);
  assert.equal(count(/<section class="ns"/g), 1);
  const head = homepage.slice(homepage.indexOf('<div class="lp-head">'), homepage.indexOf('id="news-front"'));
  const card = head.slice(head.indexOf('<section class="ns"'), head.indexOf('</section>'));
  assert.ok(head.indexOf('pb-strip') < head.indexOf('<header'));
  assert.ok(head.indexOf('id="newsstand"') > head.indexOf('</header>'));
  assert.ok(card.includes('class="ns-action"'));
  assert.doesNotMatch(card, /ns-ticker|share-bars|ns-sound|ns-tap|Tap to hear/);
  assert.doesNotMatch(head.replace(/<input[^>]*id="ns-vote-input"[^>]*>/, ''), /<form|<input|<iframe|wikipedia|Launching on Gumroad/i);
  assert.doesNotMatch(homepage, /gumroad\.com\/js|gumroad\.js/);
  assert.ok(homepage.indexOf('/assets/services.js') < homepage.indexOf('/assets/newsstand.js'));
  assert.match(homepage, /<script src="\/assets\/services\.js\?v=[^"]+" defer><\/script>/);
  assert.match(card, /href="\/services">Explore Pocket Bot<\/a>/);
  assert.doesNotMatch(card, /Windows PC installer|Instant VAT receipt|Live · Pocket Bot/);
  assert.match(homepage, /<script src="\/assets\/newsstand\.js\?v=[^"]+" defer><\/script>/);
});

test('the Newsstand styles stay inside the truck palette: neon red on cab maroons with cream accents', () => {
  const styles = read('assets/newsstand.css');
  const hex = new Set(styles.match(/#[0-9a-f]{3,8}\b/gi));
  assert.deepEqual([...hex].sort(), ['#0a0a0a', '#2a0004', '#6e0009', '#d9a7ad', '#ff2a3c', '#fff', '#fff3c8']);
  for (const [, rgb] of styles.matchAll(/rgba\((\d+, \d+, \d+)/g)) {
    assert.ok(['255, 42, 60', '42, 0, 4'].includes(rgb), rgb);
  }
});

test('Newsstand has all three figures and search has Arnold and Carlos instead of the old orbs', () => {
  assert.doesNotMatch(homepage + read('assets/newsstand.css'), /(?:pb|ns)-orb\b/);
  assert.ok(homepage.includes('href="/assets/bot-figures.css"'));
  const tap = homepage.match(/class="ns-figures"[\s\S]*?<\/div>/)[0];
  const picker = homepage.match(/class="figure-picker"[\s\S]*?<\/div>/)[0];
  for (const bot of bots) {
    assert.ok(tap.includes(`class="featured" data-figure="${bot}"${bot === 'carlos' ? '' : ' hidden'}>`));
    assert.ok(tap.includes(`/figures/${bot}-body.webp`));
    assert.ok(picker.includes(`data-figure-pick="${bot}" aria-pressed="${bot === 'carlos'}"`));
    assert.ok(picker.includes(`/figures/${bot}-head.webp`));
    assert.ok(picker.includes(`data-no-i18n>${bot[0].toUpperCase() + bot.slice(1)}<`));
    for (const part of ['head', 'body']) {
      const webp = read(`assets/pocket-bot/figures/${bot}-${part}.webp`);
      assert.equal(webp.slice(0, 4), 'RIFF');
      assert.equal(webp.slice(8, 12), 'WEBP');
    }
  }
  const ledge = homepage.match(/class="search-zone"[\s\S]*?id="search-form"/)[0];
  assert.deepEqual([...ledge.matchAll(/class="peek" data-figure="(\w+)"/g)].map((match) => match[1]), ['arnold', 'carlos']);
  assert.equal((ledge.match(/class="rig live"/g) || []).length, 2);
});

async function run({ url = '', video = [], ok = true, stored = null, figureNames = bots, startIntro = async () => {} } = {}) {
  const element = (extra = {}) => {
    const attributes = {};
    const listeners = {};
    const classes = new Set();
    return {
      children: [], hidden: false, textContent: '', href: '/services', style: { setProperty() {} }, dataset: {},
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle() {}, contains: (c) => classes.has(c) },
      setAttribute(name, value) { attributes[name] = value; },
      getAttribute: (name) => attributes[name] ?? null,
      addEventListener(type, fn) { listeners[type] = fn; },
      emit(type) { listeners[type]?.(); },
      click() { this.emit('click'); },
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      ...extra,
    };
  };
  const ids = Object.fromEntries(['ns-head'].map((id) => [id, element()]));
  const strip = element({ dataset: { pbBuy: 'top' } });
  const cta = element({ dataset: { pbBuy: 'newsstand' } });
  ids['ns-cta'] = cta;
  const personas = ['youtubers', 'artists', 'brands'];
  const pills = personas.map((persona) => element({ dataset: { persona } }));
  const flows = personas.map((flow) => element({ dataset: { flow }, hidden: flow !== 'youtubers' }));
  const figures = figureNames.map((figure) => element({ dataset: { figure }, hidden: figure !== 'carlos' }));
  const picks = [...bots, 'invalid'].map((figurePick) => element({ dataset: { figurePick } }));
  const peeks = [element(), element()];
  const timers = new Set();
  const played = [];
  const intros = [];
  function Audio() {
    const clip = element({
      paused: true, currentTime: 0,
      play() {
        assert.ok(intros.every((item) => item.paused), 'only one intro may play');
        this.paused = false;
        return startIntro();
      },
      pause() { this.paused = true; },
    });
    intros.push(clip);
    return clip;
  }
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
    Audio,
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    document: {
      getElementById: (id) => ids[id], createElement: () => element(), addEventListener() {},
      querySelectorAll: (selector) => ({
        '[data-pb-buy]': [strip, cta], '[data-persona]': pills, '[data-flow]': flows,
        '.ns-figures .featured': figures, '[data-figure-pick]': picks, '.search-zone .peek': peeks,
      })[selector],
    },
    fetch: async (path) => ({ ok, json: async () => ({ video }), arrayBuffer: async () => path }),
    Intl, encodeURIComponent,
    setTimeout: (fn) => { timers.add(fn); return fn; },
    clearTimeout: (fn) => timers.delete(fn),
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await settle();
  const click = async (node) => { node.click(); await settle(); };
  return { ...ids, strip, cta, pills, flows, figures, picks, peeks, played, intros, storage, click, settle, timers, contexts: () => contexts };
}

test('picking a character updates the active figure', async () => {
  const page = await run();
  await page.click(page.picks[2]);
  assert.deepEqual(page.figures.map((figure) => figure.hidden), [true, true, false]);
  assert.deepEqual(page.picks.map((pick) => pick.getAttribute('aria-pressed')), ['false', 'false', 'true', 'false']);
  await page.click(page.picks[3]);
  assert.equal(page.figures[2].hidden, false);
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

test('a configured Gumroad URL becomes a direct link on both buy CTAs', async () => {
  const url = 'https://lucaspoll.gumroad.com/l/example';
  const page = await run({ url });
  assert.equal(page.strip.href, `${url}?utm_source=lp_top`);
  assert.equal(page.cta.href, `${url}?utm_source=lp_newsstand`);
});

test('the media slot stays hidden until there is a clip', () => {
  assert.match(homepage, /<figure class="ns-proof" id="ns-proof" hidden><\/figure>/);
});

test('free channel search shows profile stats and ranked uploads, not graphs', () => {
  const start = homepage.indexOf('    const SHORT_MAX');
  const end = homepage.indexOf('    const syncAt', start);
  const intel = vm.runInNewContext(homepage.slice(start, end) + '\nintel', {
    document: { documentElement: { lang: 'en' }, addEventListener() {} },
    window: {},
    esc: String,
    fmt: String,
  });
  const result = intel({
    profile: { created: '2020-01-04T00:00:00Z', subscribers: 100, views: 380 },
    videos: [{ id: 'first', t: 'First upload', v: 50 }, { id: 'popular', t: 'Popular upload', v: 120 }],
  });
  assert.match(result, /Subscribers[\s\S]+>100</);
  assert.match(result, /Top 5 · last 30 days[\s\S]+Popular upload[\s\S]+First upload/);
  assert.doesNotMatch(result, /<svg|<canvas|ci-chart/);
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
    'One bot, one job: marketing, money, music',
    '€5 once per bot',
    '€5 once per bot. No subscription.',
    'Carlos does your marketing. Arnold is your pocket CFO. Alan does your music.',
    'Vote on the next Pocket Bot',
    'Language Coach',
    'Fitness Coach',
    'Study Buddy',
    'Suggest a different bot…',
    'Suggest',
    'Marketing',
    'CFO',
    '100% local and private. Your files never leave your device.',
    'Explore Pocket Bot',
  ]) {
    const row = dictionary.split('\n').find((line) => line.trimStart().startsWith(`${JSON.stringify(key)}: [`));
    assert.ok(row, key);
    assert.equal(JSON.parse(row.trim().slice(JSON.stringify(key).length + 2, -1)).filter(Boolean).length, 10, key);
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
