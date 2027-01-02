const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const read = (path) => readFileSync(join(__dirname, '..', path), 'utf8');

function fixture(length, direction = 'ltr', instant = true) {
  const document = new EventTarget();
  const window = Object.assign(new EventTarget(), { lpSuppressDeckPreview: () => { suppressions++; } });
  let suppressions = 0;
  let id = 0;
  const frames = new Map(), timers = new Map();
  function node() {
    const el = new EventTarget();
    return Object.assign(el, {
      children: [], dataset: {}, attributes: {}, classList: { add() {} },
      setAttribute(key, value) { this.attributes[key] = value; },
      append(...children) { this.children.push(...children); },
      focus() { document.activeElement = this; },
      click() { if (!this.disabled) this.dispatchEvent(new Event('click')); },
    });
  }
  document.createElement = node;
  const deck = Object.assign(node(), {
    clientWidth: 200, scrollWidth: Math.max(200, length * 100 + 100), scrollLeft: 0,
    after(nav) { this.nextElementSibling = nav; },
    scrollTo({ left, behavior }) {
      this.destination = left;
      if (behavior === 'instant') this.scrollLeft = left;
      this.behavior = behavior;
    },
    getBoundingClientRect() { return { left: 0, right: 200 }; },
  });
  const sign = direction === 'rtl' ? -1 : 1;
  let decodes = 0;
  const images = Array.from({ length }, () => ({
    loading: 'lazy', decode() { decodes++; return Promise.reject(new Error('test decode failure')); },
  }));
  deck.querySelectorAll = () => images;
  deck.children = images.map((img, i) => ({
    getBoundingClientRect: () => ({ left: sign * i * 100 - deck.scrollLeft, right: 200 + sign * i * 100 - deck.scrollLeft }),
    querySelectorAll: () => [img],
  }));
  const mount = { matches: (selector) => selector === '.lp-home > [data-lp-feed]' };
  runInNewContext(read('assets/home-feed.js'), {
    document, window, ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ direction }), matchMedia: () => ({ matches: instant }),
    AbortController, CustomEvent,
    requestAnimationFrame: (fn) => (frames.set(++id, fn), id), cancelAnimationFrame: (key) => frames.delete(key),
    setTimeout: (fn, delay) => (timers.set(++id, { fn, delay }), id), clearTimeout: (key) => timers.delete(key),
  });
  const refresh = (nextDeck = deck) => window.lpHomeFeed.refresh(mount, { deck: nextDeck, title: 'World News Wire', item: 'story' });
  refresh();
  const flush = (queue, run) => { for (const [key, item] of [...queue]) if (queue.delete(key)) run(item); };
  return {
    deck, document, window, images, refresh, countDecodes: () => decodes, countSuppressions: () => suppressions, feed: window.lpHomeFeed,
    paint: () => flush(frames, (fn) => fn()),
    fallback: () => flush(timers, ({ fn, delay }) => { assert.equal(delay, 150); fn(); }),
  };
}

test('fast drags paint and prewarm on the next frame, then settle once', () => {
  const { deck, document, feed, images, paint, fallback } = fixture(8);
  const position = deck.nextElementSibling.children[1];
  const settled = [];
  deck.addEventListener('lp:deck-settled', (event) => {
    assert.equal(event.bubbles, true);
    settled.push(event.detail.index);
  });
  assert.ok(images.every((img) => img.loading === 'eager' && img.decoding === 'async'));
  deck.dispatchEvent(new Event('pointerdown'));
  assert.equal(feed.deckState(deck), 'DRAGGING');
  deck.scrollLeft = 251;
  deck.dispatchEvent(new Event('scroll'));
  paint();
  assert.equal(position.textContent, '4 / 8');
  assert.ok(images.slice(1, 6).every((img) => img.loading === 'eager' && img.decoding === 'async'));
  deck.dispatchEvent(new Event('scrollend'));
  fallback();
  assert.deepEqual(settled, []);
  document.dispatchEvent(new Event('pointerup'));
  assert.equal(feed.deckState(deck), 'SETTLING');
  deck.dispatchEvent(new Event('scrollend'));
  fallback();
  assert.equal(feed.deckState(deck), 'IDLE');
  assert.deepEqual(settled, [3]);
  deck.scrollLeft = 400;
  deck.dispatchEvent(new Event('scroll'));
  fallback();
  assert.equal(feed.deckState(deck), 'IDLE');
  assert.deepEqual(settled, [3, 4]);
});

test('prewarm requests decoding for the whole visible deck without retrying unchanged images on refresh', () => {
  const { images, countDecodes, refresh } = fixture(10);
  assert.ok(images.every((img) => img.loading === 'eager'));
  assert.equal(countDecodes(), 10);
  refresh();
  assert.equal(countDecodes(), 10);
});

