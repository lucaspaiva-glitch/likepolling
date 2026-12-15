const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const asset = (name) => fs.readFileSync(path.join(__dirname, '../assets', name), 'utf8');

test('caption mode fits the player to the frame without the crop used for silent previews', () => {
  const style = {};
  vm.runInNewContext(asset('video-thumbs.js'), {
    window: {},
    addEventListener() {},
    document: { createElement: () => style, head: { appendChild() {} } },
    matchMedia: (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
  });
  const rules = style.textContent.match(/\.lp-prev\.cc\s*\{([^}]+)\}/)[1];
  const scale = Number(rules.match(/transform:\s*scale\(([^)]+)\)/)[1]);
  for (const [offset, size] of [['left', 'width'], ['top', 'height']]) {
    assert.equal(parseFloat(rules.match(new RegExp(`\\b${offset}:\\s*([^;]+)`))[1]), 0);
    assert.equal(parseFloat(rules.match(new RegExp(`\\b${size}:\\s*([^;]+)%`))[1]) * scale, 100);
  }
  for (const name of ['swipe.css', 'trending-widget.css', 'education-widget.css']) {
    for (const match of asset(name).matchAll(/([^{}]+)\{[^{}]+\}/g)) {
      for (const selector of match[1].split(',').filter((s) => s.includes('.lp-prev'))) {
        assert.match(selector, /\.lp-prev:not\(\.cc\)/, name);
      }
    }
  }
});

test('preview captions normalize font size and retry without forcing a language track', () => {
  const source = asset('video-thumbs.js').replace('  function start(', '  window.previewCaptions = previewCaptions;\n  function start(');
  const window = {};
  const pending = new Set();
  const messages = [];
  vm.runInNewContext(source, {
    window, addEventListener() {},
    document: { createElement: () => ({}), head: { appendChild() {} } },
    matchMedia: (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
    setTimeout: (callback) => (pending.add(callback), callback),
    clearTimeout: (callback) => pending.delete(callback),
  });
  let bounds = { width: 300, height: 533 };
  const f = {
    classList: { toggle() {} },
    getBoundingClientRect: () => bounds,
    contentWindow: { postMessage: (msg) => messages.push(JSON.parse(msg)) },
  };
  const caption = window.previewCaptions(f, { setAttribute() {} });
  const font = () => messages.filter((m) => m.args[1] === 'fontSize').at(-1).args[2];
  caption.toggle(true);
  assert.equal(messages[0].func, 'loadModule');
  assert.ok(font() > 0, 'small landscape content needs a larger font');
  caption.update({ videoContentRect: { width: 300, height: 533 } });
  assert.ok(font() < 4, 'portrait content uses a larger default');
  bounds = { width: 686, height: 386 };
  caption.size();
  assert.ok(font() < 0, 'large desktop cards need a smaller font');
  assert.ok(pending.size > 0);
  [...pending][0]();
  assert.equal(messages.filter((m) => m.func === 'loadModule').length, 2);
  assert.ok(!messages.some((m) => m.args[1] === 'track'));
  caption.toggle(false);
  assert.equal(messages.at(-1).func, 'unloadModule');
  assert.equal(pending.size, 0);
});

function thumbnailPreview(mouse) {
  function node() {
    const attrs = new Map(), classes = new Set(), listeners = new Map();
    return {
      dataset: {},
      isConnected: true,
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle() {} },
      getAttribute: (name) => attrs.get(name),
      setAttribute: (name, value) => attrs.set(name, value),
      addEventListener: (event, listener) => listeners.set(event, listener),
      dispatch: (event, data) => listeners.get(event)(data),
      remove() { this.isConnected = false; },
    };
  }
  const messages = [], timers = [], frames = [];
  const events = new Map(), documentEvents = new Map();
  const [iframe, veil, controls, sound, cc, bar, img, mute] = Array.from({ length: 8 }, node);
  controls.children = [sound, cc];
  bar.querySelector = (selector) => selector === 'img' ? img : mute;
  iframe.contentWindow = { postMessage: (message) => messages.push(JSON.parse(message).func) };
  const box = {
    isConnected: true,
    closest: () => null,
    getClientRects: () => [1],
    querySelector(selector) {
      if (selector === 'img') return { src: 'https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg', after() {} };
      if (selector === '.lp-prev' && iframe.isConnected) return iframe;
      if (selector === '.lp-snd[aria-pressed="true"]' && sound.getAttribute('aria-pressed') === 'true') return sound;
      return null;
    },
    querySelectorAll: () => [iframe, veil, controls],
  };
  let intersection;
  class IntersectionObserver {
    constructor(callback) { intersection = callback; }
    observe() {}
    disconnect() {}
  }
  const elements = { iframe: [iframe], span: [veil, controls], div: [bar] };
  const document = {
    hidden: false,
    body: { appendChild() {} },
    head: { appendChild() {} },
    createElement: (tag) => elements[tag]?.shift() || node(),
    querySelectorAll: () => [],
    addEventListener: (event, listener) => documentEvents.set(event, listener),
  };
  const window = { IntersectionObserver };
  const source = asset('video-thumbs.js').replace('  if (mouse) {\n    // With the sound on', '  window.startPreview = (el) => { start(el); watch(el); };\n  if (mouse) {\n    // With the sound on');
  vm.runInNewContext(source, {
    window, document, IntersectionObserver, navigator: {}, location: { origin: 'https://example.com' },
    MutationObserver: class { observe() {} },
    matchMedia: (query) => ({ matches: mouse && query.includes('hover: hover') }),
    addEventListener: (event, listener) => events.set(event, listener),
    removeEventListener: (event) => events.delete(event),
    setTimeout: (callback) => timers.push(callback), clearTimeout() {},
    setInterval() {}, clearInterval() {},
    requestAnimationFrame: (callback) => frames.push(callback),
  });
  const notify = (info) => events.get('message')({ source: iframe.contentWindow, data: JSON.stringify({ info }) });
  return {
    iframe, messages, notify,
    start(audible) {
      window.startPreview(box);
      timers.shift()();
      notify({ playerState: 1, muted: true });
      if (audible) {
        controls.dispatch('click', { preventDefault() {}, stopPropagation() {}, target: { closest: () => sound } });
        notify({ playerState: 1, muted: false });
      }
      messages.length = 0;
    },
    blur() { events.get('blur')(); },
    hide() { document.hidden = true; },
    show() { document.hidden = false; },
    visibilitychange() { documentEvents.get('visibilitychange')(); },
    pick() { events.get('scroll')(); frames.shift()(); },
    outOfView() { intersection([{ target: box, isIntersecting: false }]); },
  };
}

