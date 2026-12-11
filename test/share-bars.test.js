const assert = require('node:assert/strict');
const test = require('node:test');
const { createHandler } = require('../api/share-bars');
const { resolveGenres } = require('../lib/share-bars');

const json = (body, status = 200) => Response.json(body, { status });
function run(handler, country, method = 'GET') {
  const res = {
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  return handler({ method, query: { country } }, res);
}

test('returns chart composition by count, including Unknown and not weighting by views', async () => {
  const handler = createHandler({ env: {}, fetch: async (url) => {
    assert.match(url, /country_code=eq\.BR&rank=lte\.50&order=rank&limit=50/);
    return json(url.includes('youtube_music_chart') ? [
      { genre: 'Sertanejo', view_count: 1 }, { genre: 'Sertanejo', view_count: 3 }, { genre: 'Unknown', view_count: 2000 },
    ] : [{ category_id: '20' }, { category_id: '20' }, { category_id: '24' }, { category_id: null }]);
  } });
  const { code, body } = await run(handler, 'br');
  assert.equal(code, 200);
  assert.deepEqual(body, { country: 'BR',
    music: [{ label: 'Sertanejo', count: 2 }, { label: 'Unknown', count: 1 }],
    video: [{ label: 'Gaming', count: 2 }, { label: 'Entertainment', count: 1 }, { label: 'Unknown', count: 1 }],
  });
});

test('returns empty charts for Russia, China and an empty snapshot', async () => {
  const calls = [];
  const handler = createHandler({ env: {}, fetch: async (url) => { calls.push(url); return json([]); } });
  for (const country of ['RU', 'CN', 'US']) {
    const result = await run(handler, country);
    assert.equal(result.code, 200);
    assert.deepEqual(result.body, { country, music: [], video: [] });
  }
  assert.equal(calls.length, 2);
  assert.ok(calls.every((url) => url.includes('country_code=eq.US')));
});

test('reads the legacy snapshot and resolves genres without writing to Supabase', async () => {
  let fallback = false;
  const handler = createHandler({ env: {}, fetch: async (url, options) => {
    assert.equal(options.method, undefined);
    if (url.includes('youtube_trending')) return json([]);
    if (url.includes('channel_title,genre')) return json({ code: '42703' }, 400);
    fallback = true;
    return json([{ country_code: 'BR', channel_title: 'Artist - Topic' }]);
  }, genres: async (rows) => rows.map((row) => ({ ...row, genre: 'Samba' })) });
  const result = await run(handler, 'BR');
  assert.ok(fallback);
  assert.deepEqual(result.body.music, [{ label: 'Samba', count: 1 }]);
});

test('rejects invalid requests and distinguishes an upstream error from a missing chart', async () => {
  const handler = createHandler({ env: {}, fetch: async () => json({}, 503) });
  assert.equal((await run(handler, 'XX')).code, 400);
  assert.equal((await run(handler, 'US', 'POST')).code, 405);
  const result = await run(handler, 'US');
  assert.equal(result.code, 502);
  assert.equal(result.headers['Cache-Control'], 'no-store');
});

test('resolves exact artist matches from P136, caches them, and retries lookup errors', async () => {
  const cache = new Map();
  const calls = [];
  const rows = [
    { country_code: 'BR', channel_title: 'Artist - Topic' }, { country_code: 'BR', channel_title: 'Artist' },
    { country_code: 'BR', channel_title: 'No genre' }, { country_code: 'BR', channel_title: 'Error' },
  ];
  const lookup = async (url, options) => {
    const params = new URL(url).searchParams;
    const name = params.get('search');
    calls.push(name || params.get('ids'));
    assert.match(options.headers['User-Agent'], /^LikePolling\/1\.0/);
    if (name === 'Error') return json({}, 429);
    if (name) return json({ search: name === 'Artist' ? [
      { id: 'Q2', match: { text: 'Different artist' } }, { id: 'Q1', match: { text: name } },
    ] : [] });
    if (params.get('ids') === 'Q1') return json({ entities: { Q1: { claims: { P136: [{ mainsnak: { datavalue: { value: { id: 'Q3' } } } }] } } } });
    assert.equal(params.get('ids'), 'Q3');
    return json({ entities: { Q3: { labels: { en: { value: 'Samba' } } } } });
  };
  const resolve = async () => (await resolveGenres(rows, { cache, fetch: lookup })).map((r) => r.genre);
  assert.deepEqual(await resolve(), ['Samba', 'Samba', 'Unknown', null]);
  assert.deepEqual(calls, ['Artist', 'No genre', 'Error', 'Q1', 'Q3']);
  calls.length = 0;
  assert.deepEqual(await resolve(), ['Samba', 'Samba', 'Unknown', null]);
  assert.deepEqual(calls, ['Error']);
});
