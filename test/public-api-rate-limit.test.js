'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimiter } = require('../lib/public-api-rate-limit');

const req = (ip, headers = {}) => ({ socket: { remoteAddress: ip }, headers });
const response = () => ({
  headers: {},
  setHeader(name, value) { this.headers[name] = value; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; },
});

test('monitors once per IP and route per minute without blocking or logging the IP', () => {
  let time = 0;
  const warnings = [];
  const deps = { now: () => time, warn: (...args) => warnings.push(args) };
  const ad = createRateLimiter('ad', deps);
  const report = createRateLimiter('report', deps);
  const res = response();
  for (let i = 0; i < 20; i++) {
    assert.equal(ad(req('192.0.2.1'), res, {}), false);
    assert.equal(report(req('192.0.2.1'), res, {}), false);
  }
  assert.deepEqual(res.headers, {});
  assert.equal(res.statusCode, undefined);
  assert.deepEqual(warnings, [['[public-api-rate-limit]', { route: 'ad', limit: 10, windowSeconds: 60, mode: 'monitor' }]]);
  assert.equal(ad(req('192.0.2.2'), res, {}), false);
  time = 60_000;
  assert.equal(ad(req('192.0.2.1'), res, {}), false);
  assert.equal(warnings.length, 1);
});

test('enforces only with an explicit opt-in, uses the platform IP, and resets at the next minute', () => {
  let time = 42_000;
  const warnings = [];
  const ad = createRateLimiter('ad', { now: () => time, warn: (...args) => warnings.push(args) });
  const env = { VERCEL: '1', PUBLIC_API_RATE_LIMIT_ENFORCE: '1' };
  const res = response();
  for (let i = 0; i < 10; i++) {
    const request = req('127.0.0.1', { 'x-vercel-forwarded-for': '::FFFF:192.0.2.1', 'x-forwarded-for': `192.0.2.${i + 2}` });
    assert.equal(ad(request, res, env), false);
  }
  const request = req('127.0.0.1', { 'x-vercel-forwarded-for': '192.0.2.1, 192.0.2.2' });
  assert.equal(ad(request, res, env), true);
  assert.equal(res.statusCode, 429);
  assert.deepEqual(res.body, { error: 'Too many requests.' });
  assert.deepEqual(res.headers, { 'Cache-Control': 'no-store', 'Retry-After': '18' });
  assert.equal(warnings[0][1].mode, 'enforce');
  time = 60_000;
  assert.equal(ad(request, response(), env), false);
});

test('ignores forwarded headers off-platform and leaves requests without a valid IP unbucketed', () => {
  const ad = createRateLimiter('ad', { warn: () => {} });
  const env = { PUBLIC_API_RATE_LIMIT_ENFORCE: '1' };
  for (let i = 0; i < 20; i++) {
    assert.equal(ad(req('invalid', { 'x-vercel-forwarded-for': '192.0.2.1' }), response(), env), false);
  }
  for (let i = 0; i < 10; i++) assert.equal(ad(req('127.0.0.1'), response(), env), false);
  assert.equal(ad(req('127.0.0.1', { 'x-vercel-forwarded-for': '192.0.2.1' }), response(), env), true);
});

test('tracks unlisted IPs in a shared overflow bucket when the window reaches capacity', () => {
  let time = 0;
  const warnings = [];
  const ad = createRateLimiter('ad', { now: () => time, warn: (...args) => warnings.push(args) });
  const env = { PUBLIC_API_RATE_LIMIT_ENFORCE: '1' };
  const res = response();
  for (let i = 0; i < 5000; i++) {
    assert.equal(ad(req(`2001:db8::${i.toString(16)}`), res, env), false);
  }
  for (let i = 0; i < 10; i++) {
    assert.equal(ad(req(`192.0.2.${i + 1}`), res, env), false);
  }
  assert.equal(ad(req('192.0.2.11'), res, env), true);
  assert.equal(res.statusCode, 429);
  assert.equal(warnings.length, 1);
  assert.equal(ad(req('2001:db8::1'), response(), env), false);
  time = 60_000;
  assert.equal(ad(req('192.0.2.11'), response(), env), false);
});
