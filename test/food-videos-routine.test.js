const test = require('node:test');
const assert = require('node:assert/strict');
const { run, CHANNELS } = require('../scripts/food-videos-routine');
const { MAIN } = require('../lib/countries.js');

const NOW = Date.parse('2026-11-30T12:00:00Z');
const env = { YOUTUBE_API_KEY: 'yt', SUPABASE_URL: 'https://db.test', SUPABASE_KEY: 'secret' };
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const hoursAgo = (h) => new Date(NOW - h * 3600000).toISOString();
const uploads = { b: [['b1', 10, 1000], ['b2', 5, 5000]], u: [['u1', 2, 900]] };

test('every main country has food channels with channel ids', () => {
  for (const cc of MAIN) {
    assert.ok(CHANNELS[cc] && CHANNELS[cc].length >= 3, cc);
    for (const ch of CHANNELS[cc]) assert.match(ch.id, /^UC[\w-]{22}$/);
  }
});

test('ranks each country by views per hour and writes food_videos only', async () => {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u.includes('/playlistItems')) {
      const c = new URL(u).searchParams.get('playlistId')[2];
      return json(200, { items: uploads[c].map(([id, h]) => ({ contentDetails: { videoId: id, videoPublishedAt: hoursAgo(h) } })) });
    }
    if (u.includes('/videos')) {
      const all = Object.fromEntries(Object.entries(uploads).flatMap(([c, l]) => l.map(([id, h, v]) => [id, { c, h, v }])));
      const ids = new URL(u).searchParams.get('id').split(',');
      return json(200, { items: ids.map((id) => ({ id, snippet: { title: `T ${id}`, channelId: `UC${all[id].c.repeat(22)}`, channelTitle: all[id].c, publishedAt: hoursAgo(all[id].h), liveBroadcastContent: 'none' }, statistics: { viewCount: String(all[id].v) } })) });
    }
    if (u.includes('/rpc/replace_food_videos')) return json(200, 3);
    throw new Error(`unexpected ${u}`);
  };
  const channels = { BR: [{ id: `UC${'b'.repeat(22)}`, handle: '@b' }], US: [{ id: `UC${'u'.repeat(22)}`, handle: '@u' }] };
  const s = await run(env, { fetch, sleep: async () => {}, log: () => {}, now: () => NOW, channels });
  const { videos } = JSON.parse(calls.find((c) => c.url.includes('/rpc/replace_food_videos')).init.body);
  assert.deepEqual(videos.map((v) => [v.country_code, v.video_id, v.rank]), [['BR', 'b2', 1], ['BR', 'b1', 2], ['US', 'u1', 1]]);
  assert.equal(s.countries, 2);
  assert.ok(!calls.some((c) => c.url.includes('fashion')));
});
