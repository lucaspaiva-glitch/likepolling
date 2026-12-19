import test from 'node:test';
import assert from 'node:assert/strict';
import { DECISIONS, mountRankings, rankingCards } from './rankings.js';

const payload = {
  records: 25,
  fields: 3,
  timestamp: '2026-12-18T03:27:20.398034+0',
  items: [
    { name: 'Studio sessions', views_per_hour: 1024 },
    { name: 'Street fashion', title: 'Unrelated raw YouTube title' },
    { name: 'Local food' },
    { country: '2026-12-18T03:27:20.398034+0', value: 100, score: 100 },
  ],
};

test('exposes the Like Polling categories and GDP comparison without share of news', () => {
  assert.deepEqual(DECISIONS.map(([, label]) => label), [
    'Trending', 'Music', 'News', 'Fashion', 'Gaming', 'Food', 'Politicians', 'Stock Indexes',
    'Trending worldwide', 'Surfing', 'Marketing', 'Creator News', 'News Shorts', 'Education',
    'Education Topics', 'AI Builders', 'Economy', 'Compare 2 countries',
  ]);
});

test('renders #1/#2/#3 with bars and readable units, not raw fields', async (t) => {
  const node = () => ({
    children: [], listeners: {}, dataset: {}, attrs: {},
    append(...children) { this.children.push(...children); },
    setAttribute(key, value) { this.attrs[key] = value; },
    addEventListener(key, run) { this.listeners[key] = run; },
    set textContent(value) { this.children = []; this.text = value; },
    closest() { return this; },
  });
  const previous = globalThis.document;
  globalThis.document = { createElement: node };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  const category = node(), compare = node(), form = node(), first = node(), second = node(), content = node();
  const problemForm = node(), problem = node(), advice = node(), askButton = node(), createButton = node();
  const calls = [];
  const actions = [];
  mountRankings({
    category, compare, form, first, second, content, problemForm, problem, advice, askButton, createButton,
    invoke: async (command, args) => { calls.push([command, args]); return payload; },
    onResize() {}, onNotice() {},
    fileEvidence: async () => 'Budget is €150.',
    onAsk: async (...args) => actions.push(['ask', ...args]),
    onCreate: async (...args) => actions.push(['create', ...args]),
  }).ensureLoaded();
  await Promise.resolve();
  assert.deepEqual(calls[0], ['decision_rankings', { mode: 'trending', first: 'BR', second: 'PT' }]);
  const rendered = JSON.stringify(content);
  for (const expected of ['#1 · Studio sessions', '#2 · Street fashion', '#3 · Local food', 'rank-progress', 'Start here']) assert.ok(rendered.includes(expected));
  assert.doesNotMatch(rendered, /fields|records|2026-12-18T|views_per_hour|YouTube title/);
  assert.equal(problemForm.hidden, false);
  problem.value = 'Test Street fashion';
  await problemForm.listeners.submit({ preventDefault() {} });
  assert.match(advice.text, /Start with Street fashion.*\n\n.*\n\n.*€150/);
  await askButton.listeners.click();
  await createButton.listeners.click();
  assert.deepEqual(actions.map(([action]) => action), ['ask', 'create']);
  for (const [, snapshot, goal] of actions) {
    assert.match(snapshot.text, /#1 Studio sessions/);
    assert.doesNotMatch(snapshot.text, /views_per_hour|2026-12-18T/);
    assert.equal(goal, problem.value);
  }
  for (const mode of ['music', 'news', 'fashion']) {
    category.value = mode;
    category.listeners.change();
    assert.deepEqual(calls.at(-1), ['decision_rankings', { mode, first: 'BR', second: 'PT' }]);
    await Promise.resolve();
    assert.match(content.children[0].children[0].children[0].text, /#1 · Studio sessions/);
  }
  compare.listeners.click();
  assert.deepEqual(calls.at(-1), ['decision_rankings', { mode: 'compare', first: 'BR', second: 'PT' }]);
  assert.equal(second.hidden, false);
});

test('country comparison names the GDP growth winner for the same year', () => {
  const { summary, items } = rankingCards('compare', {
    year: 2025, items: [{ country: 'PT', value: 1.7, score: 1.7 }, { country: 'BR', value: 2.3, score: 2.3 }],
  });
  assert.equal(summary, 'Brazil leads Portugal in real GDP growth by 0.6 percentage points.');
  assert.equal(items[0].takeaway, 'Real GDP grew 2.3% in 2025.');
  assert.equal(items.length, 2);
});
