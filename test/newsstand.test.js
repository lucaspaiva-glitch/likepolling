'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const read = (p) => readFileSync(require.resolve(`../${p}`), 'utf8');
const homepage = read('index.html');
const count = (re) => (homepage.match(re) || []).length;
const bots = ['carlos', 'arnold', 'alan'];

test('homepage has one unified Pocket Bot Shop card with safe fallbacks and no forms or checkout overlay', () => {
  assert.equal(count(/class="pb-strip" href="\/services" data-pb-buy="top"/g), 0);
  assert.match(homepage, /id="ns-cta" href="https:.*data-pb-buy="newsstand">Buy Pocket Bot · €5 once/);
  assert.equal(count(/>The live-trend brain in a €5 bot</g), 1);
  assert.equal(count(/<section class="ns"/g), 1);
  const head = homepage.slice(homepage.indexOf('<div class="lp-head">'), homepage.indexOf('id="news-front"'));
  const card = head.slice(head.indexOf('<section class="ns"'), head.indexOf('</section>'));
  assert.equal(head.includes('pb-strip'), false);
  assert.ok(head.indexOf('<header') < head.indexOf('id="newsstand"'));
  assert.ok(head.indexOf('id="newsstand"') > head.indexOf('</header>'));
  assert.ok(card.includes('class="ns-action"'));
  assert.doesNotMatch(card, /ns-ticker|share-bars|ns-sound|ns-tap|Tap to hear/);
  assert.doesNotMatch(head, /<form|<input|<iframe|ns-vote|Vote on the next Pocket Bot|wikipedia|Launching on Gumroad/i);
  assert.doesNotMatch(homepage, /gumroad\.com\/js|gumroad\.js/);
  assert.ok(homepage.indexOf('/assets/services.js') < homepage.indexOf('/assets/newsstand.js'));
  assert.match(homepage, /<script src="\/assets\/services\.js\?v=[^"]+" defer><\/script>/);
  assert.equal((card.match(/data-pb-buy=/g) || []).length, 1);
  assert.match(card, /Your originals stay with you, so you can try new things without changing them\./);
  assert.doesNotMatch(card, /100% local|never leave|Explore Pocket Bot/);
  assert.doesNotMatch(card, /Windows PC installer|Instant VAT receipt|Live · Pocket Bot/);
  assert.match(homepage, /<script src="\/assets\/i18n\.js\?v=[^"]+"><\/script>/);
  assert.match(homepage, /<script src="\/assets\/newsstand\.js\?v=[^"]+" defer><\/script>/);
  for (const marker of ['id="lp-rail"', 'id="ad-tab"', 'id="ad-pop"', '<span class="lp-truck-cab"', '<span class="lp-truck-back"', '<span class="lp-truck-papers"', 'Sponsored: Machu Picchu Energy']) {
    assert.equal(homepage.includes(marker), false, marker);
  }
});

test('the Newsstand uses the homepage archival paper, carbon ink and signal red palette', () => {
  const styles = read('assets/newsstand.css');
  const card = styles.match(/^\.ns \{([^}]+)\}/m)[1];
  assert.match(homepage, /--red:\s*#c81e1e;/);
  assert.match(homepage, /--ink:\s*#141210;/);
  assert.match(homepage, /--bg:\s*#f4f0e8;/);
  assert.match(homepage, /--paper:\s*#f8f5ef;/);
  assert.match(card, /--pb-red:\s*var\(--red\);/);
  assert.match(card, /--pb-line:\s*var\(--line\);/);
  assert.match(card, /background:\s*var\(--paper\);\s*color:\s*var\(--ink\);/);
});

test('Newsstand has all three figures instead of the old orbs', () => {
  assert.doesNotMatch(homepage + read('assets/newsstand.css'), /(?:pb|ns)-orb\b/);
  assert.match(homepage, /href="\/assets\/bot-figures\.css(?:\?v=[^"]+)?"/);
  const tap = homepage.match(/class="ns-figures"[\s\S]*?<\/div>/)[0];
  const picker = homepage.match(/class="figure-picker"[\s\S]*?<\/div>/)[0];
  assert.match(picker, /Single-track cleanup, mixing advice, short tunes/);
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
  const cta = element({ dataset: { pbBuy: 'newsstand' } });
  ids['ns-cta'] = cta;
  const personas = ['youtubers', 'artists', 'brands'];
  const pills = personas.map((persona) => element({ dataset: { persona } }));
  const flows = personas.map((flow) => element({ dataset: { flow }, hidden: flow !== 'youtubers' }));
  const figures = figureNames.map((figure) => element({ dataset: { figure }, hidden: figure !== 'carlos' }));
  const picks = [...bots, 'invalid'].map((figurePick) => {
    const pick = element({ dataset: { figurePick } });
    pick.setAttribute('aria-pressed', String(figurePick === 'carlos'));
    return pick;
  });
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
        '[data-pb-buy]': [cta], '[data-persona]': pills, '[data-flow]': flows,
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
  return { ...ids, cta, pills, flows, figures, picks, peeks, played, intros, storage, click, settle, timers, contexts: () => contexts };
}

test('picking a character updates the active figure', async () => {
  const page = await run();
  await page.click(page.picks[2]);
  assert.deepEqual(page.figures.map((figure) => figure.hidden), [true, true, false]);
  assert.deepEqual(page.picks.map((pick) => pick.getAttribute('aria-pressed')), ['false', 'false', 'true', 'false']);
  await page.click(page.picks[3]);
  assert.equal(page.figures[2].hidden, false);
});

test('the shop has a short description for each bot and no duplicate persona pitch', () => {
  const card = homepage.slice(homepage.indexOf('<section class="ns"'), homepage.indexOf('</section>', homepage.indexOf('<section class="ns"')));
  assert.equal((card.match(/<h[1-6][ >]/g) || []).length, 1);
  assert.doesNotMatch(card, /data-flow=|data-persona=|ns-vote/);
  for (const description of ['Hooks, copy, creative briefs', 'Prices, profit, money math', 'Single-track cleanup, mixing advice, short tunes']) {
    assert.ok(homepage.includes('<small>' + description + '</small>'));
  }
});

test('shop and online chat disclose what the bots can actually access and send', () => {
  assert.match(homepage, /Ask for current YouTube charts, headlines or the latest country stats\./);
  assert.match(homepage, /public YouTube video or recent titles from a channel/);
  assert.match(homepage, /original files stay untouched\. Online chat can send excerpts or summaries to the AI/);
  const api = read('api/pocket-bot-chat.js');
  assert.match(api, /not private or blocked videos or full channel catalogs/);
  assert.match(api, /Original files stay untouched\. Online chat can send excerpts or summaries from files to the AI/);
  assert.doesNotMatch(homepage, /Teach it any YouTube video or channel|Like Polling scans YouTube, news and markets|Song fixes, mixing, mastering/);
});

test('a configured Gumroad URL becomes a direct link on the shop CTA', async () => {
  const url = 'https://lucaspoll.gumroad.com/l/example';
  const page = await run({ url });
  assert.equal(page.cta.href, `${url}?utm_source=lp_newsstand&variant=Carlos%20%E2%80%94%20Marketing`);
  await page.click(page.picks[1]);
  assert.equal(page.cta.href, `${url}?utm_source=lp_newsstand&variant=Arnold%20%E2%80%94%20Pocket%20CFO`);
  await page.click(page.picks[2]);
  assert.equal(page.cta.href, `${url}?utm_source=lp_newsstand&variant=Alan%20%E2%80%94%20Music%20%26%20Sound`);
  await page.click(page.picks[3]);
  assert.equal(page.cta.href, `${url}?utm_source=lp_newsstand&variant=Alan%20%E2%80%94%20Music%20%26%20Sound`);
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
    'Pocket Bot Shop',
    'The live-trend brain in a €5 bot',
    'This live data is the brain.',
    'Live · Pocket Bot',
    'Offline brand manager',
    'Drop your files. Get clear brand decisions in seconds.',
    'YouTubers',
    'Artists',
    'Brand Owners',
    'Windows PC installer emailed immediately · Instant VAT receipt',
    'Tap to hear',
    'Sound',
    'Feed it your videos or whole channel — it learns your niche and gets smarter over time',
    'Feed it your videos or whole channel — it learns your sound and gets smarter every release',
    'Feed it your videos or whole channel — it learns your market and gets smarter every campaign',
    '€5 once · Offline · No subscription',
    'One bot, one job: marketing, finance, sound engineering',
    '€5 once per bot',
    '€5 once per bot. No subscription.',
    'Carlos does your marketing. Arnold is your pocket CFO. Alan is your Sound Engineer.',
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


test('the brain headline is translated in every language', () => {
  const dictionary = read('assets/i18n.js');
  const row = dictionary.split('\n').find((line) => line.trimStart().startsWith('"The live-trend brain in a €5 bot": ['));
  assert.ok(row);
  assert.equal(JSON.parse(row.trim().slice(JSON.stringify('The live-trend brain in a €5 bot').length + 2, -1)).filter(Boolean).length, 10);
  assert.doesNotMatch(dictionary, /"Newsstand":/);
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
  const link = { getAttribute: () => `${url}?utm_source=lp_newsstand`, closest: (selector) => selector.startsWith('a[href*=') ? link : null };
  clicks.forEach((fn) => fn({ target: link }));
  assert.deepEqual(sent.map(({ kind, item }) => [kind, item]), [['buy', 'pocketbot']]);
  const { ITEMS } = require('../api/visit');
  assert.ok(ITEMS.buy.includes('pocketbot') && ITEMS.checkout.includes('pocketbot'));
});