test('touch tab hiding stops muted previews and keeps audible previews', () => {
  for (const audible of [false, true]) {
    const player = thumbnailPreview(false);
    player.start(audible);
    player.hide();
    player.visibilitychange();
    assert.equal(player.iframe.isConnected, audible);
  }
});

test('touch viewport selection keeps an audible preview while hidden', () => {
  const player = thumbnailPreview(false);
  player.start(true);
  player.hide();
  player.pick();
  assert.equal(player.iframe.isConnected, true);
});

test('touch tab return resumes an audible preview paused while hidden, but not a muted preview', () => {
  for (const audible of [false, true]) {
    const player = thumbnailPreview(false);
    player.start(audible);
    player.hide();
    player.visibilitychange();
    if (audible) player.notify({ playerState: 2 });
    assert.deepEqual(player.messages, []);
    player.show();
    player.visibilitychange();
    assert.deepEqual(player.messages, audible ? ['playVideo'] : []);
  }
});

test('desktop blur and tab hiding stop muted previews and keep audible previews', () => {
  for (const event of ['blur', 'visibilitychange']) {
    for (const audible of [false, true]) {
      const player = thumbnailPreview(true);
      player.start(audible);
      if (event === 'visibilitychange') player.hide();
      player[event]();
      assert.equal(player.iframe.isConnected, audible, event);
    }
  }
});

test('a hidden YouTube pause neither mutes nor removes the preview', () => {
  for (const outOfView of [false, true]) {
    const player = thumbnailPreview(true);
    player.start(true);
    if (outOfView) player.outOfView();
    player.hide();
    player.notify({ playerState: 2 });
    assert.equal(player.iframe.isConnected, true);
    assert.deepEqual(player.messages, []);
  }
});
