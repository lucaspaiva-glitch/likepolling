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
