const assert = require('node:assert/strict');
const test = require('node:test');
const { createHandler } = require('../api/pocket-bot-chat');
const { hash } = require('../api/pocket-bot-activate');

const env = { GEMINI_API_KEY: 'gemini-test', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_KEY: 'service-test' };
const body = { edition: 'carlos', message: 'Write the post using the CSV winner.', license_key: ' Test-Key ', device_id: 'device-test' };
const attachment = { csv: { winner: 'Ad 17' } };

async function send(handler, input = body, method = 'POST') {
  const result = { headers: {} };
  await handler({ method, body: input }, {
    setHeader(name, value) { result.headers[name] = value; },
    status(code) { result.status = code; return this; },
    json(payload) { result.body = payload; },
  });
  return result;
}

test('authenticates the activated device and purchased edition before sending bounded chat context to Gemini', async () => {
  const calls = [];
  const handler = createHandler({ env, fetchImpl: async (url, options) => {
    const parsed = new URL(url);
    calls.push(parsed.host);
    if (parsed.host === 'example.supabase.co') {
      assert.equal(parsed.pathname, '/rest/v1/pocket_bot_devices');
      assert.equal(parsed.searchParams.get('license_key_hash'), 'eq.' + hash('test-key'));
      assert.equal(parsed.searchParams.get('device_id_hash'), 'eq.' + hash('device-test'));
      return Response.json([{edition: 'alan'}]);
    }
    if (parsed.host === 'api.gumroad.com') {
      assert.equal(new URLSearchParams(options.body).get('license_key'), 'Test-Key');
      return Response.json({success: true, purchase: {variants: '(Carlos)'}});
    }
    assert.equal(options.headers['x-goog-api-key'], 'gemini-test');
    assert.doesNotMatch(options.body, /Test-Key|device-test|service-test/);
    const payload = JSON.parse(options.body);
    assert.match(payload.systemInstruction.parts[0].text, /Carlos.*AB InBev/);
    assert.deepEqual(payload.contents.slice(0, 2).map(turn => turn.role), ['user', 'model']);
    assert.match(payload.contents[2].parts[0].text, /Ad 17/);
    assert.equal(payload.contents[2].parts[1].text, body.message);
    if (parsed.pathname.includes('3.1')) return new Response(null, {status: 404});
    return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text: 'Here is the finished post.'}]}}]});
  }});
  const result = await send(handler, JSON.stringify({...body, context: attachment,
    history: [{role: 'user', text: 'Draft a launch'}, {role: 'bot', text: 'Got it.'}]}));
  assert.deepEqual(result, {headers: {'Cache-Control': 'no-store'}, status: 200,
    body: {ok: true, reply: 'Here is the finished post.', model: 'gemini-3.5-flash-lite'}});
  assert.deepEqual(calls, ['example.supabase.co', 'api.gumroad.com', 'generativelanguage.googleapis.com', 'generativelanguage.googleapis.com']);
});

test('rejects missing credentials, bad input and unavailable configuration without upstream requests', async () => {
  const handler = createHandler({env, fetchImpl: assert.fail});
  const wrongMethod = await send(handler, body, 'GET');
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.Allow, 'POST');
  for (const change of [{message: ' '}, {message: 'x'.repeat(4001)}, {edition: 'other'}, {history: [{}]},
    {context: {csv: 'x'.repeat(12_001)}}]) {
    assert.equal((await send(handler, {...body, ...change})).status, 400);
  }
  assert.equal((await send(handler, {...body, license_key: ''})).status, 401);
  assert.equal((await send(createHandler({env: {...env, SUPABASE_KEY: ''}, fetchImpl: assert.fail}))).status, 503);
});

test('no device, wrong edition, or refunded purchase cannot use Gemini', async () => {
  for (const [rows, purchase] of [
    [[], {variants: 'Carlos'}], [[{edition: 'carlos'}], {variants: 'Arnold'}],
    [[{edition: 'carlos'}], {variants: 'Carlos', refunded: true}],
  ]) {
    const handler = createHandler({env, fetchImpl: async url => {
      const {host} = new URL(url);
      if (host === 'example.supabase.co') return Response.json(rows);
      assert.equal(host, 'api.gumroad.com');
      assert.notEqual(rows.length, 0);
      return Response.json({success: true, purchase});
    }});
    assert.equal((await send(handler)).status, 401);
  }
});

test('caps requests across casing variants of one license key and resets on a new window', async () => {
  let clock = 0;
  let calls = 0;
  const handler = createHandler({env, now: () => clock, fetchImpl: async url => {
    const {host} = new URL(url);
    if (host === 'example.supabase.co') return Response.json([{edition: 'carlos'}]);
    if (host === 'api.gumroad.com') return Response.json({success: true, purchase: {variants: 'Carlos'}});
    calls++;
    return Response.json({candidates: []});
  }});
  for (let i = 0; i < 30; i++) assert.equal((await send(handler)).body.error, 'assistant_unavailable');
  const result = await send(handler, {...body, license_key: 'TEST-KEY'});
  assert.equal(result.status, 429);
  assert.equal(result.headers['Retry-After'], '600');
  assert.equal(calls, 30);
  clock = 600_000;
  assert.equal((await send(handler)).body.error, 'assistant_unavailable');
  assert.equal(calls, 31);
});
