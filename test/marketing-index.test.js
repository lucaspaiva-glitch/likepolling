const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { isCommercial, rankMarket, run } = require('../scripts/marketing-videos-routine');
const channels = require('../scripts/marketing-channels.json');
const { MAIN } = require('../lib/countries');

const now = Date.parse('2026-12-07T20:00:00Z');
const video = (title, duration, extra = {}) => ({
  id: 'E3Gg9twp51U',
  snippet: { title, channelId: channels.FR[0].id, publishedAt: '2026-12-07T10:00:00Z', ...extra },
  contentDetails: { duration }, statistics: { viewCount: 100 },
});

test('tracks validated channel IDs for every main market', () => {
  assert.deepEqual(Object.keys(channels), MAIN);
  const ids = Object.values(channels).flat().map((ch) => ch.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => /^UC[\w-]{22}$/.test(id)));
});

test('classifies sampled brand uploads and requires positive ad evidence', () => {
  for (const [title, duration, expected] of [
    ['Secret Santa - 6s', 'PT0M7S', true],
    ['“The Dreamer”: An Apple Holiday Film featuring MacBook Neo', 'PT3M54S', true],
    ['ソフトバンクWEBCM「ソフトバンク光・速いぞメガライチュウⅩおトク」篇', 'PT0M16S', true],
    ['Take a behind-the-scenes look at the making of the new action-packed Apple Pay film.', 'PT0M50S', false],
    ['Tesco Christmas Ad | Behind the Scenes', 'PT1M30S', false],
    ['How To Set Up DriveEasy | GEICO Insurance', 'PT1M31S', false],
    ['Snapshot Pro Helps You Save on Commercial Truck Insurance', 'PT1M7S', false],
    ['Mein 1. Vlog! ✨ Sorry für die Reizüberflutung.', 'PT0M13S', false],
    ['Bro hat für jede Geschmacksrichtung eine eigene Persönlichkeit. 😭 #shorts', 'PT0M17S', false],
  ]) assert.equal(isCommercial(video(title, duration)), expected, title);
  assert.equal(isCommercial({ ...video('Brand film', 'PT1M'), liveStreamingDetails: {} }), false);
  assert.equal(isCommercial(video('Brand film', undefined)), false);
});

test('ranks by global views per hour and retains only the fastest duplicate', () => {
  const v = video('Secret Santa - 15s', 'PT0M16S');
  const faster = { ...video('Secret Santa -15s', 'PT0M16S', { publishedAt: '2026-12-07T19:00:00Z' }),
    id: '8iM3JoOKUkw', statistics: { viewCount: 50 } };
  const old = video('Old brand film', 'PT40S', { publishedAt: '2026-09-01T00:00:00Z' });
  assert.deepEqual(rankMarket('FR', [v, faster, old], now).map((r) => [r.video_id, r.views_per_hour, r.rank]),
    [['8iM3JoOKUkw', 50, 1]]);
});

test('refreshes healthy markets, including empty ones, and keeps rows on upstream failure', async () => {
  const env = { YOUTUBE_API_KEY: 'test', SUPABASE_URL: 'https://db.example.test', SUPABASE_KEY: 'test' };
  let written;
  const summary = await run(env, { channels: { FR: channels.FR.slice(0, 2), PT: channels.PT.slice(0, 1), US: channels.US.slice(0, 1) },
    now: () => now, sleep: async () => {}, log() {},
    fetch: async (raw, options) => {
      const url = new URL(raw);
      if (url.pathname.endsWith('/playlistItems')) {
        assert.equal(url.searchParams.get('maxResults'), '20');
        const id = url.searchParams.get('playlistId').slice(2);
        if (id === channels.FR[1].id.slice(2)) return Response.json({ error: { message: 'The playlist identified with the request’s playlistId parameter cannot be found.' } }, { status: 404 });
        if (id === channels.US[0].id.slice(2)) return Response.json({ error: { message: 'unavailable' } }, { status: 503 });
        return Response.json({ items: id === channels.FR[0].id.slice(2) ? [
          { contentDetails: { videoId: 'E3Gg9twp51U', videoPublishedAt: '2026-12-07T10:00:00Z' } },
        ] : [] });
      }
      if (url.pathname.endsWith('/videos')) {
        assert.match(url.searchParams.get('part'), /contentDetails,liveStreamingDetails/);
        return Response.json({ items: [video('Secret Santa - 6s', 'PT7S')] });
      }
      assert.equal(url.pathname, '/rest/v1/rpc/replace_marketing_videos');
      written = JSON.parse(options.body);
      return Response.json(written.videos.length);
    },
  });
  assert.deepEqual(written.markets, ['FR', 'PT']);
  assert.deepEqual(written.videos.map((v) => [v.country_code, v.video_id]), [['FR', 'E3Gg9twp51U']]);
  assert.deepEqual(summary.kept_previous, ['US']);
  assert.equal(summary.rows, 1);
});

