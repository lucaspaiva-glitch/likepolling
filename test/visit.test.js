const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler } = require('../api/visit');

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_KEY: 'secret' };
function mockRes() {
  const res = { statusCode: 0, headers: {} };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  res.end = () => res;
  res.setHeader = (k, v) => { res.headers[k] = v; };
  return res;
}
let ipSeq = 0;
const req = (body, headers = {}, method = 'POST') => ({ method, body, headers: { 'x-forwarded-for': `10.1.0.${++ipSeq}`, ...headers } });

test('counts a visit or buy click with the visitor country and nothing personal', async () => {
  const calls = [];
  const handler = createHandler({ env, fetch: async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true }; } });
  const res = mockRes();
  await handler(req({ kind: 'visit', item: 'pulse' }, { 'x-vercel-ip-country': 'br' }), res);
  await handler(req(JSON.stringify({ kind: 'buy', item: 'country' })), mockRes());
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { country: 'BR' });
  assert.equal(calls[0].url, 'https://db.test/rest/v1/rpc/bump_interest');
  assert.deepEqual(calls[0].body, { p_country: 'BR', p_kind: 'visit', p_item: 'pulse' });
  assert.deepEqual(calls[1].body, { p_country: 'XX', p_kind: 'buy', p_item: 'country' });
});

test('rejects unknown pages, products and non-POST without calling Supabase', async () => {
  let called = false;
  const handler = createHandler({ env, fetch: async () => { called = true; } });
  for (const [r, code] of [[req({ kind: 'visit', item: 'admin' }), 400], [req({ kind: 'buy', item: 'pulse' }), 400], [req({ kind: 'x', item: 'home' }), 400], [req('{bad'), 400], [req({ kind: 'visit', item: 'home' }, {}, 'GET'), 405]]) {
    const res = mockRes();
    await handler(r, res);
    assert.equal(res.statusCode, code);
  }
  assert.equal(called, false);
});

test('records anonymous services funnel events separately from global buys', async () => {
  const calls = [];
  const handler = createHandler({ env, fetch: async (_, init) => { calls.push(JSON.parse(init.body)); return { ok: true }; } });
  const packs = ['report-pack', 'country-csv', 'brand-csv', 'dataset-pack'];
  for (const [kind, item] of [['preview', 'services'], ['download', 'services'], ['checkout', 'company'],
    ...packs.flatMap((item) => [['buy', item], ['checkout', item]])]) {
    const res = mockRes();
    await handler(req({ kind, item }, { 'x-vercel-ip-country': 'PT' }), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(calls.at(-1), { p_country: 'PT', p_kind: kind, p_item: item });
  }
});

test('a failed save returns 502', async () => {
  const handler = createHandler({ env, fetch: async () => ({ ok: false, status: 500 }) });
  const res = mockRes();
  await handler(req({ kind: 'visit', item: 'home' }), res);
  assert.equal(res.statusCode, 502);
});

test('adds reading time per news section, capped, ignoring unknown sections', async () => {
  const calls = [];
  const handler = createHandler({ env, fetch: async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true }; } });
  const res = mockRes();
  await handler(req({ kind: 'read', seconds: { news: 42, fashion: 99999, admin: 5, ai: 0 } }, { 'x-vercel-ip-country': 'PT' }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls.map((c) => [c.url, c.body]), [
    ['https://db.test/rest/v1/rpc/bump_reading', { p_country: 'PT', p_section: 'news', p_seconds: 42 }],
    ['https://db.test/rest/v1/rpc/bump_reading', { p_country: 'PT', p_section: 'fashion', p_seconds: 1800 }],
  ]);
  for (const body of [{ kind: 'read' }, { kind: 'read', seconds: { admin: 5 } }, { kind: 'read', seconds: { news: 1.5 } }]) {
    const r = mockRes();
    await handler(req(body), r);
    assert.equal(r.statusCode, 400);
  }
});

test('answers automated browsers without counting them', async () => {
  let called = false;
  const handler = createHandler({ env, fetch: async () => { called = true; return { ok: true }; } });
  for (const ua of ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36', 'Googlebot/2.1', 'curl/8.4', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36; Devin/1.0; +devin.ai']) {
    const res = mockRes();
    await handler(req({ kind: 'visit', item: 'home' }, { 'user-agent': ua, 'x-vercel-ip-country': 'us' }), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { country: 'US' });
  }
  assert.equal(called, false);
});
