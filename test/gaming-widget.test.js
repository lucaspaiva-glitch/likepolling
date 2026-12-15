const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

test('Gaming fetches the snapshot even without AbortSignal.timeout', async () => {
  const source = readFileSync(join(__dirname, '../assets/gaming.js'), 'utf8');
  const requests = [];
  await runInNewContext(source, {
    AbortSignal: function AbortSignal() {},
    document: { getElementById: () => ({}) },
    fetch: async (url, { signal }) => {
      requests.push({ url, signal });
      return { ok: false };
    },
  });
  assert.deepEqual(requests, [{ url: '/api/v1/gaming', signal: undefined }]);
});

test('Gaming thumbnails are wired for in-place video previews on desktop and touch', () => {
  const thumbs = readFileSync(join(__dirname, '../assets/video-thumbs.js'), 'utf8');
  const css = readFileSync(join(__dirname, '../assets/gaming.css'), 'utf8');
  const js = readFileSync(join(__dirname, '../assets/gaming.js'), 'utf8');
  assert.match(thumbs, /const SEL = '[^']*\.gaming-thumb[^']*';/);
  assert.match(css, /\.gaming-thumb\s*\{[^}]*position:\s*relative/);
  assert.match(js, /element\('span', 'gaming-thumb'\)/);
  assert.match(js, /link\.target = '_blank';/);
  assert.match(js, /link\.rel = 'noopener';/);
});

test('Gaming lists only countries with at least 5 videos, so empty Russia and China tabs stay hidden', async () => {
  const source = readFileSync(join(__dirname, '../assets/gaming.js'), 'utf8');
  const node = () => ({ append() {}, replaceChildren() {}, setAttribute() {} });
  const options = [];
  const select = { add: (o) => options.push(o.value), addEventListener() {} };
  const row = { rank: 1, video_id: 'abc', title: 'T', channel_title: 'C', view_count: 1, fetched_at: '2026-12-15T00:00:00Z' };
  const countries = { US: Array(6).fill(row), BR: Array(5).fill(row), JP: Array(4).fill(row), RU: [], CN: [] };
  await runInNewContext(source, {
    Intl,
    AbortSignal: function AbortSignal() {},
    Option: function Option(text, value) { this.value = value; },
    document: { getElementById: (id) => (id === 'gaming-country' ? select : {}), createElement: node },
    fetch: async () => ({ ok: true, json: async () => ({ countries }) }),
  });
  assert.deepEqual(options, ['BR', 'US']);
  assert.equal(select.value, 'US');
});
