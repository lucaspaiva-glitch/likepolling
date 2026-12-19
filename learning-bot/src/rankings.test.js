import test from 'node:test';
import assert from 'node:assert/strict';
import { DECISIONS, mountRankings, rankingCards } from './rankings.js';

const payload = {
  records: 25,
  fields: 3,
  timestamp: '2026-12-18T03:27:20.398034+0',
  items: [
    { country: 'PT', value: 1.7, score: 0.15, change: 0.15, views_per_hour: 1024 },
    { country: 'BR', value: 2.3, score: 0.5, change: 0.5, title: 'Unrelated raw YouTube title' },
    { country: 'US', value: 1, score: -0.12, change: -0.12 },
    { country: '2026-12-18T03:27:20.398034+0', value: 100, score: 100 },
  ],
};

test('shows only four decision modes, with no raw views', () => {
  assert.deepEqual(DECISIONS.map(([, label]) => label), ['Trending now', 'Market share', 'Economy', 'Compare 2 countries']);
});

test('renders #1/#2/#3 with bars and readable units, not raw fields', async (t) => {
  const node = () => ({
    children: [], listeners: {}, dataset: {}, attrs: {},
    append(...children) { this.children.push(...children); },
    setAttribute(key, value) { this.attrs[key] = value; },
    addEventListener(key, run) { this.listeners[key] = run; },
    set textContent(value) { this.children = []; this.text = value; },
  });
  const previous = globalThis.document;
  globalThis.document = { createElement: node };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  const actions = node(), more = node(), form = node(), inputs = node(), first = node(), second = node(), content = node();
  const calls = [];
  mountRankings({
    actions, more, form, inputs, first, second, content,
    invoke: async (command, args) => { calls.push([command, args]); return payload; },
    onResize() {}, onNotice() {},
  }).ensureLoaded();
  await Promise.resolve();
  assert.deepEqual(calls[0], ['decision_rankings', { mode: 'trending', first: 'BR', second: 'PT' }]);
  const rendered = JSON.stringify(content);
  for (const expected of ['#1 · Brazil', '#2 · Portugal', '#3 · United States', 'rank-progress', 'percentage points', 'Cooling off']) assert.ok(rendered.includes(expected));
  assert.doesNotMatch(rendered, /fields|records|2026-12-18T|views_per_hour|YouTube title/);
  assert.deepEqual(actions.children.map(({ dataset }) => dataset.mode), ['trending', 'compare']);
  assert.deepEqual(more.children.map(({ dataset }) => dataset.mode), ['market', 'economy']);
  actions.children[1].listeners.click();
  assert.deepEqual(calls[1], ['decision_rankings', { mode: 'compare', first: 'BR', second: 'PT' }]);
  assert.equal(inputs.hidden, false);
  await Promise.resolve();
});

test('country comparison names the GDP growth winner for the same year', () => {
  const { summary, items } = rankingCards('compare', {
    year: 2025, items: [{ country: 'PT', value: 1.7, score: 1.7 }, { country: 'BR', value: 2.3, score: 2.3 }],
  });
  assert.equal(summary, 'Brazil leads Portugal in real GDP growth by 0.6 percentage points.');
  assert.equal(items[0].takeaway, 'Real GDP grew 2.3% in 2025.');
  assert.equal(items.length, 2);
});
