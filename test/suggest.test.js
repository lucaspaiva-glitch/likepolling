'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const source = readFileSync(join(__dirname, '../assets/suggest.js'), 'utf8');

function setup() {
  const timers = [];
  const node = () => ({
    attrs: {}, children: [],
    append(...children) { this.children.push(...children); },
    setAttribute(key, value) { this.attrs[key] = value; },
    removeAttribute(key) { delete this.attrs[key]; },
    addEventListener(name, handler) { this[name] = handler; },
  });
  const wrap = node(), box = node();
  const input = Object.assign(node(), { id: 'e1', value: 'Anitta', dataset: {}, before() {} });
  const document = { activeElement: input, createElement: (tag) => tag === 'span' ? wrap : box };
  let resolve;
  const response = new Promise((done) => { resolve = done; });
  const window = {};
  runInNewContext(source, {
    document, window, fetch: () => response,
    setTimeout(fn) { timers.push(fn); }, clearTimeout() {},
  });
  window.LPSuggest(input);
  input.input();
  const rendering = timers.shift()();
  return {
    box, input,
    blur() { document.activeElement = null; input.blur(); timers.shift()(); },
    async finish() {
      resolve({ ok: true, json: async () => ({ items: [{ title: 'Anitta', type: 'Singer' }] }) });
      await rendering;
    },
  };
}

test('suggestions that arrive after blur do not reopen the popup', async () => {
  const { box, input, blur, finish } = setup();
  blur();
  await finish();
  assert.equal(box.hidden, true);
  assert.equal(input.attrs['aria-expanded'], 'false');
});

test('suggestions still open when their input is focused', async () => {
  const { box, input, finish } = setup();
  await finish();
  assert.equal(box.hidden, false);
  assert.equal(input.attrs['aria-expanded'], 'true');
});
