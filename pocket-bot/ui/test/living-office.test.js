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
  const counters = ['files', 'vault', 'checks', 'files'].map(officeCount => ({
    dataset: {officeCount},
    style: {setProperty(name, value) { this[name] = value; }}
  }));
  const properties = {};
  const scene = {parentElement: {style: {setProperty: (name, value) => { properties[name] = value; }}}};
  const callbacks = new Set();
  const stamps = {licenseEditionStamp: {}, roomEditionStamp: {}};
  const window = {};
  const context = vm.createContext({
    window, document: {getElementById: id => stamps[id] ?? (id === 'officeScene' ? scene : card), querySelectorAll: () => counters},
    setTimeout: cb => { callbacks.add(cb); return cb; },
    clearTimeout: cb => callbacks.delete(cb)
  });
  vm.runInContext(read('room-packs.js').toString(), context);
  vm.runInContext(read('living-office.js').toString(), context);
  return {office: window.pocketOffice, card, counters, callbacks, scene, properties, stamps};
}

test('all collectible plaques show the set badge and only unlocked numbered copies add a serial', () => {
  const {office, stamps} = mount();
  editions.forEach((edition, i) => {
    const badge = `${edition.toUpperCase()} · 0${i + 1}/05`;
    office.mount(edition);
    assert.equal(stamps.licenseEditionStamp.textContent, badge);
    assert.equal(stamps.roomEditionStamp.textContent, badge);
    office.renderEditionStamp(edition, 1);
    assert.equal(stamps.roomEditionStamp.textContent, badge + ' · #0001');
    assert.equal(stamps.licenseEditionStamp.textContent, badge);
    for (const legacyOrInvalid of [undefined, null, 0, '1']) {
      office.renderEditionStamp(edition, legacyOrInvalid);
      assert.equal(stamps.roomEditionStamp.textContent, badge);
    }
  });
});

test('the plate and animated hardware share one recessed scene behind the conversation', () => {
  const html = read('index.html').toString();
  assert.match(html, /id="chatCard"[\s\S]*class="office-room">\s*<div id="officeScene" class="office-scene" aria-hidden="true"><\/div>\s*<div id="chatStream"[\s\S]*class="chat-composer"/);
  const css = read('living-office.css').toString();
  assert.match(css, /prefers-reduced-motion: reduce/);
  const {office, scene, properties} = mount();
  for (const edition of editions) {
    office.mount(edition);
    const bands = [...scene.innerHTML.matchAll(/class="office-band office-(\w+)-band" viewBox="(\d+) (\d+) (\d+) (\d+)" preserveAspectRatio="([^"]+)"/g)];
    assert.deepEqual(bands.map(band => [band[1], band[6]]),
      [['upper', 'xMidYMin slice'], ['wall', 'none'], ['lower', 'xMidYMax slice']]);
    for (const [band, next] of [[bands[0], bands[1]], [bands[1], bands[2]]]) {
      assert.equal(band[2], next[2]);
      assert.equal(band[4], next[4]);
      assert.equal(+band[3] + +band[5], +next[3]);
    }
    assert.equal(properties['--upper-band'], bands[0][5] / bands[0][4]);
    assert.equal(properties['--lower-band'], bands[2][5] / bands[2][4]);
    for (const suffix of ['room-plate', 'hardware']) {
      const file = `rooms/${edition}-${suffix}.webp`;
      assert(scene.innerHTML.includes(`href="${file}"`), edition);
      assert.equal(read(file).toString('ascii', 8, 12), 'WEBP');
    }
  }
  const before = scene.innerHTML;
  office.mount('');
  office.mount('../missing');
  office.mount('constructor');
  assert.equal(scene.innerHTML, before);
});

test('the conversation wall clears the instruments that border it', () => {
  const {office, properties} = mount();
  const border = (edition, name, frameStart, width) => {
    office.mount(edition);
    const band = {top: '--upper-band', bottom: '--lower-band'}[name];
    const inset = band ? properties[band] - properties[`--wall-${name}`] : properties[`--wall-${name}`];
    return frameStart + Math.round(inset * width);
  };
  assert(border('lucas', 'top', 158, 970) >= 303);
  assert(border('walt', 'top', 147, 978) >= 402);
  assert(749 - (border('arnold', 'bottom', 0, 1026)) <= 515);
  assert(border('alan', 'top', 114, 1001) >= 359);
  assert(756 - (border('alan', 'bottom', 0, 1001)) < 661);
  assert(1495 - (border('carlos', 'right', 0, 1038)) <= 1225);
});

