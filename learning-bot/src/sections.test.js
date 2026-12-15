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

test('returning to a section restores its lookup without another API request', async (t) => {
  const node = (tag) => ({
    tag, value: '', children: [], isConnected: true,
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute() {},
  });
  const document = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const localStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: node } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => null,
    setItem(key) { assert.equal(key, 'pocket-refresh:trending'); },
  } });
  t.after(() => {
    if (document) Object.defineProperty(globalThis, 'document', document);
    else delete globalThis.document;
    if (localStorage) Object.defineProperty(globalThis, 'localStorage', localStorage);
    else delete globalThis.localStorage;
  });
  const select = node('select');
  const pane = node('div');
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
});
