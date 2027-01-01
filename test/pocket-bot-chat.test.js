const assert = require('node:assert/strict');
const test = require('node:test');
const { createHandler } = require('../api/pocket-bot-chat');
const { hash } = require('../api/pocket-bot-activate');

const env = { GEMINI_API_KEY: 'gemini-test', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_KEY: 'service-test' };
const body = { edition: 'carlos', message: 'Write the post using the CSV winner.', license_key: ' Test-Key ', device_id: 'device-test' };
const attachment = { csv: { winner: 'Ad 17' } };

async function send(handler, input = body, method = 'POST', ip = '192.0.2.1') {
  const result = { headers: {} };
  await handler({ method, body: input, socket: {remoteAddress: ip} }, {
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
    if (parsed.pathname.includes('/rpc/')) {
      const quota = JSON.parse(options.body);
      assert.deepEqual(quota, {p_scope: quota.p_scope, p_key_hash: hash(quota.p_scope === 'ip' ? '192.0.2.1' : 'test-key'),
        p_limit: quota.p_scope === 'ip' ? 60 : 30, p_window_seconds: 600});
      return Response.json(true);
    }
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
    assert.match(payload.systemInstruction.parts[0].text, /You are Carlos, a Pocket Bot by Like Polling.*Carlos-Setup.exe.*More info -> Run anyway/);
    assert.match(payload.systemInstruction.parts[0].text, /customer is paramount/);
    assert.match(payload.systemInstruction.parts[0].text, /If the message language is unclear, use the app language: pt-PT\./);
    assert.match(payload.systemInstruction.parts[0].text, /never hand them homework, excuses, or walls of text/);
    assert.match(payload.systemInstruction.parts[0].text, /Short by default: answer in the fewest useful lines, sentence case/);
    assert.match(payload.systemInstruction.parts[0].text, /Acknowledge pushback, then recheck the answer/);
    assert.doesNotMatch(payload.systemInstruction.parts[0].text, /At most five sentences|last week|brought in no orders/);
    assert.match(payload.systemInstruction.parts[0].text, /never invent a number or fact/);
    assert.doesNotMatch(payload.systemInstruction.parts[0].text, /Lucas|Machu Picchu|\b(?:CSV|WAV|MP3|API|PWA|VAULT|CHECK|FILES)\b|unit economics|scale or kill|Gumroad license key|Cue volume|planilha de viabilidade/);
    assert.deepEqual(payload.contents.slice(0, 2).map(turn => turn.role), ['user', 'model']);
    assert.match(payload.contents[2].parts[0].text, /Ad 17/);
    assert.match(payload.contents[2].parts[1].text, /^Saved business notes .*\nWe sell clay mugs in euros\.$/);
    assert.equal(payload.contents[2].parts[2].text, body.message);
    if (parsed.pathname.includes('3.1')) return new Response(null, {status: 404});
    return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text: 'Here is the finished post.'}]}}]});
  }});
  const result = await send(handler, JSON.stringify({...body, locale: 'pt-PT', platform: 'windows', context: attachment,
    businessContext: 'We sell clay mugs in euros.',
    history: [{role: 'user', text: 'Draft a launch'}, {role: 'bot', text: 'Got it.'}]}));
  assert.deepEqual(result, {headers: {'Cache-Control': 'no-store'}, status: 200,
    body: {ok: true, reply: 'Here is the finished post.', model: 'gemini-3.5-flash-lite'}});
  assert.deepEqual(calls, ['example.supabase.co', 'example.supabase.co', 'example.supabase.co', 'api.gumroad.com',
    'generativelanguage.googleapis.com', 'generativelanguage.googleapis.com']);
});

