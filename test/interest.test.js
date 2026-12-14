const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { READ } = require('../api/visit');

const script = fs.readFileSync(path.join(__dirname, '..', 'assets', 'interest.js'), 'utf8');
function runPage(url, sessionStorage = new Map(), sections = {}) {
  const location = new URL(url, 'https://www.likepolling.com');
  const anchor = { href: 'https://lucaspoll.gumroad.com/l/udjsyu?wanted=true&ref=report' };
  const docEvents = {}, winEvents = {}, observers = [], events = [];
  let raf, now = 0;
  const document = {
    body: {},
    visibilityState: 'visible',
    querySelector: (selector) => sections[selector],
    querySelectorAll: (selector) => selector.includes('gumroad.com') ? [anchor] : [],
    addEventListener: (name, fn) => { docEvents[name] = fn; },
  };
  const timers = {
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { raf = fn; return 1; },
    addEventListener: (name, fn) => { winEvents[name] = fn; },
  };
  vm.runInNewContext(script, {
    URL, URLSearchParams, location, document, window: {}, innerHeight: 800, innerWidth: 400,
    sessionStorage: { getItem: (k) => sessionStorage.get(k), setItem: (k, v) => sessionStorage.set(k, v) },
    navigator: { sendBeacon: (url, body) => { events.push([url, JSON.parse(body)]); return true; } },
    fetch: async (url, options) => {
      if (url === '/api/visit') events.push([url, JSON.parse(options.body)]);
      else return { json: async () => ({ rates: {} }) };
    },
    MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} },
    ...timers,
  });
  return { anchor, document, docEvents, winEvents, observers, events, at: (ms) => { now = ms; }, frame: () => raf() };
}

test('campaigns persist through navigation, decorate replaced checkout links and count only tagged landings', () => {
  const storage = new Map();
  const home = runPage('/?utm_source=YouTube&utm_medium=shorts&utm_campaign=gaming-01&email=a%40b.test', storage);
  assert.deepEqual(home.events.filter(([, b]) => b.kind === 'campaign'), [
    ['/api/visit', { kind: 'campaign', item: 'youtube:shorts:gaming-01' }],
  ]);
  const services = runPage('/services', storage);
  assert.equal(services.events.some(([, b]) => b.kind === 'campaign'), false);
  assert.equal(services.anchor.href, 'https://lucaspoll.gumroad.com/l/udjsyu?wanted=true&ref=report&utm_source=youtube&utm_medium=shorts&utm_campaign=gaming-01');
  services.anchor.href = 'https://lucaspoll.gumroad.com/l/laijtn?wanted=true';
  services.observers[0]();
  assert.equal(new URL(services.anchor.href).searchParams.get('utm_campaign'), 'gaming-01');
  const tiktok = runPage('/services?utm_source=tiktok&utm_medium=video&utm_campaign=a%40b.test', storage);
  assert.equal(new URL(tiktok.anchor.href).searchParams.has('utm_campaign'), false);
  assert.equal(tiktok.events[0][1].item, 'tiktok:video:');
});

test('counts visible section dwell but not below-threshold, hidden, or background time', () => {
  let top = 100, politicsHeight = 0;
  const box = (y, height) => ({ top: y, bottom: y + height, height, width: 400, right: 400, left: 0 });
  const el = (rect) => ({ getBoundingClientRect: rect, getAttribute: () => null });
  const home = runPage('/', new Map(), {
    '#gaming': el(() => box(top, 1800)),
    '#pol-pop': el(() => box(100, politicsHeight)),
  });
  assert.ok(READ.includes('gaming') && READ.includes('politics'));
  home.frame();
  home.at(1200);
  top = 700;
  politicsHeight = 200;
  home.winEvents.scroll();
  home.frame();
  home.at(3300);
  home.document.visibilityState = 'hidden';
  home.docEvents.visibilitychange();
  home.at(12000);
  home.winEvents.pagehide();
  assert.deepEqual(home.events.filter(([, b]) => b.kind === 'read'), [
    ['/api/visit', { kind: 'read', seconds: { gaming: 1, politics: 2 } }],
  ]);
});

test('counts only the channel report while its drawer covers visible homepage sections', () => {
  const rect = { top: 0, bottom: 700, height: 700, width: 400, right: 400, left: 0 };
  let open = false;
  const home = runPage('/', new Map(), {
    '#gaming': { getBoundingClientRect: () => rect, getAttribute: () => null },
    '#search-drawer': { getBoundingClientRect: () => rect, getAttribute: () => String(!open) },
  });
  home.frame();
  home.at(1000);
  open = true;
  home.observers[1]();
  home.frame();
  home.at(4000);
  open = false;
  home.observers[1]();
  home.frame();
  home.at(5000);
  home.winEvents.pagehide();
  assert.deepEqual(home.events.filter(([, b]) => b.kind === 'read'), [
    ['/api/visit', { kind: 'read', seconds: { gaming: 2, 'channel-report': 3 } }],
  ]);
});
