import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { defaultName, nameError, parseName } from './pet-name.js';
import { describeBot, introduction } from './orb-text.js';

const source = readFileSync(new URL('./main.js', import.meta.url), 'utf8')
  .replace(/^import .+;\r?\n/gm, '');

function node(tag, textContent = '') {
  return {
    tag, textContent, hidden: false, children: [], dataset: {}, value: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    style: { setProperty() {} },
    setAttribute() {}, scrollIntoView() {}, focus() {}, matches: () => false, contains: () => false,
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
  };
}

const data = { ready: true, library: { level: 2, sources: [{ id: 7, title: 'Biology' }] } };

async function mount({ document: documentOverrides, ...overrides } = {}) {
  const nodes = new Map();
  const get = (id) => {
    if (!nodes.has(id)) {
      const element = node(id);
      element.hidden = ['menu', 'answer'].includes(id);
      nodes.set(id, element);
    }
    return nodes.get(id);
  };
  await runInNewContext(`(async () => { ${source} })()`, {
    defaultName, nameError, parseName, describeBot, introduction, TextEncoder,
    localStorage: { getItem: (key) => key === 'pocket-bot-introduced' ? 'yes' : defaultName },
    isTauri: () => true, voice: () => ({ stop() {} }), mountSections: () => {},
    clearTimeout, setTimeout,
    window: { addEventListener() {} },
    document: Object.defineProperties(
      { getElementById: get, createElement: node, querySelectorAll: () => [] },
      Object.getOwnPropertyDescriptors(documentOverrides ?? {}),
    ),
    listen: async () => {}, getCurrentWebview: () => ({ onDragDropEvent: async () => {} }),
    invoke: async () => data,
    ...overrides,
  });
  return get;
}

test('source deletion waits for Yes and Keep it cancels', async () => {
  const deleted = [];
  const get = await mount({
    invoke: async (command, args) => {
      if (command === 'delete_source') deleted.push(args.id);
      return data;
    },
  });
  const [, remove, confirmation] = get('sources').children[0].children;
  const [prompt, yes, keep] = confirmation.children;
  assert.equal(confirmation.hidden, true);
  remove.onclick();
  assert.equal(confirmation.hidden, false);
  assert.equal(prompt.textContent, 'Forget “Biology”?');
  assert.deepEqual(deleted, []);
  keep.onclick();
  assert.equal(confirmation.hidden, true);
  assert.equal(remove.hidden, false);
  assert.deepEqual(deleted, []);
  remove.onclick();
  yes.onclick();
  assert.deepEqual(deleted, [7]);
});

test('pin is suspended during a file chooser and restored after it fails', async () => {
  const calls = [];
  const get = await mount({
    getCurrentWindow: () => ({ setAlwaysOnTop: async (value) => calls.push(value) }),
    invoke: async (command) => command === 'picker_directory' ? 'C:\\Users\\Lucas\\Desktop' : data,
    open: async ({ defaultPath }) => { calls.push(defaultPath); throw new Error('Could not open'); },
  });
  await get('import').onclick();
  assert.deepEqual(calls, [false, 'C:\\Users\\Lucas\\Desktop', true]);
});

test('native file drop reads every path and gives one spoken summary', async () => {
  let handler;
  const taught = [];
  const spoken = [];
  const { dropSummary } = await import('./orb-text.js');
  const get = await mount({
    dropSummary, gulp() {},
    setTimeout: () => 1, clearTimeout() {},
    voice: () => ({ stop() {}, async say(text) { spoken.push(text); } }),
    getCurrentWebview: () => ({ async onDragDropEvent(callback) { handler = callback; } }),
    invoke: async (command, args) => {
      if (command === 'teach') {
        taught.push(args.path);
        if (args.path.endsWith('scan.pdf')) throw new Error('Unreadable file');
        return { ...data, preview: 'A note about plants.' };
      }
      return data;
    },
  });
  handler({ payload: { type: 'drop', paths: ['C:\\Users\\Lucas\\plants.txt', 'C:\\Users\\Lucas\\scan.pdf'] } });
  await new Promise(setImmediate);
  assert.deepEqual(taught, ['C:\\Users\\Lucas\\plants.txt', 'C:\\Users\\Lucas\\scan.pdf']);
  assert.equal(spoken.length, 1);
  assert.match(spoken[0], /A note about plants/);
  assert.match(spoken[0], /unlocked copy with selectable text/);
  assert.match(spoken[0], /What do you wanna know about these files\?$/);
  assert.equal(get('notice').textContent, spoken[0]);
  assert.equal(get('answer-text').textContent, spoken[0]);
  assert.equal(get('answer').hidden, false);
});

