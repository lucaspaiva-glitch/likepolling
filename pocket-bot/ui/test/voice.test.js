const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('index.html');
const native = read('native.js');
const appScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const appRange = (start, end) => {
  const from = appScript.indexOf(start), to = appScript.indexOf(end);
  assert(from >= 0 && to > from, `missing app range ${start}`);
  return appScript.slice(from, to);
};
const translations = appRange('const workspaceKeys', 'function briefProgress');
const controls = appRange('const voiceSamples', "window.visualViewport?.addEventListener('resize'");
const locales = ['en', 'en-GB', 'pt', 'pt-PT', 'es', 'fr', 'de', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja'];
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

function harness(bridge = {}) {
  const elements = new Map(), page = element(), timers = new Map(), calls = [];
  const byId = id => elements.get(id) || elements.set(id, element()).get(id);
  let now = 0, nextTimer = 0;
  const statuses = bridge.statuses || [];
  const record = (name, result) => async args => { calls.push(args ? [name, {...args}] : [name]); return result(args); };
  const sandbox = vm.createContext({
    document: {documentElement: {classList: {contains: () => false}}, getElementById: byId, addEventListener: page.addEventListener, querySelector: () => null, querySelectorAll: () => []},
    window: {addEventListener: page.addEventListener},
    performance: {now: () => now},
    setTimeout: (callback, delay) => { timers.set(++nextTimer, {callback, at: now + delay}); return nextTimer; },
    clearTimeout: id => timers.delete(id),
    Event: class {},
    playCue() {}, toggleChat() {},
    pocketBridge: {
      available: true,
      voice_start: record('start', bridge.start || (() => 7)),
      voice_stop: record('stop', bridge.stop || (() => 'hello there')),
      voice_cancel: record('cancel', () => {}),
      voice_prepare: record('prepare', () => statuses.shift()),
      voice_status: record('status', () => statuses.shift()),
      voice_cancel_download: record('cancel download', () => {})
    }
  });
  vm.runInContext(native, sandbox);
  vm.runInContext(translations + controls, sandbox);
  const advance = async ms => {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= now && timers.delete(id)) timer.callback();
    }
    await flush();
  };
  const mic = byId('micBtn');
  return {
    calls, advance, sandbox,
    names: () => calls.map(([name]) => name),
    status: () => byId('voiceStatus').textContent,
    listening: () => byId('orbWrap').getAttribute('data-listening') !== undefined,
    input: byId('chatInput'),
    cancelButton: byId('cancelListening'),
    async down() { mic.emit('pointerdown'); await flush(); },
    async up() { mic.emit('pointerup'); await flush(); },
    async key(type, event) { page.emit(type, event); await flush(); },
    run: code => vm.runInContext(code, sandbox)
  };
}
const ctrlSpace = {code: 'Space', key: ' ', ctrlKey: true};

test('holding Mic records and appends editable text to the chat input', async () => {
  const h = harness();
  h.input.value = 'Draft:';
  h.run("curLang = 'pt-PT'");
  await h.down();
  assert.equal(h.listening(), true);
  await h.advance(800);
  await h.up();
  assert.deepEqual(h.calls, [['start'], ['stop', {session: 7, locale: 'pt-PT'}]]);
  assert.equal(h.input.value, 'Draft: hello there');
  assert.equal(h.listening(), false);
  assert.equal(h.cancelButton.hidden, true);
});

test('the orb does not pulse before the microphone is open', async () => {
  let open;
  const h = harness({start: () => new Promise(resolve => { open = resolve; })});
  await h.down();
  assert.equal(h.listening(), false);
  open(3);
  await flush();
  assert.equal(h.listening(), true);
});

test('a single tap is discarded and a double tap locks until the next press', async () => {
  const h = harness();
  await h.down();
  await h.advance(50);
  await h.up();
  await h.advance(300);
  assert.deepEqual(h.names(), ['start', 'cancel']);
  assert.equal(h.input.value, '');

  await h.down();
  await h.advance(50);
  await h.up();
  await h.advance(100);
  await h.down();
  await h.up();
  await h.advance(5000);
  assert.equal(h.status(), 'Hands-free listening');
  assert.deepEqual(h.names(), ['start', 'cancel', 'start', 'cancel', 'start']);
  await h.down();
  await h.up();
  assert.deepEqual(h.names(), ['start', 'cancel', 'start', 'cancel', 'start', 'stop']);
  assert.equal(h.input.value, 'hello there');
});

test('the microphone closes between the taps of a double tap', async () => {
  let id = 0;
  const h = harness({start: () => ++id});
  await h.down();
  await h.advance(50);
  await h.up();
  assert.deepEqual(h.calls, [['start'], ['cancel', {session: 1}]]);
  await h.advance(100);
  await h.down();
  await h.up();
  await h.down();
  await h.up();
  assert.deepEqual(h.calls.slice(2), [['start'], ['stop', {session: 2, locale: 'en'}]]);
});

