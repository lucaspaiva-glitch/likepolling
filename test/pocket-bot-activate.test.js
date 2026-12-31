const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const test = require('node:test');

const { createHandler } = require('../api/pocket-bot-activate');

const verifyUrl = 'https://api.gumroad.com/v2/licenses/verify';
const rpcUrl = 'https://example.supabase.co/rest/v1/rpc/claim_pocket_bot_device';
const env = {
  POCKET_BOT_GUMROAD_PRODUCT_ID: 'product-test',
  SUPABASE_URL: 'https://example.supabase.co/',
  SUPABASE_KEY: 'service-test',
};
const input = { license_key: ' Test-Key ', edition: 'alan', platform: 'windows', device_id: ' device-a ' };
const firstSeen = '2026-12-27T12:00:00Z';
const seenAgain = '2026-12-28T12:00:00Z';
const bought = variants => ({ success: true, purchase: { variants } });
const success = bought('(Alan)');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

async function request(handler, body = input, method = 'POST') {
  const result = { headers: {} };
  await handler({ method, body }, {
    setHeader(name, value) { result.headers[name] = value; },
    status(code) { result.status = code; return this; },
    json(payload) { result.body = payload; },
  });
  return result;
}

test('receipt revalidation verifies Gumroad without making a device claim', async () => {
  const handler = createHandler({env, fetchImpl: async url => {
    assert.equal(url, verifyUrl);
    return Response.json(success);
  }});
  const {status, body} = await request(handler, {...input, verify_only: true});
  assert.equal(status, 200);
  assert.deepEqual(body, {ok: true, edition: 'alan', platform: 'windows'});
});

test('verifies the Gumroad product without incrementing usage and claims only hashed identifiers', async () => {
  const calls = [];
  const handler = createHandler({
    env,
    fetchImpl: async (url, options) => {
      calls.push(url);
      assert.equal(options.method, 'POST');
      if (url === verifyUrl) {
        assert.deepEqual(Object.fromEntries(new URLSearchParams(options.body)), {
          product_id: env.POCKET_BOT_GUMROAD_PRODUCT_ID, license_key: 'Test-Key', increment_uses_count: 'false',
        });
        return Response.json(success);
      }
      assert.equal(url, rpcUrl);
      assert.equal(options.headers.apikey, env.SUPABASE_KEY);
      assert.equal(options.headers.Authorization, `Bearer ${env.SUPABASE_KEY}`);
      assert.deepEqual(JSON.parse(options.body), {
        p_license_key_hash: sha256('test-key'), p_edition: 'alan', p_platform: 'windows', p_device_id_hash: sha256('device-a'),
      });
      return Response.json([{ claimed: true, first_activated_at: firstSeen, last_seen_at: firstSeen, copy_number: 42 }]);
    },
  });
  assert.deepEqual(await request(handler, JSON.stringify(input)), {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
    body: {
      ok: true, edition: 'alan', platform: 'windows', first_activated_at: firstSeen, last_seen_at: firstSeen,
      copy_number: 42, edition_stamp: 'ALAN · 03/03 · #0042',
    },
  });
  assert.deepEqual(calls, [verifyUrl, rpcUrl]);
});

test('retired Lucas and Walt installers activate through their surviving editions', async () => {
  for (const [legacy, canonical] of [['lucas', 'carlos'], ['walt', 'arnold']]) {
    const handler = createHandler({
      env,
      fetchImpl: async (url, options) => {
        if (url === verifyUrl) return Response.json(bought(legacy));
        assert.equal(JSON.parse(options.body).p_edition, legacy);
        return Response.json([{ claimed: true, first_activated_at: firstSeen, last_seen_at: firstSeen, copy_number: 7 }]);
      },
    });
    const result = await request(handler, { ...input, edition: legacy });
    assert.equal(result.status, 200);
    assert.equal(result.body.edition, canonical);
    assert.equal(result.body.copy_number, 7);
    assert.equal(result.body.edition_stamp, undefined);
  }
});