test('both chat roles let each room show through while keeping WCAG AA text contrast', () => {
  const css = read('living-office.css').toString();
  const glass = css.match(/\.office-room \.msg\.thread-text\s*\{([^}]+)\}/)[1];
  assert.match(glass, /background:\s*rgb\(var\(--message-tint\) \/ var\(--message-alpha\)\);/);
  assert.match(glass, /-webkit-backdrop-filter:\s*blur\([1-9]\d*px\);/);
  assert.match(glass, /\n\s*backdrop-filter:\s*blur\([1-9]\d*px\);/);
  const opacity = rule => Number(rule.match(/--message-alpha:\s*([.\d]+);/)[1]);
  const user = css.match(/\.office-room \.msg\.user\.thread-text\s*\{([^}]+)\}/)[1];
  const alphas = [opacity(glass), opacity(user)];
  const luminance = rgb => rgb.map(channel => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
  const ink = glass.match(/\n\s*color:\s*#([\da-f]{6});/)[1].match(/../g).map(channel => parseInt(channel, 16));
  for (const edition of editions) {
    const tint = css.match(new RegExp(`\\[data-edition=${edition}\\] \\.office-room\\s*\\{\\s*--message-tint:\\s*([\\d ]+);`))[1]
      .split(' ').map(Number);
    for (const alpha of alphas) {
      assert(alpha > 0 && alpha < 1);
      const darkestGlass = luminance(tint.map(channel => channel * alpha));
      const contrast = (darkestGlass + 0.05) / (luminance(ink) + 0.05);
      assert(contrast >= 4.5, `${edition} at alpha ${alpha}: ${contrast.toFixed(2)}:1 over black`);
    }
  }
});

test('the split-flap boards use SVG text and keep their edition-specific labels and counters', () => {
  const {office, scene} = mount();
  office.mount('arnold');
  assert.doesNotMatch(scene.innerHTML, /foreignObject/i);
  assert.deepEqual([...scene.innerHTML.matchAll(/<text [^>]+>([^<]+)<\/text>/g)].map(match => match[1]),
    ['FILES', '0', 'VAULT', '0', 'CHECK', '0']);
  assert.deepEqual([...scene.innerHTML.matchAll(/<text [^>]+data-office-count="([^"]+)"/g)].map(match => match[1]),
    ['files', 'vault', 'checks']);
  office.mount('carlos');
  assert.doesNotMatch(scene.innerHTML, /foreignObject|data-office-count/i);
  assert.deepEqual([...scene.innerHTML.matchAll(/<text [^>]+>([^<]+)<\/text>/g)].map(match => match[1]),
    ['HOOK', 'ANGLE', 'SHIP', '·', '·']);
  office.mount('alan');
  assert.doesNotMatch(scene.innerHTML, /office-flap/);
});

test('Arnold displays real active-book sources and replies and counts built local books', () => {
  const {office, counters} = mount();
  const isPersonal = key => ['personal', 'book1'].includes(key);
  const values = () => counters.map(cell => cell.textContent);
  office.updateCounts({}, 'personal', isPersonal);
  assert.deepEqual(values(), ['0', '0', '0', '0']);
  assert.equal(counters[2].style['--count-length'], 1);
  office.updateCounts({
    personal: {built: true, items: [
      {kind: 'file', signature: 'disk'}, {kind: 'file'}, {kind: 'file', sample: true}, {kind: 'note'}
    ], thread: [{role: 'bot'}, {role: 'user'}, {role: 'bot'}]},
    book1: {built: false, items: []},
    storybook: {built: true, items: []}
  }, 'personal', isPersonal);
  assert.deepEqual(values(), ['1', '1', '2', '1']);
  office.updateCounts({
    personal: {items: [], thread: Array.from({length: 120}, () => ({role: 'bot'}))}
  }, 'personal', isPersonal);
  assert.equal(counters[2].textContent, '120');
  assert.equal(counters[2].style['--count-length'], 3);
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