test('a real question that matches an offline definition still reaches Gemini', async () => {
  const handler = createHandler({env, fetchImpl: async (url, options) => {
    const {host, pathname} = new URL(url);
    if (pathname.includes('/rpc/')) return Response.json(true);
    if (host === 'example.supabase.co') return Response.json([{edition: 'alan'}]);
    if (host === 'api.gumroad.com') return Response.json({success: true, purchase: {variants: 'Alan'}});
    assert.equal(host, 'generativelanguage.googleapis.com');
    assert.equal(JSON.parse(options.body).contents.at(-1).parts.at(-1).text, 'What is EQ?');
    return Response.json({candidates: [{content: {parts: [{text: 'EQ adjusts selected frequencies.'}]}}]});
  }});
  const result = await send(handler, {...body, edition: 'alan', message: 'What is EQ?'});
  assert.equal(result.body.reply, 'EQ adjusts selected frequencies.');
  assert.equal(result.body.model, 'gemini-3.1-flash-lite');
});

test('Portuguese device help is deterministic and never calls the model', async () => {
  const handler = createHandler({env: {...env, GEMINI_API_KEY: ''}, fetchImpl: async url => {
    const {host, pathname} = new URL(url);
    if (pathname.includes('/rpc/')) return Response.json(true);
    if (host === 'example.supabase.co') return Response.json([{edition: 'arnold'}]);
    assert.equal(host, 'api.gumroad.com');
    return Response.json({success: true, purchase: {variants: '(Arnold)'}});
  }});
  for (const [platform, expected] of [
    ['windows', /Arnold-Setup\.exe.*Downloads.*More info -> Run anyway/],
    ['macos', /Safari.*Adicionar ao Dock/],
    ['android', /Chrome.*Instalar app/],
    ['ios', /Safari.*Compartilhar.*Adicionar à Tela de Início/],
    ['toString', /aqui mesmo no navegador/],
  ]) {
    const result = await send(handler, {...body, edition: 'arnold', locale: 'en', platform,
      message: 'Por que o app não está em Downloads?'});
    assert.equal(result.status, 200);
    assert.match(result.body.reply, /^Sou o Arnold, um Pocket Bot da Like Polling\./);
    assert.match(result.body.reply, expected);
    assert.doesNotMatch(result.body.reply, /ChatGPT|OpenAI|Claude/);
  }
});

test('rejects missing credentials, bad input and unavailable configuration without upstream requests', async () => {
  const handler = createHandler({env, fetchImpl: assert.fail});
  const wrongMethod = await send(handler, body, 'GET');
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.Allow, 'POST');
  for (const change of [{message: ' '}, {message: 'x'.repeat(4001)}, {edition: 'other'}, {history: [{}]},
    {context: {csv: 'x'.repeat(12_001)}}, {businessContext: []}, {businessContext: 'x'.repeat(4001)}]) {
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
      const {host, pathname} = new URL(url);
      if (pathname.includes('/rpc/')) return Response.json(true);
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

test('shared quotas persist across handler instances and cap distinct keys from one IP', async () => {
  const shared = new Map();
  const fetchImpl = async (url, options) => {
    const {host, pathname} = new URL(url);
    if (pathname.includes('/rpc/')) {
      const {p_scope, p_key_hash, p_limit} = JSON.parse(options.body);
      const bucket = p_scope + ':' + p_key_hash;
      const hits = (shared.get(bucket) || 0) + 1;
      shared.set(bucket, hits);
      return Response.json(hits <= p_limit);
    }
    if (host === 'example.supabase.co') return Response.json([{edition: 'carlos'}]);
    if (host === 'api.gumroad.com') return Response.json({success: true, purchase: {variants: 'Carlos'}});
    return Response.json({candidates: [{content: {parts: [{text: 'Finished.'}]}}]});
  };
  const handler = () => createHandler({env: {...env, VERCEL: '1'}, fetchImpl});
  for (let i = 0; i < 30; i++) assert.equal((await send(handler())).status, 200);
  assert.equal((await send(handler(), body, 'POST', '192.0.2.2')).status, 429);
  for (let i = 0; i < 30; i++) assert.equal((await send(handler(), {...body, license_key: 'key-' + i})).status, 200);
  assert.equal((await send(handler(), {...body, license_key: 'fresh-key'})).status, 429);
  assert.equal((await send(handler(), {...body, license_key: 'fresh-key'}, 'POST', '192.0.2.2')).status, 200);
});

test('production fails closed when shared quota is unavailable', async () => {
  const handler = createHandler({env: {...env, VERCEL: '1'}, fetchImpl: async url => {
    assert.match(url, /consume_pocket_bot_chat_quota$/);
    return new Response(null, {status: 503});
  }});
  assert.deepEqual((await send(handler)).body, {ok: false, error: 'quota_unavailable'});
});

test('attaches public YouTube video URLs natively as Gemini fileData parts and falls back to video-capable models', async () => {
  let sawFileData = false;
  const handler = createHandler({env, fetchImpl: async (url, options) => {
    const {host, pathname} = new URL(url);
    if (pathname.includes('/rpc/')) return Response.json(true);
    if (host === 'example.supabase.co') return Response.json([{edition: 'alan'}]);
    if (host === 'api.gumroad.com') return Response.json({success: true, purchase: {variants: 'Alan'}});
    const payload = JSON.parse(options.body);
    const lastParts = payload.contents.at(-1).parts;
    assert.ok(lastParts.some(part => part.fileData?.fileUri === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'));
    sawFileData = true;
    if (!pathname.includes('gemini-2.5-flash')) return new Response(null, {status: 400});
    return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text: '113 BPM synth-pop classic.'}]}}]});
  }});
  const result = await send(handler, {...body, edition: 'alan', message: 'Break down https://youtu.be/dQw4w9WgXcQ?t=5 for me'});
  assert.equal(sawFileData, true);
  assert.equal(result.status, 200);
  assert.equal(result.body.reply, '113 BPM synth-pop classic.');
  assert.equal(result.body.model, 'gemini-2.5-flash');
});