test('a second tap waits for a slow microphone to close before recording again', async () => {
  const opens = [];
  const h = harness({start: () => new Promise(resolve => opens.push(resolve))});
  await h.down();
  await h.advance(50);
  await h.up();
  await h.down();
  assert.deepEqual(h.names(), ['start']);
  opens[0](1);
  await flush();
  assert.deepEqual(h.names(), ['start', 'cancel', 'start']);
  assert.equal(h.listening(), false);
  opens[1](2);
  await flush();
  assert.equal(h.listening(), true);
});

test('Ctrl+Space holds, double-tap locks, and a further press finishes', async () => {
  const h = harness();
  await h.key('keydown', ctrlSpace);
  await h.advance(500);
  await h.key('keyup', ctrlSpace);
  assert.deepEqual(h.names(), ['start', 'stop']);

  await h.key('keydown', ctrlSpace);
  await h.advance(50);
  await h.key('keyup', ctrlSpace);
  await h.advance(100);
  await h.key('keydown', ctrlSpace);
  await h.key('keyup', ctrlSpace);
  await h.advance(5000);
  assert.equal(h.listening(), true);
  await h.key('keydown', ctrlSpace);
  assert.deepEqual(h.names(), ['start', 'stop', 'start', 'cancel', 'start', 'stop']);
});

test('Esc cancels listening and discards a transcription in progress', async () => {
  let finish;
  const h = harness({stop: () => new Promise(resolve => { finish = resolve; })});
  await h.down();
  await h.key('keydown', {key: 'Escape'});
  assert.deepEqual(h.names(), ['start', 'cancel']);

  await h.down();
  await h.advance(800);
  await h.up();
  assert.equal(h.status(), 'Transcribing on this device…');
  await h.key('keydown', {key: 'Escape'});
  finish('too late');
  await flush();
  assert.equal(h.input.value, '');
  assert.equal(h.status(), 'Hold Mic or Ctrl+Space to talk');
});

test('a recording is finished automatically at five minutes', async () => {
  const h = harness();
  h.run('toggleBornVoice()');
  await flush();
  await h.advance(5 * 60 * 1000);
  assert.deepEqual(h.names(), ['start', 'stop']);
});

test('the first tap downloads the model with inline progress', async () => {
  const h = harness({
    start: () => Promise.reject('model'),
    statuses: [
      {state: 'downloading', received: 0, total: 487601967},
      {state: 'downloading', received: 243800984, total: 487601967},
      {state: 'ready'}
    ]
  });
  await h.down();
  await h.advance(50);
  await h.up();
  assert.equal(h.status(), 'Downloading the voice model… 0% · 488 MB');
  assert.equal(h.cancelButton.textContent, 'Cancel download');
  await h.advance(500);
  assert.equal(h.status(), 'Downloading the voice model… 50% · 488 MB');
  assert.equal(h.listening(), false);
  await h.advance(500);
  assert.equal(h.status(), 'Voice is ready. Hold Mic to talk.');
  assert.deepEqual(h.names(), ['start', 'prepare', 'status', 'status']);
});

test('Esc cancels the model download', async () => {
  const h = harness({
    start: () => Promise.reject('model'),
    statuses: [{state: 'downloading', received: 1, total: 100}, {state: 'missing'}]
  });
  await h.down();
  await h.key('keydown', {key: 'Escape'});
  await h.advance(500);
  assert.deepEqual(h.names(), ['start', 'prepare', 'cancel download', 'status']);
  assert.equal(h.status(), 'Hold Mic or Ctrl+Space to talk');
});

test('offline, download, checksum, microphone and speech errors are shown inline', async () => {
  for (const [code, message] of [['offline', /offline/], ['download', /download failed/], ['checksum', /damaged/]]) {
    const h = harness({start: () => Promise.reject('model'), statuses: [{state: 'error', error: code}]});
    await h.down();
    await flush();
    assert.match(h.status(), message);
  }
  const denied = harness({start: () => Promise.reject('microphone')});
  await denied.down();
  assert.match(denied.status(), /Microphone unavailable/);
  assert.equal(denied.listening(), false);
  const old = harness({start: () => Promise.reject('processor')});
  await old.down();
  assert.equal(old.status(), 'This processor is too old for voice.');
  assert.deepEqual(old.names(), ['start']);
  const silent = harness({stop: () => Promise.reject('no-speech')});
  await silent.down();
  await silent.advance(800);
  await silent.up();
  assert.equal(silent.status(), 'No speech heard. Try again.');
  assert.equal(silent.input.value, '');
});

test('every voice message is translated for all 13 locales', () => {
  const sandbox = vm.createContext({});
  vm.runInContext(native + translations, sandbox);
  const keys = vm.runInContext('[...voiceKeys, ...Object.values(voiceErrors), "Cancel listening"]', sandbox);
  for (const [, message] of native.matchAll(/'((?:Hands-free|Listening|Downloading|Transcribing|Voice is|Hold Mic|Cancel) [^']*)'/g)) {
    assert(keys.includes(message), message);
  }
  for (const error of vm.runInContext('Object.values(voiceErrors)', sandbox)) assert(keys.includes(error), error);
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
