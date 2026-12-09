'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const source = readFileSync(join(__dirname, '../assets/report.js'), 'utf8');

function reportPage(hash = '', respond = () => ({ need_countries: true })) {
  const calls = [], nodes = new Map();
  const local = new Map([['lp_report_countries', 'PT,BR']]);
  const el = (id) => {
    if (!nodes.has(id)) nodes.set(id, { hidden: true, addEventListener(name, fn) { this[name] = fn; } });
    return nodes.get(id);
  };
  runInNewContext(source, {
    window: { LPSuggest() {} }, location: { hash, search: '' }, URLSearchParams,
    document: { getElementById: el, addEventListener() {} },
    localStorage: { getItem: (key) => local.get(key), setItem: (key, value) => local.set(key, value) },
    fetch: async (_, init) => {
      calls.push(JSON.parse(init.body));
      return { ok: false, json: async () => respond(calls.at(-1)) };
    },
  });
  return { el, calls, submit: async () => { el('form').submit({ preventDefault() {} }); await new Promise(setImmediate); } };
}

test('a new country key never activates against the countries remembered from a previous checkout', async () => {
  const { el, calls, submit } = reportPage();
  el('key').value = 'new-key';
  await submit();
  assert.deepEqual(calls[0], { key: 'new-key', countries: '' });
  assert.equal(el('pick').hidden, false);
  assert.equal(el('p1').value, 'PT');
  el('key').value = 'different-key';
  await submit();
  assert.deepEqual(calls[1], { key: 'different-key', countries: '' });
  el('p1').value = 'US';
  el('p2').value = '';
  await submit();
  assert.deepEqual(calls[2], { key: 'different-key', countries: 'US' });
});

test('opening a key from a link uses the signed instance, not stale country preferences', () => {
  const { calls } = reportPage('#k=old-key&i=old-instance');
  assert.deepEqual(calls[0], { key: 'old-key', instance: 'old-instance' });
});

test('switching pack slots requires a new country selection before saving', async () => {
  const { el, calls, submit } = reportPage('', ({ slot }) => slot ? { need_countries: true } : { pack_slots: [] });
  el('key').value = 'pack-key';
  await submit();
  assert.equal(el('pick-pack').hidden, false);
  el('pack-type').value = 'country';
  await submit();
  assert.deepEqual(calls.at(-1), { key: 'pack-key', countries: '', slot: '1', report_type: 'country' });
  assert.equal(el('pick').hidden, false);
  el('pack-slot').selectedOptions = [{ dataset: {} }];
  el('pack-slot').change();
  el('pack-slot').value = '2';
  el('pack-type').value = 'country';
  await submit();
  assert.deepEqual(calls.at(-1), { key: 'pack-key', countries: '', slot: '2', report_type: 'country' });
  await submit();
  assert.equal(calls.at(-1).countries, 'PT,BR');
});