test('retries next fallback model on timeout, 429, or 5xx', async () => {
  let calls = 0;
  const handler = createHandler({env, fetchImpl: async url => {
    const {host, pathname} = new URL(url);
    if (pathname.includes('/rpc/')) return Response.json(true);
    if (host === 'example.supabase.co') return Response.json([{edition: 'alan'}]);
    if (host === 'api.gumroad.com') return Response.json({success: true, purchase: {variants: 'Alan'}});
    calls++;
    if (calls === 1) throw new DOMException('timed out', 'TimeoutError');
    if (calls === 2) return new Response(null, {status: 429});
    return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text: 'Recovered on fallback.'}]}}]});
  }});
  const result = await send(handler, {...body, edition: 'alan', message: 'Check https://youtu.be/dQw4w9WgXcQ'});
  assert.equal(calls, 3);
  assert.equal(result.status, 200);
  assert.equal(result.body.reply, 'Recovered on fallback.');
});

test('quota, device lookup, purchase and model fallbacks share the request deadline', async t => {
  let time = 0;
  const timeouts = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    timeouts.push(ms);
    return new AbortController().signal;
  });
  const calls = [];
  const handler = createHandler({env, now: () => time, fetchImpl: async (url, opts) => {
    const {host, pathname} = new URL(url);
    if (pathname.includes('/rpc/')) {
      calls.push(JSON.parse(opts.body).p_scope);
      time += 4900;
      return Response.json(true);
    }
    if (host === 'example.supabase.co') {
      calls.push('device');
      time += 4900;
      return Response.json([{edition: 'carlos'}]);
    }
    if (host === 'api.gumroad.com') {
      calls.push('purchase');
      time += 2400;
      return Response.json({success: true, purchase: {variants: 'Carlos'}});
    }
    calls.push('model');
    time += 500;
    return new Response(null, {status: 429});
  }});
  assert.deepEqual((await send(handler)).body, {ok: false, error: 'assistant_unavailable'});
  assert.deepEqual(calls, ['ip', 'device', 'license', 'purchase', 'model']);
  assert.deepEqual(timeouts, [5000, 5000, 5000, 3300, 900]);
});

test('an exhausted authorization deadline stops the next request instead of falling back locally', async () => {
  let time = 0;
  const calls = [];
  const handler = createHandler({env, now: () => time, fetchImpl: async url => {
    calls.push(url);
    time += 18000;
    return new Response(null, {status: 503});
  }});
  assert.deepEqual((await send(handler)).body, {ok: false, error: 'quota_unavailable'});
  assert.equal(calls.length, 1);
});
