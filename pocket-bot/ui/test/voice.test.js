const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('index.html');
const drop = read('drop.js');
const appScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const appRange = (start, end) => {
  const from = appScript.indexOf(start), to = appScript.indexOf(end);
  assert(from >= 0 && to > from, `missing app range ${start}`);
  return appScript.slice(from, to);
};
const translations = appRange('const workspaceKeys', 'function briefProgress');
const controls = appRange('const voiceSamples', "window.visualViewport?.addEventListener('resize'");
const locales = ['en', 'en-GB', 'pt', 'pt-PT', 'es', 'fr', 'de', 'it', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja'];
const flush = () => new Promise(resolve => setImmediate(resolve));

function element() {
  const attributes = new Map(), listeners = {};
  return {
    textContent: '', value: '', hidden: false, dataset: {}, isConnected: true,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: name => attributes.delete(name),
    toggleAttribute: (name, on) => on ? attributes.set(name, '') : attributes.delete(name),
    getAttribute: name => attributes.get(name),
    addEventListener: (type, listener) => { listeners[type] = listener; },
    emit: (type, event = {}) => listeners[type]?.({button: 0, isPrimary: true, pointerId: 1, detail: 1, preventDefault() {}, ...event}),
    dispatchEvent() {}, focus() {}, setPointerCapture() {}, getClientRects: () => [1], querySelector: () => null
  };
}

const agents = {
  'Press Windows + H, then talk.': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  'Press your Mac’s Dictation key (F5, or Fn twice), then talk.': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
  'Tap the mic on your keyboard, then talk.': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
  'Use your system dictation, then talk.': 'Mozilla/5.0 (X11; Linux x86_64)'
};

function harness({available = true, pwa = false, agent = agents['Press Windows + H, then talk.']} = {}) {
  const elements = new Map(), page = element();
  const byId = id => elements.get(id) || elements.set(id, element()).get(id);
  let focused = 0, cues = 0;
  byId('chatInput').focus = () => focused++;
  const window = {addEventListener: page.addEventListener, pocketPwa: pwa ? {} : undefined};
  const sandbox = vm.createContext({
    document: {documentElement: {classList: {contains: () => false}}, getElementById: byId, addEventListener: page.addEventListener, querySelector: () => null, querySelectorAll: () => []},
    window,
    navigator: {userAgent: agent},
    performance: {now: () => 0},
    setTimeout: () => 1, clearTimeout() {},
    Event: class {},
    playCue: () => cues++, toggleChat() {},
    pocketBridge: {available}
  });
  vm.runInContext(drop, sandbox);
  vm.runInContext(translations + controls, sandbox);
  const mic = byId('micBtn');
  return {
    mic, sandbox,
    focused: () => focused,
    status: () => byId('voiceStatus').textContent,
    listening: () => byId('orbWrap').getAttribute('data-listening') !== undefined,
    run: code => vm.runInContext(code, sandbox),
    key: event => page.emit('keydown', event)
  };
}

test('Mic hands off to the operating system dictation in the app and on the phone', () => {
  for (const [hint, agent] of Object.entries(agents)) {
    const h = harness({agent});
    h.mic.emit('pointerdown');
    h.mic.emit('click');
    assert.equal(h.focused(), 1);
    assert.equal(h.status(), hint);
    assert.equal(h.listening(), false);
  }
  const phone = harness({available: false, pwa: true});
  phone.mic.emit('click');
  assert.equal(phone.focused(), 1);
  const keyboard = harness();
  keyboard.key({code: 'Space', ctrlKey: true});
  assert.equal(keyboard.focused(), 1);
});

test('the public browser demo keeps hold-to-talk', () => {
  const h = harness({available: false});
  h.mic.emit('pointerdown');
  assert.equal(h.listening(), true);
  assert.equal(h.focused(), 0);
});

test('no speech model or recorder ships with the app', () => {
  assert.doesNotMatch(read('tauri-bridge.js') + read('native.js'), /voice_(start|stop|prepare)/);
  assert.doesNotMatch(read('../src-tauri/Cargo.toml') + read('../Cargo.toml'), /pocket-bot-voice|whisper/);
});

test('every dictation hint is translated for all 14 locales', () => {
  const sandbox = vm.createContext({});
  vm.runInContext(translations, sandbox);
  const keys = vm.runInContext('voiceKeys', sandbox);
  for (const hint of Object.keys(agents)) assert(keys.includes(hint), hint);
  const options = [...html.match(/<select id="langSelect"[\s\S]*?<\/select>/)[0].matchAll(/value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual([...options].sort(), [...locales].sort());
  for (const locale of locales.filter(locale => !locale.startsWith('en'))) {
    for (const key of keys) {
      const text = vm.runInContext(`curLang = ${JSON.stringify(locale)}; ui(${JSON.stringify(key)})`, sandbox);
      assert(text && text !== key, `${locale}: ${key}`);
    }
  }
});

test('listening motion stays on the edition figure and honors reduced motion', () => {
  const rules = [...(html + read('native.css')).matchAll(/^\s*([^{}\n]*\[data-listening\][^{}\n]*)\{([^}]*)\}/gm)];
  assert(rules.length);
  for (const [, selector] of rules) assert.match(selector, /\.room-figure/);
  const css = read('native.css');
  const motion = css.match(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n}/)[1];
  assert.match(motion, /\.worker-eyes > span::after\s*\{\s*animation: workerBlink/);
  assert.match(motion, /\[data-thinking\][^\n]+\.worker-eyes > span::before\s*\{\s*animation: workerScan/);
  assert.match(motion, /\.worker-figure\s*\{\s*animation: workerHover/);
  assert.doesNotMatch(css.replace(motion, ''), /animation:\s*worker(?:Blink|Scan|Hover)/);
  assert.doesNotMatch(css, /\.worker-eyes::after/);
  assert.equal([...html.matchAll(/class="worker-eyes"/g)].length, 2);
});
