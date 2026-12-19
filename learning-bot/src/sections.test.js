import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleCountries, liveRequests, mountSections, oneHour, rawVideos } from './sections.js';

const row = { video_id: 'abcdefghijk', title: 'Live test', rank: 1, views: 30, likes: 8, comments: 2,
  published_at: '2026-12-10', views_per_hour: 20, views_per_day: 80, like_rate: 0.3,
  fastest_video_id: 'abcdefghijk', formulas: {}, metrics: { avg_views_per_video: 8, earnings_usd: 2 } };

test('gaming countries require at least five displayable videos', () => {
  const groups = eligibleCountries({ RU: [], CN: [], BR: Array(5).fill(row), US: Array(4).fill(row),
    GB: [...Array(4).fill(row), { ...row, video_id: 'bad ID' }] });
  assert.deepEqual(Object.keys(groups), ['BR']);
  assert.equal(groups.BR.length, 5);
});

test('video rendering receives raw YouTube data only', () => {
  const [video] = rawVideos([row]);
  assert.deepEqual(video, { id: 'abcdefghijk', title: 'Live test', channel: undefined,
    rank: 1, views: 30, likes: 8, comments: 2, published_at: '2026-12-10' });
});

test('live lookups use an hour cooldown across queries, failed requests and relaunches', async () => {
  let clock = 5;
  const calls = [];
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  const load = async (...args) => { calls.push(args); throw new Error('Offline'); };
  const first = liveRequests(load, () => clock, storage);
  await assert.rejects(first('trending', 'US'), /Offline/);
  clock += oneHour - 1;
  const reopened = liveRequests(load, () => clock, storage);
  assert.throws(() => reopened('trending', 'BR'), /once an hour/);
  clock++;
  await assert.rejects(reopened('trending', 'BR'), /Offline/);
  assert.deepEqual(calls, [['trending', 'US'], ['trending', 'BR']]);
  assert.deepEqual([...values.keys()], ['pocket-refresh:trending']);
});

function sectionFixture(t) {
  const node = (tag) => ({
    tag, value: '', children: [], isConnected: true, attributes: {},
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(key, value) { this.attributes[key] = value; },
  });
  const writes = [];
  const document = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const localStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: node } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => null,
    setItem(key) { writes.push(key); },
  } });
  t.after(() => {
    if (document) Object.defineProperty(globalThis, 'document', document);
    else delete globalThis.document;
    if (localStorage) Object.defineProperty(globalThis, 'localStorage', localStorage);
    else delete globalThis.localStorage;
  });
  return { select: node('select'), pane: node('div'), writes };
}

test('returning to a section restores its lookup without another API request', async (t) => {
  const { select, pane, writes } = sectionFixture(t);
  const calls = [];
  mountSections(select, pane, async (command, args) => {
    calls.push([command, args]);
    return { items: Array(5).fill(row) };
  }, false);
  select.value = '1';
  select.onchange();
  const form = () => pane.children.find(({ tag }) => tag === 'form');
  form().children[0].value = 'BR';
  await form().onsubmit({ preventDefault() {} });
  select.value = '0';
  select.onchange();
  select.value = '1';
  select.onchange();
  assert.equal(form().children[0].value, 'BR');
  const results = pane.children.find(({ children }) => children.length === 5);
  assert.equal(results.children[0].children[0].textContent, 'Live test');
  assert.deepEqual(calls, [['live_section', { section: 'trending', query: 'BR' }]]);
  assert.deepEqual(writes, ['pocket-refresh:trending']);
});

test('hourly Gaming refresh leaves one country selector with fresh results', async (t) => {
  const { select, pane } = sectionFixture(t);
  let time = 0;
  t.mock.method(Date, 'now', () => time);
  const country = (title) => Array(5).fill({ ...row, title });
  const datasets = [
    { BR: country('Old Brazil'), US: country('Old US') },
    { US: country('New US'), PT: country('New Portugal') },
  ];
  mountSections(select, pane, async () => ({ countries: datasets.shift() }), false);
  select.value = '6';
  select.onchange();
  const form = pane.children.find(({ tag }) => tag === 'form');
  const refresh = () => form.onsubmit({ preventDefault() {} });
  const visit = (node) => [node, ...node.children.flatMap((child) => typeof child === 'object' ? visit(child) : [])];
  const pickers = () => visit(pane).filter(({ attributes }) => attributes['aria-label'] === 'Gaming country');
  await refresh();
  assert.equal(pickers().length, 1);
  assert.equal(pickers()[0].value, 'BR');
  time += oneHour;
  await refresh();
  assert.equal(pickers().length, 1);
  const [picker] = pickers();
  assert.deepEqual(picker.children.map(({ value }) => value), ['US', 'PT']);
  picker.value = 'PT';
  picker.onchange();
  const rendered = visit(pane).map(({ textContent }) => textContent);
  assert.ok(rendered.includes('New Portugal'));
  assert.ok(!rendered.includes('Old Brazil') && !rendered.includes('Old US'));
});
