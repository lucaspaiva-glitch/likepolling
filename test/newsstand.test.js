'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const read = (p) => readFileSync(require.resolve(`../${p}`), 'utf8');
const homepage = read('index.html');
const count = (re) => (homepage.match(re) || []).length;
const bots = ['lucas', 'walt', 'arnold', 'alan', 'carlos'];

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
  assert.match(homepage, /<script src="\/assets\/services\.js\?v=[^"]+" defer><\/script>/);
  assert.match(card, /href="\/services">Explore Pocket Bot<\/a>/);
  assert.doesNotMatch(card, /Windows PC installer|Instant VAT receipt|Live · Pocket Bot/);
  assert.match(homepage, /<script src="\/assets\/newsstand\.js\?v=[^"]+" defer><\/script>/);
});

test('the Newsstand styles stay inside the red, white, black and neutral gray palette', () => {
  const styles = read('assets/newsstand.css');
  const hex = new Set(styles.match(/#[0-9a-f]{3,8}\b/gi));
  assert.deepEqual([...hex].sort(), ['#0a0a0a', '#4b5563', '#b0000e', '#e5e7eb', '#fff']);
  for (const [, rgb] of styles.matchAll(/rgba\((\d+, \d+, \d+)/g)) {
    assert.ok(['255, 255, 255', '229, 231, 235', '10, 10, 10', '185, 28, 28'].includes(rgb), rgb);
  }
});

test('Newsstand has all five figures and search has Walt and Carlos instead of the old orbs', () => {
  assert.doesNotMatch(homepage + read('assets/newsstand.css'), /(?:pb|ns)-orb\b/);
  assert.ok(homepage.includes('href="/assets/bot-figures.css"'));
  const tap = homepage.match(/id="ns-tap"[\s\S]*?<\/button>/)[0];
  const picker = homepage.match(/class="figure-picker"[\s\S]*?<\/div>/)[0];
  for (const bot of bots) {
    assert.ok(tap.includes(`class="featured" data-figure="${bot}"${bot === 'lucas' ? '' : ' hidden'}>`));
    assert.ok(tap.includes(`/figures/${bot}-body.webp`));
    assert.ok(picker.includes(`data-figure-pick="${bot}" aria-pressed="${bot === 'lucas'}"`));
    assert.ok(picker.includes(`/figures/${bot}-head.webp`));
    assert.ok(picker.includes(`data-no-i18n>${bot[0].toUpperCase() + bot.slice(1)}<`));
    for (const part of ['head', 'body']) {
      const webp = read(`assets/pocket-bot/figures/${bot}-${part}.webp`);
      assert.equal(webp.slice(0, 4), 'RIFF');
      assert.equal(webp.slice(8, 12), 'WEBP');
    }
  }
  const ledge = homepage.match(/class="search-zone"[\s\S]*?id="search-form"/)[0];
  assert.deepEqual([...ledge.matchAll(/class="peek" data-figure="(\w+)"/g)].map((match) => match[1]), ['walt', 'carlos']);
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
  const ids = Object.fromEntries(['ns-ticker', 'ns-source', 'ns-run', 'ns-sound', 'ns-head', 'ns-tap'].map((id) => [id, element()]));
  ids['ns-tap'].setAttribute('aria-pressed', 'false');
  ids['ns-motion'] = element({ parentNode: element() });
  const strip = element({ dataset: { pbBuy: 'top' } });
  const cta = element({ dataset: { pbBuy: 'newsstand' } });
  ids['ns-cta'] = cta;
  const personas = ['youtubers', 'artists', 'brands'];
  const pills = personas.map((persona) => element({ dataset: { persona } }));
  const flows = personas.map((flow) => element({ dataset: { flow }, hidden: flow !== 'youtubers' }));
  const figures = figureNames.map((figure) => element({ dataset: { figure }, hidden: figure !== 'lucas' }));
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
        '#ns-tap .featured': figures, '[data-figure-pick]': picks, '.search-zone .peek': peeks,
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

test('sound is muted on load, the figure always answers a tap, and other cues wait for the toggle', async () => {
  const page = await run({ video: [{ label: 'Music', count: 1 }] });
  assert.equal(page.contexts(), 0);
  await page.click(page.pills[1]);
  await page.click(page.cta);
  assert.deepEqual(page.played, []);
  await page.click(page['ns-tap']);
  assert.equal(page.intros[0].paused, false);
  await page.click(page['ns-tap']);
  assert.equal(page.intros[0].paused, true);
  await page.click(page['ns-sound']);
  assert.equal(page.storage.get('lp:sound'), '1');
  await page.click(page.pills[2]);
  await page.click(page.pills[0]);
  await page.click(page.cta);
  assert.deepEqual(page.played, [
    ['/assets/audio/bubble_absorb.mp3', 0.35, 0.55],
    ['/assets/audio/bubble_done.mp3', 0.5, 0.55],
  ]);
  const restored = await run({ stored: '1' });
  assert.equal(restored['ns-sound'].getAttribute('aria-pressed'), 'true');
  assert.equal(restored.contexts(), 0);
});

test('picking a character updates the active figure and both picker and search reactions expire', async () => {
  const page = await run();
  const thinking = (node) => node.classList.contains('thinking');
  await page.click(page.picks[3]);
  assert.deepEqual(page.figures.map((figure) => figure.hidden), [true, true, true, false, true]);
  assert.deepEqual(page.picks.map((pick) => pick.getAttribute('aria-pressed')), ['false', 'false', 'false', 'true', 'false', 'false']);
  assert.ok(thinking(page.figures[3]));
  await page.click(page.picks[5]);
  assert.equal(page.figures[3].hidden, false);
  assert.equal(page.timers.size, 1);
  await page.click(page.peeks[0]);
  assert.ok(thinking(page.peeks[0]));
  assert.ok(!thinking(page.peeks[1]));
  assert.equal(page.intros.length, 0);
  page.timers.forEach((expire) => expire());
  assert.ok(!thinking(page.figures[3]) && !thinking(page.peeks[0]));
});

test('tapping each bot starts its native intro synchronously and switching stops the previous clip', async () => {
  const page = await run();
  const tap = page['ns-tap'];
  let previous;
  for (const [i, bot] of bots.entries()) {
    await page.click(page.picks[i]);
    if (previous) {
      assert.equal(previous.paused, true);
      assert.equal(previous.currentTime, 0);
      assert.equal(page.figures[i - 1].classList.contains('thinking'), false);
      assert.equal(tap.getAttribute('aria-pressed'), 'false');
    }
    tap.click();
    const clip = page.intros.at(-1);
    assert.equal(clip.paused, false);
    assert.equal(clip.src, `/assets/audio/intro_${bot}.mp3`);
    assert.equal(clip.playsInline, true);
    assert.equal(clip.getAttribute('playsinline'), '');
    assert.equal(clip.preload, 'auto');
    assert.equal(tap.getAttribute('aria-pressed'), 'true');
    assert.equal(page.figures[i].classList.contains('thinking'), true);
    assert.equal(page.timers.size, 0);
    clip.currentTime = 2;
    previous = clip;
  }
  await page.click(page.picks[4]);
  assert.equal(previous.paused, false);
  await page.click(tap);
  assert.equal(previous.paused, true);
  assert.equal(previous.currentTime, 0);
  assert.equal(tap.getAttribute('aria-pressed'), 'false');
  assert.equal(page.figures[4].classList.contains('thinking'), false);
  assert.equal(page.intros.length, bots.length);
});

test('ending, media failure, or rejected playback resets the state without affecting newer playback', async () => {
  let reject;
  const page = await run({ startIntro: () => new Promise((_resolve, fail) => { reject = fail; }) });
  const tap = page['ns-tap'];
  for (const event of ['ended', 'error']) {
    tap.click();
    const clip = page.intros.at(-1);
    clip.currentTime = 2;
    clip.emit(event);
    assert.equal(tap.getAttribute('aria-pressed'), 'false');
    assert.equal(page.figures[0].classList.contains('thinking'), false);
    assert.equal(clip.paused, true);
    assert.equal(clip.currentTime, 0);
  }
  tap.click();
  const interrupted = page.intros.at(-1);
  const rejectInterrupted = reject;
  tap.click();
  tap.click();
  rejectInterrupted(new Error('interrupted'));
  interrupted.emit('ended');
  await page.settle();
  assert.equal(tap.getAttribute('aria-pressed'), 'true');
  reject(new Error('blocked'));
  await page.settle();
  assert.equal(tap.getAttribute('aria-pressed'), 'false');
  assert.equal(page.figures[0].classList.contains('thinking'), false);
});

test('an empty figure list plays nothing and ignores unmatched picks', async () => {
  const page = await run({ figureNames: [] });
  await page.click(page.picks[0]);
  await page.click(page['ns-tap']);
  assert.equal(page.timers.size, 0);
  assert.equal(page.intros.length, 0);
  assert.equal(page['ns-tap'].getAttribute('aria-pressed'), 'false');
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
    'The robot of brand management',
    '€5 once per bot',
    '€5 once per bot. No subscription.',
    'Five personal brand managers. Pick the one that fits your work.',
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
