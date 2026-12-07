const test = require('node:test');
const assert = require('node:assert/strict');
const { run, CHANNELS } = require('../scripts/surfing-videos-routine');
const { MAIN } = require('../lib/countries');

test('Surfing has unique YouTube channels for supported countries, including Portugal', () => {
  assert.ok(CHANNELS.PT.length > 0);
  const ids = new Set();
  for (const [cc, channels] of Object.entries(CHANNELS)) {
    assert.ok(MAIN.includes(cc));
    for (const { id } of channels) {
      assert.match(id, /^UC[\w-]{22}$/);
      assert.ok(!ids.has(id), id);
      ids.add(id);
    }
  }
});

test('mixed channels are screened before ranking, while surf-only channels are not', async () => {
  const mixed = CHANNELS.US.find((ch) => ch.handle === '@sickos');
  assert.equal(mixed.filter, 'surf');
  const dedicated = { id: `UC${'d'.repeat(22)}` };
  const secondMixed = { id: `UC${'m'.repeat(22)}`, filter: 'surf' };
  const publishedAt = '2026-12-06T00:00:00Z';
  const now = Date.parse('2026-12-07T00:00:00Z');
  const samples = [
    ['kayak', { title: 'Inflatable Kayak VS. Massive Storm Drain...' }, 999999],
    ['heat', { title: 'A barrel of laughs during a summer heat wave' }, 999998],
    ['promotion', { title: 'Hiking', description: 'Sponsored: https://example.com/surf' }, 999997],
    ['sickos', { title: 'We Found A Wave That Never Ends...' }, 12000],
    ['description', { title: 'The coast', description: 'Uma sessão com surfistas locais.' }, 10000],
    ['tags', { title: 'A new adventure', tags: ['サーフィン'] }, 8000],
  ];
  const dedicatedUpload = ['dedicated', { title: 'A World Within Itself' }, 3000];
  const spanishUpload = ['spanish', { title: 'Olas de la playa' }, 6000];
  const uploads = {
    [mixed.id.slice(2)]: samples,
    [dedicated.id.slice(2)]: [dedicatedUpload],
    [secondMixed.id.slice(2)]: [spanishUpload],
  };
  const ok = (body) => ({ ok: true, json: async () => body });
  let written;
  const fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith('/playlistItems')) {
      const channel = searchParams.get('playlistId').slice(2);
      return ok({ items: uploads[channel].map(([videoId]) => ({ contentDetails: { videoId, videoPublishedAt: publishedAt } })) });
    }
    if (pathname.endsWith('/videos')) {
      return ok({ items: Object.entries(uploads).flatMap(([channel, rows]) => rows.map(([id, snippet, viewCount]) => ({
        id, snippet: { ...snippet, channelId: 'UC' + channel, publishedAt }, statistics: { viewCount },
      }))) });
    }
    assert.equal(pathname, '/rest/v1/rpc/replace_surfing_videos');
    written = JSON.parse(init.body).videos;
    return ok(written.length);
  };
  await run({ YOUTUBE_API_KEY: 'yt', SUPABASE_URL: 'https://db.test', SUPABASE_KEY: 'test-key' },
    { fetch, now: () => now, log: () => {}, channels: { US: [mixed, dedicated, secondMixed] } });
  assert.deepEqual(written.map((v) => v.video_id), ['sickos', 'description', 'tags', 'spanish', 'dedicated']);
});

test('ranks surfing uploads by views per hour and writes actual country rows only to the surfing RPC', async () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  const hoursAgo = (h) => new Date(now - h * 3600000).toISOString();
  const env = { YOUTUBE_API_KEY: 'yt', SUPABASE_URL: 'https://db.test', SUPABASE_KEY: 'test-key' };
  const es = `UC${'e'.repeat(22)}`;
  const us = `UC${'u'.repeat(22)}`;
  const uploads = [
    { id: 'spanish', channel: es, age: 5, views: 2000 },
    { id: 'older', channel: us, age: 20, views: 4000 },
    { id: 'faster', channel: us, age: 5, views: 2000 },
  ];
  const ok = (body) => ({ ok: true, json: async () => body });
  let written;
  const fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith('/playlistItems')) {
      const channel = 'UC' + searchParams.get('playlistId').slice(2);
      return ok({ items: uploads.filter((v) => v.channel === channel).map((v) => ({
        contentDetails: { videoId: v.id, videoPublishedAt: hoursAgo(v.age) },
      })) });
    }
    if (pathname.endsWith('/videos')) {
      const ids = new Set(searchParams.get('id').split(','));
      return ok({ items: uploads.filter((v) => ids.has(v.id)).map((v) => ({
        id: v.id,
        snippet: { title: v.id, channelId: v.channel, publishedAt: hoursAgo(v.age) },
        statistics: { viewCount: String(v.views) },
      })) });
    }
    assert.equal(pathname, '/rest/v1/rpc/replace_surfing_videos');
    assert.equal(init.method, 'POST');
    written = JSON.parse(init.body).videos;
    return ok(written.length);
  };
  const summary = await run(env, { fetch, now: () => now, log: () => {}, channels: { ES: [{ id: es }], US: [{ id: us }] } });
  assert.equal(summary.rows, 3);
  assert.deepEqual(written.map(({ country_code, channel_country, rank, video_id, views_per_hour }) =>
    [country_code, channel_country, rank, video_id, views_per_hour]), [
    ['ES', 'ES', 1, 'spanish', 400],
    ['US', 'US', 1, 'faster', 400],
    ['US', 'US', 2, 'older', 200],
  ]);
});