test('first launch shows and speaks the named bot’s onboarding only once', async () => {
  const values = new Map([['learning-bot-name', 'Lara']]);
  const spoken = [];
  const options = {
    localStorage: { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) },
    getCurrentWindow: () => ({ setSize: async () => {} }),
    LogicalSize: class {},
    voice: () => ({ stop() {}, async say(text) { spoken.push(text); } }),
    invoke: async () => ({ ready: false, library: { level: 1, sources: [] } }),
  };
  const get = await mount(options);
  assert.equal(get('answer').hidden, false);
  assert.equal(get('menu').hidden, true);
  const intro = get('answer-text').textContent;
  assert.deepEqual(spoken, [intro]);
  assert.match(intro, /Lara, your Like Polling \+ Pocket Bot/);
  assert.match(intro, /learn only from files you give me, answer with citations, and open Like Polling sections/);
  assert.match(intro, /1\. Drop files on me\.\n2\. Tap me to talk\. Tap again to stop\.\n3\. Hover over me to type or pick a section\./);
  const reopened = await mount(options);
  assert.equal(spoken.length, 1);
  await reopened('orb').onclick();
  assert.deepEqual(spoken, [intro, intro]);
  reopened('question').value = 'What can you do?';
  await reopened('ask-form').onsubmit({ preventDefault() {} });
  assert.equal(reopened('answer-text').textContent, intro);
  assert.equal(spoken.length, 2);
});

test('identity and library questions use local status instead of the answer model', async () => {
  const calls = [];
  const spoken = [];
  const get = await mount({
    getCurrentWindow: () => ({ setSize: async () => {} }),
    LogicalSize: class {},
    voice: () => ({ stop() {}, async listen() { return 'Who are you'; }, async say(text) { spoken.push(text); } }),
    invoke: async (command) => { calls.push(command); return data; },
  });
  await get('orb').onclick();
  assert.match(spoken[0], /level 2\.\nMy files: Biology\./);
  get('question').value = 'What do you know?';
  await get('ask-form').onsubmit({ preventDefault() {} });
  assert.equal(get('answer-text').textContent, spoken[0]);
  assert.deepEqual(calls, ['status']);
});

test('an overlong UTF-8 question stays in the input for editing', async () => {
  const calls = [];
  const get = await mount({ invoke: async (command) => { calls.push(command); return data; } });
  const question = 'é'.repeat(326);
  get('question').value = question;
  await get('ask-form').onsubmit({ preventDefault() {} });
  assert.equal(get('question').value, question);
  assert.equal(get('notice').textContent, 'Try a shorter question.');
  assert.deepEqual(calls, ['status']);
});

test('native window hide cancels a recording without submitting a question', async () => {
  let onHide;
  let finish;
  const calls = [];
  const get = await mount({
    listen: async (event, handler) => { if (event === 'pocket-hide') onHide = handler; },
    voice: () => ({
      listen: () => new Promise((resolve) => { finish = resolve; }),
      stop: () => finish(''),
    }),
    invoke: async (command) => { calls.push(command); return data; },
  });
  const recording = get('orb').onclick();
  onHide();
  await recording;
  assert.deepEqual(calls, ['status']);
});

test('hover opens only controls and crossing to the menu cancels its close delay', async () => {
  let close;
  let voiceStarts = 0;
  const get = await mount({
    setTimeout(callback) { close = callback; return 1; },
    clearTimeout() { close = undefined; },
    voice: () => ({ stop() {}, async listen() { voiceStarts++; } }),
  });
  const orb = get('orb');
  const menu = get('menu');
  assert.equal(menu.hidden, true);
  orb.onpointerenter();
  assert.equal(menu.hidden, false);
  assert.equal(get('answer').hidden, true);
  orb.onpointerleave();
  assert.equal(typeof close, 'function');
  menu.onpointerenter();
  assert.equal(close, undefined);
  await orb.onclick();
  assert.equal(voiceStarts, 1);
  menu.onpointerleave();
  close();
  assert.equal(menu.hidden, true);
});