test('same-device reinstall keeps the original timestamp, another device gets a 409, and other platforms have their own slots', async () => {
  const claims = new Map();
  const handler = createHandler({
    env,
    fetchImpl: async (url, options) => {
      if (url === verifyUrl) return Response.json(success);
      const { p_license_key_hash, p_platform, p_device_id_hash } = JSON.parse(options.body);
      const slot = `${p_license_key_hash}:${p_platform}`;
      const existing = claims.get(slot);
      if (existing && existing !== p_device_id_hash) return Response.json([{ claimed: false }]);
      claims.set(slot, p_device_id_hash);
      return Response.json([{
        claimed: true, first_activated_at: firstSeen, last_seen_at: existing ? seenAgain : firstSeen, copy_number: 1,
      }]);
    },
  });
  assert.equal((await request(handler)).status, 200);
  const sameDevice = await request(handler, { ...input, license_key: 'test-key', device_id: 'device-a' });
  assert.equal(sameDevice.status, 200);
  assert.equal(sameDevice.body.first_activated_at, firstSeen);
  assert.equal(sameDevice.body.last_seen_at, seenAgain);
  assert.equal(sameDevice.body.copy_number, 1);
  const denied = await request(handler, { ...input, device_id: 'device-b' });
  assert.equal(denied.status, 409);
  assert.deepEqual(denied.body, {
    ok: false, error: 'device_limit', platform: 'windows',
    message: 'Already active on another Windows device. Each key covers 1 Windows, 1 Mac, 1 Android, and 1 iPhone.',
  });
  for (const platform of ['macos', 'android', 'ios_pwa']) {
    const activation = await request(handler, { ...input, platform, device_id: 'device-b' });
    assert.equal(activation.status, 200);
    assert.equal(activation.body.edition_stamp, 'ALAN · 03/03 · #0001');
  }
});

test('returns the collectible badge for every edition and never truncates large serials', async () => {
  for (const [edition, number] of Object.entries({ carlos: '01', arnold: '02', alan: '03' })) {
    const handler = createHandler({
      env,
      fetchImpl: async (url) => url === verifyUrl ? Response.json(bought(edition)) : Response.json([{
        claimed: true, first_activated_at: firstSeen, last_seen_at: firstSeen, copy_number: 10000,
      }]),
    });
    const result = await request(handler, { ...input, edition });
    assert.equal(result.body.edition_stamp, `${edition.toUpperCase()} · ${number}/03 · #10000`);
  }
});

test('does not return a successful activation with a missing or invalid database serial', async () => {
  for (const copy_number of [undefined, null, 0, -1, 1.5, '1']) {
    const handler = createHandler({
      env,
      fetchImpl: async (url) => url === verifyUrl ? Response.json(success) : Response.json([{
        claimed: true, first_activated_at: firstSeen, last_seen_at: firstSeen, copy_number,
      }]),
    });
    const result = await request(handler);
    assert.equal(result.status, 502);
    assert.deepEqual(result.body, { ok: false, error: 'offline' });
  }
});

test('rejects unsupported methods and malformed, empty or out-of-range fields before calling upstream', async () => {
  const handler = createHandler({ env, fetchImpl: assert.fail });
  const get = await request(handler, undefined, 'GET');
  assert.equal(get.status, 405);
  assert.equal(get.headers.Allow, 'POST');
  for (const body of [
    '', '{', {}, { ...input, license_key: ' ' }, { ...input, license_key: 'a'.repeat(129) },
    { ...input, license_key: 'á' }, { ...input, edition: 'other' }, { ...input, platform: 'ios' },
    { ...input, device_id: '' }, { ...input, device_id: 'a'.repeat(129) },
  ]) {
    const result = await request(handler, body);
    assert.equal(result.status, 400);
    assert.deepEqual(result.body, { ok: false, error: 'invalid' });
  }
});

test('rejects invalid, refunded, chargebacked and disputed purchases without claiming a slot', async () => {
  for (const [upstream, status, error] of [
    [Response.json({ success: false }, { status: 404 }), 400, 'invalid'],
    ...['refunded', 'chargebacked', 'disputed'].map((flag) => [
      Response.json({ success: true, purchase: { [flag]: true } }), 403, 'refunded',
    ]),
  ]) {
    const handler = createHandler({
      env,
      fetchImpl: async (url) => { assert.equal(url, verifyUrl); return upstream; },
    });
    const result = await request(handler);
    assert.equal(result.status, status);
    assert.deepEqual(result.body, { ok: false, error });
  }
});

