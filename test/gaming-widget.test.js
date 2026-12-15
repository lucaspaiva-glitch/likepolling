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