test('a native orb drag does not start voice', async () => {
  let drags = 0;
  let voiceStarts = 0;
  const get = await mount({
    getCurrentWindow: () => ({ async startDragging() { drags++; } }),
    voice: () => ({ stop() {}, async listen() { voiceStarts++; } }),
  });
  const orb = get('orb');
  orb.setPointerCapture = orb.releasePointerCapture = () => {};
  orb.onpointerdown({ button: 0, screenX: 12, screenY: 12 });
  orb.onpointermove({ buttons: 1, screenX: 21, screenY: 12 });
  await orb.onclick({ detail: 1 });
  assert.equal(drags, 1);
  assert.equal(voiceStarts, 0);
});

test('moving the pointer away does not hide the menu while the question input has focus', async () => {
  let close;
  let focused;
  let blur;
  const get = await mount({
    document: { get activeElement() { return focused; } },
    window: { addEventListener(type, callback) { if (type === 'blur') blur = callback; } },
    setTimeout(callback) { close = callback; return 1; },
    clearTimeout() { close = undefined; },
  });
  const menu = get('menu');
  menu.contains = (element) => element === get('question');
  get('orb').onpointerenter();
  focused = get('question');
  menu.onpointerleave();
  close();
  assert.equal(menu.hidden, false);
  focused = get('orb');
  menu.onfocusout({ relatedTarget: focused });
  close();
  assert.equal(menu.hidden, true);
  get('orb').onpointerenter();
  focused = get('question');
  blur();
  assert.equal(menu.hidden, true);
});

test('the window stacks the menu without moving the orb when neither side fits, then shrinks', async () => {
  let position = { x: 224, y: 80 };
  let finish;
  let layout = new Promise((resolve) => { finish = resolve; });
  let close;
  const get = await mount({
    setTimeout(callback) { close = callback; return 1; },
    currentMonitor: async () => ({ scaleFactor: 1, workArea: { position: { x: 0, y: 0 }, size: { width: 640, height: 480 } } }),
    PhysicalPosition: class { constructor(x, y) { Object.assign(this, { x, y }); } },
    LogicalSize: class { constructor(width, height) { Object.assign(this, { width, height }); } },
    getCurrentWindow: () => ({
      innerPosition: async () => position,
      async setPosition(next) { position = next; },
      async setSize(size) { finish({ ...position, ...size }); },
    }),
  });
  const styles = {};
  get('shell').style.setProperty = (key, value) => { styles[key] = parseFloat(value); };
  get('orb').onpointerenter();
  const { x, y, width, height } = await layout;
  assert.ok(x >= 0 && x + width <= 640);
  assert.ok(y >= 0 && y + height <= 480);
  assert.equal(x + styles['--orb-left'], 224);
  assert.equal(y + styles['--orb-top'], 80);
  assert.equal(styles['--panel-top'], 176);
  layout = new Promise((resolve) => { finish = resolve; });
  get('orb').onpointerleave();
  close();
  assert.deepEqual(await layout, { x: 224, y: 80, width: 176, height: 176 });
});

test('the native hit region leaves idle margins and menu gaps outside the interactive window', async () => {
  const regions = [];
  let frame;
  let resized;
  const get = await mount({
    ResizeObserver: class { constructor(callback) { resized = callback; } observe() {} },
    requestAnimationFrame(callback) { frame = callback; },
    cancelAnimationFrame() {},
    invoke: async (command, args) => {
      if (command === 'shape_orb_window') regions.push(args);
      return data;
    },
  });
  get('orb').getBoundingClientRect = () => ({ left: 18, top: 18, right: 158, bottom: 158 });
  get('shell').dataset.state = 'idle';
  get('menu').getBoundingClientRect = () => ({ left: 188, top: 12, right: 474, bottom: 310 });
  frame();
  assert.equal(JSON.stringify(regions[0]), '{"orb":[18,18,158,158],"panels":[]}');
  get('orb').onpointerenter();
  resized();
  frame();
  assert.equal(JSON.stringify(regions[1]), '{"orb":[18,18,158,158],"panels":[[188,12,474,310]]}');
});
