const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const CP = require('../extension/lib/core.js');

const content = readFileSync(join(__dirname, '../extension/content.js'), 'utf8');

async function loadExtension() {
  const element = () => ({
    style: {}, addEventListener() {}, append() {}, appendChild() {}, setAttribute() {},
  });
  const listeners = {};
  const wrap = element();
  const dot = element();
  const panel = element();
  const shadow = { querySelector: (selector) => selector === '.wrap' ? wrap : element() };
  const window = {};
  window.top = window;
  const location = new URL('https://www.youtube.com/@First');
  let renderedRef, active, onMessage, retry;
  let videoId, owner;
  let callCount = 0;
  const elements = [{ ...element(), attachShadow: () => shadow }, dot, panel];

  runInNewContext(content, {
    CP: { ...CP, Dashboard: () => ({
      setChannel: (ref) => { renderedRef = ref; },
      activate: (on) => { active = on; },
      setFull() {},
      setShowPill() {},
    }) },
    window, location, navigator: { language: 'en' },
    innerWidth: 1360, innerHeight: 900,
    FontFace: class { load() { return Promise.resolve(); } },
    document: {
      fonts: { add() {} },
      documentElement: element(),
      getElementById: () => null,
      createElement: () => elements[callCount++],
      addEventListener: (type, fn) => { listeners[type] = fn; },
      querySelector: (selector) => selector === 'ytd-watch-flexy'
        ? { getAttribute: () => videoId }
        : { getAttribute: () => owner },
    },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    setInterval: (fn) => { retry = fn; return 1; },
    clearInterval: () => { retry = null; },
    chrome: {
      runtime: {
        getURL: (path) => path,
        onMessage: { addListener: (fn) => { onMessage = fn; } },
      },
      storage: {
        local: { get: async () => ({}) },
        onChanged: { addListener() {} },
      },
    },
  });
  await new Promise(setImmediate);
  return {
    panelOpen: () => active && panel.style.display === 'block',
    launcherVisible: () => !dot.hidden && wrap.style.display === 'block',
    ref: () => renderedRef,
    open: () => onMessage({ type: 'showPanel' }, null, () => {}),
    updateVideo(id, channel) { videoId = id; owner = channel; },
    goBackTo(url) { location.href = url; listeners.popstate(); },
    retry: () => retry?.(),
  };
}

test('Back restores the open panel once matching video metadata arrives', async () => {
  const hud = await loadExtension();
  hud.open();
  assert.equal(hud.panelOpen(), true);
  hud.updateVideo('outgoing', '/@First');
  hud.goBackTo('https://www.youtube.com/watch?v=incoming');
  assert.equal(hud.ref(), null);
  assert.equal(hud.panelOpen(), false);
  assert.equal(hud.launcherVisible(), false);

  hud.updateVideo('incoming', '/@Second');
  hud.retry();
  assert.deepEqual(hud.ref(), { handle: 'Second' });
  assert.equal(hud.panelOpen(), true);
});

test('Back keeps an open panel when matching metadata is already available, but not across the homepage', async () => {
  const hud = await loadExtension();
  hud.open();
  hud.updateVideo('incoming', '/@Second');
  hud.goBackTo('https://www.youtube.com/watch?v=incoming');
  assert.equal(hud.panelOpen(), true);
  assert.deepEqual(hud.ref(), { handle: 'Second' });

  hud.goBackTo('https://www.youtube.com/');
  assert.equal(hud.panelOpen(), false);
  assert.equal(hud.launcherVisible(), false);
  hud.goBackTo('https://www.youtube.com/@Third');
  assert.equal(hud.launcherVisible(), true);
  assert.equal(hud.panelOpen(), false);
});
