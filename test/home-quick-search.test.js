const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('homepage YouTube quick search only adds an @ prefix when the input needs one', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const script = html.match(/const isLink = .*;\n\s*sIn\.addEventListener\('input',[\s\S]*?\n\s*\}\);/)?.[0];
  assert.ok(script);
  let onInput;
  const classes = new Set();
  const sIn = {
    value: '',
    parentElement: {
      classList: {
        toggle: (name, force) => force ? classes.add(name) : classes.delete(name),
      },
    },
    addEventListener: (type, callback) => {
      assert.equal(type, 'input');
      onInput = callback;
    },
  };
  vm.runInNewContext(script, { sIn });

  for (const [value, hidesPrefix] of [
    ['MrBeast', false],
    ['@MrBeast', true],
    ['  @MrBeast', true],
    ['https://www.youtube.com/@MrBeast', true],
    ['UCX6OQ3DkcsbYNE6H8uQQuVA', true],
    ['', false],
  ]) {
    sIn.value = value;
    onInput();
    assert.equal(classes.has('raw'), hidesPrefix, value);
    assert.equal(sIn.value, value);
  }
});

test('a successful channel lookup falls back to keepalive when a beacon cannot be queued', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const script = html.match(/function countLookup\(result\) \{[\s\S]+?\n    \}/)?.[0];
  assert.ok(script);
  const channel = 'UCX6OQ3DkcsbYNE6H8uQQuVA';
  const result = { entity: { handles: { youtube_channel_id: channel } } };
  for (const [sendBeacon, expected] of [[undefined, 1], [() => false, 1], [() => { throw Error('blocked'); }, 1], [() => true, 0]]) {
    const calls = [];
    const context = { Blob, navigator: { sendBeacon }, fetch: async (...args) => { calls.push(args); } };
    vm.runInNewContext(script, context);
    assert.equal(context.countLookup(result), result);
    assert.equal(context.countLookup({}).entity, undefined);
    assert.equal(calls.length, expected);
    if (!expected) continue;
    const [url, options] = calls[0];
    assert.equal(url, '/api/search-count');
    assert.equal(options.method, 'POST');
    assert.equal(options.keepalive, true);
    assert.deepEqual(JSON.parse(await options.body.text()), { channel_id: channel });
  }
});
