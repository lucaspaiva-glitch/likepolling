const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(require.resolve('../assets/home-widgets.js'), 'utf8');

function setup({ observer = true, hash = '' } = {}) {
  const target = { id: 'section', classList: new Set() };
  const anchor = { id: 'anchor' };
  const document = {
    querySelectorAll: () => [{ dataset: { lpWidget: 'section anchor', src: '/section.js' } }],
    getElementById: (id) => [target, anchor].find((el) => el.id === id),
    createElement: () => ({}),
    head: { appendChild: (script) => scripts.push(script) },
  };
  const scripts = [], seen = [], events = new Map(), location = { hash };
  let notify, disconnected = false;
  class IntersectionObserver {
    constructor(cb, options) {
      notify = cb;
      assert.equal(options.rootMargin, '400px 0px');
    }
    observe(node) { seen.push(node); }
    disconnect() { disconnected = true; }
  }
  const timers = [];
  runInNewContext(source, {
    document, location, IntersectionObserver, window: observer ? { IntersectionObserver } : {},
    addEventListener: (event, fn) => events.set(event, fn),
    removeEventListener: (event) => events.delete(event),
    setTimeout: (fn) => timers.push(fn),
  });
  return { scripts, seen, notify, location, events, target, timers, get disconnected() { return disconnected; } };
}

test('only loads a widget once its anchor approaches the viewport', () => {
  const rig = setup();
  assert.deepEqual(rig.seen.map((el) => el.id), ['anchor']);
  rig.notify([{ isIntersecting: false }]);
  assert.equal(rig.scripts.length, 0);
  rig.notify([{ isIntersecting: true }]);
  rig.notify([{ isIntersecting: true }]);
  assert.equal(rig.scripts.length, 1);
  assert.equal(rig.scripts[0].src, '/section.js');
  assert.equal(rig.disconnected, true);
  assert.equal(rig.events.has('hashchange'), false);
});

test('handles direct anchors, hash changes, missing observers and a script load error', () => {
  for (const options of [{ observer: false }, { hash: '#section' }]) {
    const rig = setup(options);
    assert.equal(rig.scripts.length, 1);
    rig.scripts[0].onerror();
    assert.ok(!rig.target.classList.has('lp-widget-unavailable'), 'first failure retries instead of giving up');
    rig.timers.shift()();
    assert.equal(rig.scripts.length, 2, 'the retry loads the script again');
    rig.scripts[1].onerror();
    assert.ok(rig.target.classList.has('lp-widget-unavailable'));
  }
  const rig = setup();
  rig.location.hash = '#section';
  rig.events.get('hashchange')();
  assert.equal(rig.scripts.length, 1);
});
