const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => readFileSync(join(__dirname, '..', file));
const editions = ['lucas', 'walt', 'arnold', 'alan', 'carlos'];

function mount() {
  const card = {
    dataset: {},
    removeAttribute(name) {
      delete this.dataset[name.replace(/^data-/, '').replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())];
    },
    toggleAttribute(name, force) { this[name] = force; },
    style: {setProperty() {}}
  };
  const counters = ['files', 'vault', 'checks', 'files'].map(officeCount => ({dataset: {officeCount}}));
  const callbacks = new Set();
  const window = {};
  vm.runInNewContext(read('living-office.js').toString(), {
    window, document: {getElementById: () => card, querySelectorAll: () => counters},
    setTimeout: cb => { callbacks.add(cb); return cb; },
    clearTimeout: cb => callbacks.delete(cb)
  });
  return {office: window.pocketOffice, card, counters, callbacks};
}

test('both decorative rails are in the chat card and use packaged WebP room art', () => {
  const html = read('index.html').toString();
  assert.match(html, /id="chatCard"[\s\S]*class="office-rail" aria-hidden="true"[\s\S]*id="chatStream"[\s\S]*class="office-sill" aria-hidden="true"[\s\S]*class="chat-composer"/);
  const css = read('living-office.css').toString();
  assert.match(css, /prefers-reduced-motion: reduce/);
  for (const edition of editions) {
    assert.equal(html.match(new RegExp(`data-office="${edition}"`, 'g')).length, 2);
    const art = [...css.matchAll(/url\("(figures\/office-[^"]+)"\)/g)].filter(([,file]) => file.includes(`office-${edition}-`));
    assert(art.length >= 2, edition);
    for (const [, file] of art) assert.equal(read(file).toString('ascii', 8, 12), 'WEBP');
  }
});

test('Arnold displays real active-book sources and replies and counts built local books', () => {
  const {office, counters} = mount();
  const isPersonal = key => ['personal', 'book1'].includes(key);
  const values = () => counters.map(cell => cell.textContent);
  office.updateCounts({}, 'personal', isPersonal);
  assert.deepEqual(values(), ['0', '0', '0', '0']);
  office.updateCounts({
    personal: {built: true, items: [
      {kind: 'file', signature: 'disk'}, {kind: 'file'}, {kind: 'file', sample: true}, {kind: 'note'}
    ], thread: [{role: 'bot'}, {role: 'user'}, {role: 'bot'}]},
    book1: {built: false, items: []},
    storybook: {built: true, items: []}
  }, 'personal', isPersonal);
  assert.deepEqual(values(), ['1', '1', '2', '1']);
});

test('new pulses replace pending pulses, do not animate closed chat, and do not infer verdicts from prose', () => {
  const {office, card, callbacks} = mount();
  card.hidden = true;
  office.pulse('entry');
  assert.equal(callbacks.size, 0);
  card.hidden = false;
  office.pulse('drop');
  office.pulse('reply', 'Verdict: TWEAK HOOK.');
  assert.deepEqual(card.dataset, {officeFocus: 'reply', officeCue: 'reply', officeVerdict: 'tweak'});
  assert.equal(callbacks.size, 1);
  office.pulse('reply', 'I would not ship it.');
  assert.equal(card.dataset.officeVerdict, undefined);
  [...callbacks][0]();
  assert.equal(card.dataset.officeCue, undefined);
  office.reset();
  assert.deepEqual(card.dataset, {});
  office.setThinking('native', true);
  office.setThinking('simulation', true);
  office.setThinking('native', false);
  assert.equal(card['data-office-thinking'], true);
  office.setThinking('simulation', false);
  assert.equal(card['data-office-thinking'], false);
});