test('preserves markets with malformed uploads or video details without blocking healthy markets', async () => {
  const env = { YOUTUBE_API_KEY: 'test', SUPABASE_URL: 'https://db.example.test', SUPABASE_KEY: 'test' };
  const uploads = (prefix, count) => Response.json({ items: Array.from({ length: count }, (_, i) =>
    ({ contentDetails: { videoId: `${prefix}${i}`, videoPublishedAt: new Date(now).toISOString() } })) });
  let written;
  const summary = await run(env, {
    channels: { DE: channels.DE.slice(0, 1), FR: channels.FR, PT: channels.PT.slice(0, 1), US: channels.US.slice(0, 1) },
    now: () => now, log() {},
    fetch: async (raw, options) => {
      const url = new URL(raw);
      if (url.pathname.endsWith('/playlistItems')) {
        const id = url.searchParams.get('playlistId').slice(2);
        if (id === channels.DE[0].id.slice(2)) return new Response('{');
        if (id === channels.PT[0].id.slice(2)) return uploads('PT', 1);
        const i = channels.FR.findIndex((ch) => id === ch.id.slice(2));
        return i === -1 ? uploads('US', 0) : uploads(`FR${i}-`, 17);
      }
      if (url.pathname.endsWith('/videos')) {
        const ids = url.searchParams.get('id').split(',');
        if (ids.includes('PT0')) return new Response('{');
        return Response.json({ items: [{ ...video('Secret Santa - 6s', 'PT7S'), id: ids[0] }] });
      }
      assert.equal(url.pathname, '/rest/v1/rpc/replace_marketing_videos');
      written = JSON.parse(options.body);
      return Response.json(0);
    },
  });
  assert.deepEqual(written, { markets: ['US'], videos: [] });
  assert.deepEqual(summary.kept_previous, ['DE', 'FR', 'PT']);
  assert.match(summary.failed.find((f) => f.country === 'DE').error, /Invalid YouTube playlistItems response/);
  assert.match(summary.failed.find((f) => f.country === 'FR').error, /Invalid YouTube videos response/);
});

const script = readFileSync(require.resolve('../assets/fashion-widget.js'), 'utf8');
async function render(response) {
  const select = { options: [], addEventListener() {} };
  const box = {};
  const parts = { '.fsh-select': select, '.fsh-vcard': box, '.fsh-vbody': {}, '.fsh-vasof': {} };
  const mount = { hidden: true, dataset: { supabaseUrl: 'https://db.example.test', supabaseKey: 'test' },
    classList: { add() {} }, querySelector: (name) => parts[name] };
  const document = { getElementById: (id) => id === 'marketing' ? mount : null, querySelector: () => true, addEventListener() {} };
  const requests = [];
  runInNewContext(script, { document, window: {}, navigator: {}, lpThumb: () => '', fetch: async (raw, options) => {
    const url = new URL(raw);
    requests.push([url, options]);
    if (url.searchParams.get('rank')) return response;
    if (url.pathname.endsWith('youtube_active_users')) return Response.json([{ country_code: 'FR', country_name: 'France' }]);
    return Response.json([{ rank: 1, video_id: 'E3Gg9twp51U', country_code: 'FR', title: '<An ad>', channel_title: 'McDonald’s France',
      view_count: 100, views_per_hour: 10, fetched_at: '2026-12-07T20:00:00Z' }]);
  } });
  await new Promise(setImmediate);
  return { mount, parts, requests };
}

test('renders one Marketing Index title with ranked videos and a country picker', async () => {
  const { mount, parts, requests } = await render(Response.json([{ country_code: 'FR' }]));
  assert.equal(mount.hidden, false);
  assert.equal((mount.innerHTML.match(/Marketing Index/g) || []).length, 1);
  assert.match(mount.innerHTML, /<h2 id="marketing-title"[^>]*>Marketing Index<\/h2>/);
  assert.doesNotMatch(mount.innerHTML, /fsh-top/);
  assert.match(parts['.fsh-vbody'].innerHTML, /&lt;An ad&gt;/);
  assert.match(parts['.fsh-vbody'].innerHTML, /10\/h/);
  assert.equal(parts['.fsh-select'].value, 'FR');
  const [[url, options]] = requests;
  assert.equal(url.pathname, '/rest/v1/marketing_videos');
  assert.equal(url.searchParams.get('rank'), 'eq.5', 'a country needs 5 ranked videos before it gets a tab');
  assert.equal(options.headers.apikey, 'test');
  assert.equal(requests[2][0].searchParams.get('limit'), '10');
});

test('stays hidden when there are no commercials or the API is unavailable', async () => {
  for (const response of [Response.json([]), new Response(null, { status: 503 })]) {
    const { mount, requests } = await render(response);
    assert.equal(mount.hidden, true);
    assert.equal(requests.length, 1);
  }
});

test('Education also needs 5 ranked videos before a country gets a tab', () => {
  const edu = readFileSync(require.resolve('../assets/education-widget.js'), 'utf8');
  assert.match(edu, /education_videos\?select=country_code&rank=eq\.5'/);
});
