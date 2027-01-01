const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const read = (path) => readFileSync(join(__dirname, '..', path), 'utf8');

function fixture(length, direction = 'ltr') {
  const document = new EventTarget();
  const window = { lpSuppressDeckPreview: () => { suppressions++; } };
  let suppressions = 0;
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
    scrollTo({ left, behavior }) { this.scrollLeft = left; this.behavior = behavior; },
    getBoundingClientRect() { return { left: 0, right: 200 }; },
  });
  const sign = direction === 'rtl' ? -1 : 1;
  deck.children = Array.from({ length }, (_, i) => ({
    getBoundingClientRect: () => ({ left: sign * i * 100 - deck.scrollLeft, right: 200 + sign * i * 100 - deck.scrollLeft }),
  }));
  const mount = { matches: (selector) => selector === '.lp-home > [data-lp-feed]' };
  runInNewContext(read('assets/home-feed.js'), {
    document, window, ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ direction }), matchMedia: () => ({ matches: true }), clearTimeout,
  });
  const refresh = (nextDeck = deck) => window.lpHomeFeed.refresh(mount, { deck: nextDeck, title: 'World News Wire', item: 'story' });
  refresh();
  return { deck, refresh, countSuppressions: () => suppressions, feed: window.lpHomeFeed };
}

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
