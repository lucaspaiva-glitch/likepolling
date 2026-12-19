import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { defaultName, nameError, parseName } from './pet-name.js';

const source = readFileSync(new URL('./main.js', import.meta.url), 'utf8')
  .replace(/^import .+;\r?\n/gm, '');

function node(tag, textContent = '') {
  return {
    tag, textContent, hidden: false, children: [], dataset: {}, value: '',
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, scrollIntoView() {}, focus() {},
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
  };
}

const data = { ready: true, library: { level: 2, sources: [{ id: 7, title: 'Biology' }] } };

async function mount(overrides = {}) {
  const nodes = new Map();
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, node(id));
    return nodes.get(id);
  };
  await runInNewContext(`(async () => { ${source} })()`, {
    defaultName, nameError, parseName, localStorage: { getItem: () => defaultName },
    document: { getElementById: get, createElement: node, querySelectorAll: () => [] },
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
  const [remove, confirmation] = get('sources').children[0].children[1].children;
  const [prompt, choices] = confirmation.children;
  const [yes, keep] = choices.children;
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
    open: async () => { calls.push('open'); throw new Error('Could not open'); },
  });
  await get('pin').onclick();
  await get('import').onclick();
  assert.deepEqual(calls, [true, false, 'open', true]);
  assert.equal(get('pin').textContent, 'Pinned');
});

test('changing Write mode hides the previous draft and its export buttons', async () => {
  const get = await mount({
    invoke: async (command) => command === 'draft'
      ? { text: 'Draft', citations: [{ label: 1, title: 'Biology', location: 'Line 1' }] }
      : data,
  });
  get('write-input').value = 'Plants';
  get('write-kind').value = 'paper';
  get('write-form').onsubmit({ preventDefault() {} });
  await new Promise(setImmediate);
  assert.equal(get('drafts').hidden, false);
  const paper = get('drafts').children[0].children[1];
  paper.value = 'Edited paper';
  paper.oninput();
  get('write-kind').value = 'form';
  get('write-kind').onchange();
  assert.equal(get('drafts').hidden, true);
  assert.equal(get('export-draft').hidden, true);
  assert.equal(get('drafts').children.length, 0);
  get('write-kind').value = 'paper';
  get('write-kind').onchange();
  assert.equal(get('drafts').hidden, false);
  assert.equal(get('export-draft').hidden, false);
  assert.equal(get('drafts').children[0].children[1].textContent, 'Edited paper');
});