test('binds variant strings, arrays, objects and legacy names before claiming a device', async () => {
  for (const [purchase, purchased_edition] of [
    [{ variants: '(CARLOS)', product_name: 'Arnold | Alan | Carlos' }, 'carlos'],
    [{ variant: [{ Edition: 'WaLt' }] }, 'arnold'],
    [{ product_name: 'Pocket Bot — Lucas' }, 'carlos'],
    [{ variants: ['Carlos', 'Alan'] }, null],
    [{ variants: {}, product_name: 'Pick Your Single-Job Bot' }, null],
  ]) {
    const handler = createHandler({env, fetchImpl: async url => {
      assert.equal(url, verifyUrl);
      return Response.json({success: true, purchase});
    }});
    const result = await request(handler);
    assert.equal(result.status, 403);
    if (!purchased_edition) assert.deepEqual(result.body, {ok: false, error: 'edition_unverified'});
    else {
      assert.equal(result.body.error, 'wrong_edition');
      assert.equal(result.body.purchased_edition, purchased_edition);
      assert.match(result.body.message, /This license key is for (Carlos|Arnold), not Alan\. Switch to (Carlos|Arnold) to activate it\./);
    }
  }
});

test('reports missing server configuration without calling upstream', async () => {
  for (const key of Object.keys(env)) {
    const handler = createHandler({ env: { ...env, [key]: ' ' }, fetchImpl: assert.fail });
    const result = await request(handler);
    assert.equal(result.status, 503);
    assert.deepEqual(result.body, { ok: false, error: 'not_configured' });
  }
});

test('Android uses the default product and occupies only its own platform slot', async () => {
  const { POCKET_BOT_GUMROAD_PRODUCT_ID, ...server } = env;
  const handler = createHandler({
    env: server,
    fetchImpl: async (url, options) => {
      if (url === verifyUrl) {
        assert.equal(new URLSearchParams(options.body).get('product_id'), '6HoTo2GXnq01LM-aWTlXgg==');
        return Response.json(success);
      }
      assert.equal(JSON.parse(options.body).p_platform, 'android');
      return Response.json([{ claimed: false }]);
    },
  });
  const response = await request(handler, { ...input, platform: 'android' });
  assert.equal(response.status, 409);
  assert.equal(response.body.platform, 'android');
  assert.equal(response.body.error, 'device_limit');
});

test('reports Gumroad and Supabase failures without returning upstream details', async () => {
  for (const failAt of [verifyUrl, rpcUrl]) {
    for (const failure of [
      () => { throw new Error('mock network failure'); },
      () => Response.json({ success: false }, { status: 503 }),
      () => Response.json({ unexpected: true }),
    ]) {
      const handler = createHandler({
        env,
        fetchImpl: async (url) => url === failAt ? failure() : Response.json(success),
      });
      const result = await request(handler);
      assert.equal(result.status, 502);
      assert.deepEqual(result.body, { ok: false, error: 'offline' });
    }
  }
});

test('accepts trimmed keys for test:true creator purchases and 100%-off POCKETBETA coupon purchases', async () => {
  for (const [rawKey, purchase] of [
    ['  \n\tABCD1234-EF567890-ABCD1234-EF567890\r\n ', { test: true, refunded: false, chargebacked: false, disputed: false }],
    [' BETA-1234-5678-9012 ', { price: 0, offer_code: 'POCKETBETA', refunded: false, chargebacked: false, disputed: false }],
  ]) {
    let sentKey;
    const handler = createHandler({
      env,
      fetchImpl: async (url, options) => {
        if (url === verifyUrl) {
          sentKey = new URLSearchParams(options.body).get('license_key');
        return Response.json({ success: true, uses: 1, purchase: { ...purchase, variants: 'Alan' } });
        }
        return Response.json([{ claimed: true, first_activated_at: firstSeen, last_seen_at: firstSeen, copy_number: 5 }]);
      },
    });
    const result = await request(handler, { ...input, license_key: rawKey });
    assert.equal(sentKey, rawKey.trim());
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.copy_number, 5);
  }
});