test('rapid keyboard and Next input advance from the pending target, not the live rank', () => {
  const { deck, paint } = fixture(10, 'ltr', false);
  const pager = deck.nextElementSibling;
  const [, position, next] = pager.children;
  const right = () => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'ArrowRight' });
    Object.defineProperty(event, 'target', { value: next });
    pager.dispatchEvent(event);
  };
  for (const [i, step] of [right, () => next.click(), right, right].entries()) {
    step();
    assert.equal(deck.destination, (i + 1) * 100);
    deck.scrollLeft = i * 40;
    deck.dispatchEvent(new Event('scroll'));
    paint();
  }
  assert.equal(position.textContent, '2 / 10');
  deck.scrollLeft = 400;
  deck.dispatchEvent(new Event('scrollend'));
  assert.equal(position.textContent, '5 / 10');
});

test('window blur and pointer cancellation release a drag', () => {
  const { deck, window, feed, fallback } = fixture(4);
  deck.dispatchEvent(new Event('pointerdown'));
  window.dispatchEvent(new Event('blur'));
  assert.equal(feed.deckState(deck), 'IDLE');
  deck.dispatchEvent(new Event('pointerdown'));
  deck.dispatchEvent(new Event('scroll'));
  window.dispatchEvent(new Event('pointercancel'));
  assert.equal(feed.deckState(deck), 'SETTLING');
  fallback();
  assert.equal(feed.deckState(deck), 'IDLE');
});

test('a superseded scrollend does not clear the current target or stop the fallback', () => {
  const { deck, feed, fallback } = fixture(10, 'ltr', false);
  const [, position, next] = deck.nextElementSibling.children;
  const settled = [];
  deck.addEventListener('lp:deck-settled', (event) => settled.push(event.detail.index));
  next.click();
  deck.scrollLeft = 40;
  deck.dispatchEvent(new Event('scroll'));
  next.click();
  deck.scrollLeft = 100;
  deck.dispatchEvent(new Event('scrollend'));
  assert.equal(feed.deckState(deck), 'SETTLING');
  assert.deepEqual(settled, []);
  next.click();
  assert.equal(deck.destination, 300);
  fallback();
  assert.equal(feed.deckState(deck), 'IDLE');
  assert.deepEqual(settled, [1]);
  assert.equal(position.textContent, '2 / 10');
  next.click();
  assert.equal(deck.destination, 200);
});

test('lifting the last deck touch ends dragging while a finger outside stays down', () => {
  const { deck, feed, fallback } = fixture(4);
  const finishTouch = (targetTouches, touches) =>
    deck.dispatchEvent(Object.assign(new Event('touchend'), { targetTouches, touches }));
  deck.dispatchEvent(new Event('touchstart'));
  deck.scrollLeft = 80;
  deck.dispatchEvent(new Event('scroll'));
  finishTouch([{}], [{}, {}]);
  assert.equal(feed.deckState(deck), 'DRAGGING');
  finishTouch([], [{}]);
  assert.equal(feed.deckState(deck), 'SETTLING');
  fallback();
  assert.equal(feed.deckState(deck), 'IDLE');
});

test('exactly the six homepage feeds opt in and Creator News stays hidden', () => {
  const html = read('index.html');
  const mounts = [...html.matchAll(/<section\b[^>]*\bdata-lp-feed\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(mounts, ['news-front', 'yt-trending', 'yt-music', 'fashion', 'food', 'gaming']);
  const hiddenNews = html.match(/<section\b[^>]*id="news-wire"[^>]*>/)?.[0];
  assert.match(hiddenNews, /\bhidden\b/);
  assert.match(hiddenNews, /\bdata-world-only="true"/);
});

for (const direction of ['ltr', 'rtl']) test(`pager advances to the last rank and returns in ${direction}`, () => {
  const { deck, refresh, countSuppressions } = fixture(4, direction);
  const pager = deck.nextElementSibling;
  const [prev, position, next] = pager.children;
  assert.equal(pager.attributes['aria-label'], 'Stories in World News Wire');
  assert.equal(prev.attributes['aria-label'], 'Previous story');
  assert.equal(next.attributes['aria-label'], 'Next story');
  assert.equal(prev.disabled, true);
  next.click();
  assert.equal(position.textContent, '2 / 4');
  assert.equal(deck.scrollLeft, direction === 'rtl' ? -100 : 100);
  assert.equal(deck.behavior, 'instant');
  next.click();
  next.click();
  next.click();
  assert.equal(position.textContent, '4 / 4');
  assert.equal(deck.scrollLeft, direction === 'rtl' ? -300 : 300);
  assert.equal(next.disabled, true);
  assert.equal(countSuppressions(), 3);
  prev.click();
  assert.equal(position.textContent, '3 / 4');
  refresh();
  assert.equal(deck.nextElementSibling, pager);
  assert.equal(position.textContent, '1 / 4');
  assert.equal(deck.scrollLeft, 0);
});

test('empty and removed decks hide the pager; unrelated sections are ignored', () => {
  const empty = fixture(0);
  assert.equal(empty.deck.nextElementSibling.hidden, true);
  const { deck, refresh, feed } = fixture(1);
  const pager = deck.nextElementSibling;
  assert.equal(pager.hidden, false);
  assert.ok(pager.children[0].disabled && pager.children[2].disabled);
  refresh(null);
  assert.equal(pager.hidden, true);
  assert.doesNotThrow(() => feed.refresh({ matches: () => false }, { deck: {} }));
});
