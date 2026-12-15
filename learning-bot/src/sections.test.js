import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleCountries, liveRequests, oneHour, rawVideos } from './sections.js';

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
