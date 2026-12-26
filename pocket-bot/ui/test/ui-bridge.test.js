const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('index.html');
const bridge = read('tauri-bridge.js');
const native = read('native.js');
const appScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const appRange = (start, end) => appScript.slice(appScript.indexOf(start), appScript.indexOf(end));
const commands = [
  'license_status', 'license_activate',
  'brand_book_save', 'brand_book_load', 'brand_book_export_md',
  'personas_list', 'persona_get', 'persona_set',
  'partner_memory_list', 'partner_memory_upsert', 'partner_memory_delete',
  'tts_status', 'tts_set_enabled', 'tts_speak', 'tts_stop',
  'ingest_paths', 'organize_preview', 'organize_apply', 'organize_undo',
  'organize_trash', 'brain_query', 'brain_status', 'net_fetch_v1', 'voice_status',
  'voice_prepare', 'voice_cancel_download', 'voice_start', 'voice_stop', 'voice_cancel',
  'pick_sources', 'pick_source_folder', 'pick_brain', 'read_pdf', 'save_markdown',
  'updater_check', 'updater_install'
];

function load(tauri) {
  const window = tauri === undefined ? {} : { __TAURI__: tauri };
  const classes = new Set();
  const sandbox = vm.createContext({ window, document: { documentElement: { classList: classes } } });
  vm.runInContext(bridge, sandbox);
  return { api: window.pocketBridge, classes, sandbox };
}

test('all native commands route to Tauri with their names and arguments', async () => {
  const core = {
    invoke(command, args) {
      assert.equal(this, core);
      return Promise.resolve({ command, args });
    }
  };
  const { api, classes } = load({ core });
  assert.equal(api.available, true);
  assert(classes.has('pocket-native'));
  assert(classes.has('pocket-locked'));
  for (const command of commands) {
    const args = { example: command };
    assert.deepEqual(await api[command](args, assert.fail), { command, args });
  }
});

test('missing or partial Tauri uses browser fallback with no exceptions', async () => {
  for (const tauri of [undefined, {}, { core: {} }]) {
    const { api, classes, sandbox } = load(tauri);
    assert.equal(api.available, false);
    assert.equal(classes.size, 0);
    for (const command of commands) {
      assert.equal(await api[command](), undefined);
      assert.equal(await api[command]({}, () => command), command);
    }
    await api.onFiles(assert.fail);
    await api.onUpdateProgress(assert.fail);
    sandbox.pocketBridge = api;
    sandbox.resetSim = initial => initial;
    vm.runInContext(native, sandbox);
    assert.equal(vm.runInContext('startPocketBot()', sandbox), true);
  }
});

test('update progress forwards only the payload and returns the unsubscribe callback', async () => {
  const payload = {downloaded: 42, total: 100, percent: 42};
  const unlisten = () => {};
  const {api} = load({
    core: {invoke: assert.fail},
    event: {listen: async (name, receive) => {
      assert.equal(name, 'pocket-bot-update-progress');
      receive({event: name, payload});
      return unlisten;
    }}
  });
  const updates = [];
  assert.equal(await api.onUpdateProgress(progress => updates.push(progress)), unlisten);
  assert.deepEqual(updates, [payload]);
});

test('native errors do not fall back to browser storage or simulations', async () => {
  const { api } = load({ core: { invoke: async () => { throw new Error('IPC unavailable'); } } });
  await assert.rejects(api.brand_book_save({}, assert.fail), /IPC unavailable/);
});

test('browser partners share local memory without claiming offline playback', async () => {
  const {api, sandbox} = load();
  vm.runInContext(read('partners.js'), sandbox);
  const saved = new Map();
  const storage = {getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value)};
  const client = sandbox.partnerClient(api, () => storage);
  const cards = await client.cards();
  assert.equal(JSON.stringify(cards.map(card => [card.id, card.accent_color])),
    JSON.stringify([['lucas', '#b91c1c'], ['walt', '#e85325'], ['arnold', '#4f6ef7'], ['alan', '#1f7a68'], ['carlos', '#8b5cf6']]));
  assert.equal(await client.get(), 'lucas');
  assert.equal((await client.list()).length, 0);
  const entry = {id: 'one', category: 'taste', content: '  Plain language  ', confidence: 1.5, updated_at: 1};
  const item = await client.save(entry);
  assert.equal(item.content, 'Plain language');
  assert.equal(item.confidence, 1);
  for (const card of cards) assert.equal(await client.select(card.id), card.id);
  assert.equal(await client.get(), 'carlos');
  assert.equal((await client.list())[0].content, item.content);
  await client.save({...item, category: 'rule', updated_at: 2});
  assert.equal((await client.list())[0].category, 'rule');
  await assert.rejects(client.select('unknown'), /Unknown partner/);
  await assert.rejects(client.save({...entry, content: ' '}), /Invalid memory/);
  assert.equal(await client.remove(item.id), true);
  assert.equal(await client.remove(item.id), false);
  assert.equal((await client.list()).length, 0);
  assert.equal((await client.status()).enabled, false);
  await assert.rejects(client.enable(true), /needs the native app/);
});

test('confirmed Reset demo clears partner controls and stored data while cancel keeps them', async () => {
  const {api, sandbox} = load();
  const items = new Map();
  const storage = {
    getItem: key => items.get(key),
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key)
  };
  const node = () => ({
    children: [], dataset: {}, style: {setProperty() {}}, events: {},
    addEventListener(name, callback) { this.events[name] = callback; },
    setAttribute(name, value) { this[name] = value; },
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; }
  });
  const nodes = new Map();
  const element = id => nodes.get(id) || nodes.set(id, node()).get(id);
  element('partnerMemory').hidden = false;
  element('partnerMemoryForm').reset = () => { element('partnerMemoryForm').draft = ''; };
  let confirmed = false;
  Object.assign(sandbox.window, {localStorage: storage, confirm: () => confirmed});
  const noop = () => {};
  Object.assign(sandbox, {
    pocketBridge: api, document: {getElementById: element, querySelector: () => ({}) , createElement: node},
    initialActiveCreators: [], initialArchivedCreators: [], matchMedia: () => ({matches: false}),
    clearTimeout: noop, addThreadMessage: noop, clearVoiceReview: noop, endVoice: noop, persistPersonal: noop,
    runPreflightVisual: noop, setChatOpen: noop, setDevice: noop, setGumroadUnlock: noop, setLang: noop,
    setOrb: noop, showHome: noop, stopCues: noop, stopReplay: noop, updateSoundControls: noop,
    ui: message => message
  });
  vm.runInContext('let intakeController, organizeTimer;' + read('partners.js') +
    appRange('function resetSim(', 'function setGumroadUnlock('), sandbox);
  const client = sandbox.partnerClient(api, () => storage);
  await client.select('carlos');
  await client.save({id: 'one', category: 'taste', content: 'Private demo note', confidence: 1, updated_at: 1});
  await sandbox.window.startPartners();
  assert.equal(element('partnerPicker').children[4]['aria-pressed'], 'true');
  vm.runInContext('resetSim()', sandbox);
  assert.equal((await client.list()).length, 1);
  assert.equal(await client.get(), 'carlos');
  confirmed = true;
  vm.runInContext('resetSim()', sandbox);
  const reloaded = sandbox.partnerClient(api, () => storage);
  assert.equal(await reloaded.get(), 'lucas');
  assert.equal((await reloaded.list()).length, 0);
  assert.equal(element('partnerPicker').children[0]['aria-pressed'], 'true');
  assert.equal(element('partnerPicker').children[4]['aria-pressed'], 'false');
  assert.equal(element('partnerMemory').hidden, true);
  assert.equal(element('partnerMemoryList').children[0].textContent, 'Nothing saved yet.');
  assert.doesNotThrow(() => sandbox.partnerClient({available: true}, assert.fail).reset());
});

test('spoken reply IPC can be stopped before playback completes', async () => {
  const commands = [];
  let finish;
  const {api, sandbox} = load({core: {invoke(command, args) {
    commands.push({command, args});
    return command === 'tts_speak' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({enabled: true});
  }}});
  const stop = {hidden: true};
  sandbox.document.getElementById = () => stop;
  sandbox.api = api;
  vm.runInContext(read('partners.js'), sandbox);
  const playback = vm.runInContext(`partners = partnerClient(api, () => { throw new Error('No browser storage'); });
    partners.enable(true).then(status => {
      spokenEnabled = status.enabled;
      return speakPartnerReply('A reply');
    });`, sandbox);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stop.hidden, false);
  vm.runInContext('stopPartnerSpeech()', sandbox);
  assert.equal(stop.hidden, true);
  finish();
  await playback;
  assert.equal(commands.map(item => item.command).join(', '), 'tts_set_enabled, tts_speak, tts_stop');
  assert.equal(commands[1].args.text, 'A reply');
  assert.match(appRange('function startVoice(', 'function endVoice('), /stopPartnerSpeech\?\.\(\)/);
  assert.match(appScript, /event\.key === 'Escape'\) globalThis\.stopPartnerSpeech\?\.\(\)/);
});

function loadLicense(bridge) {
  const elements = Object.fromEntries(
    ['licenseGate', 'licenseForm', 'licenseKey', 'licenseLabel', 'licenseSubmit', 'licenseError']
      .map(id => [id, {}])
  );
  elements.licenseGate.hidden = true;
  elements.licenseSubmit.disabled = true;
  elements.licenseKey.focus = () => {};
  const classes = new Set(['pocket-locked']);
  let submit;
  elements.licenseForm.addEventListener = (name, handler) => {
    assert.equal(name, 'submit');
    submit = handler;
  };
  const sandbox = vm.createContext({
    curLang: 'en',
    pocketBridge: bridge,
    document: {
      getElementById: id => elements[id],
      documentElement: {classList: {remove: name => classes.delete(name)}}
    }
  });
  vm.runInContext(read('license.js'), sandbox);
  return {
    sandbox, elements, classes,
    start: callback => sandbox.startLicenseGate(callback),
    submit: () => submit({preventDefault() {}})
  };
}

test('local activation state unlocks Pocket Bot without verifying again', async () => {
  const {start, elements, classes} = loadLicense({
    license_status: async () => true,
    license_activate: assert.fail
  });
  let starts = 0;
  await start(() => starts++);
  assert.equal(starts, 1);
  assert(elements.licenseGate.hidden);
  assert(!classes.has('pocket-locked'));
});

test('the locked native window keeps its drag region and working Close button', async () => {
  const nativeChrome = html.match(/<div class="native-window"[\s\S]*?<\/div>/)[0];
  assert.match(nativeChrome, /data-tauri-drag-region/);
  assert.match(nativeChrome, /onclick="closePocketWindow\(\)"/);
  assert(html.indexOf(nativeChrome) < html.indexOf('<main id="licenseGate"'));
  const lockedHidden = Array.from(
    read('native.css').matchAll(/^\.pocket-locked (.*?)\s*\{[^}]*display:\s*none/gm),
    match => match[1]
  );
  assert.deepEqual(lockedHidden, ['#pocketWorkspace']);

  const {sandbox} = loadLicense({license_status: async () => false});
  let closes = 0;
  sandbox.nativeSave = Promise.resolve();
  sandbox.window = {__TAURI__: {window: {getCurrentWindow: () => ({close: () => closes++})}}};
  vm.runInContext(native, sandbox);
  await sandbox.startLicenseGate(assert.fail);
  await sandbox.closePocketWindow();
  assert.equal(closes, 1);
});

test('locked workspace selector outranks the narrow layout that displays the stage', () => {
  assert.match(html, /id="pocketWorkspace" class="stage"/);
  assert.match(html, /@media \(max-width: 600px\)[\s\S]*?body:not\(:has\(\.tester-menu\[open\]\)\) :is\(\.stage, \.device-frame\.phone,[^\n]*\{\s*display: flex/);
  assert.match(read('native.css'), /\.pocket-locked #pocketWorkspace\s*\{\s*display: none/);
});

test('locked UI verifies only on explicit submission, with no automatic retries or parallel requests', async () => {
  const requests = [];
  let reject;
  let starts = 0;
  const {start, elements, classes, submit} = loadLicense({
    license_status: async () => false,
    license_activate: ({key}) => {
      requests.push(key);
      return requests.length === 1 ? new Promise((_, fail) => { reject = fail; }) : Promise.resolve();
    }
  });
  await start(() => starts++);
  assert.deepEqual(requests, []);
  assert(!elements.licenseGate.hidden);
  elements.licenseKey.value = 'example-key';
  const first = submit();
  await submit();
  assert.deepEqual(requests, ['example-key']);
  reject('offline');
  await first;
  assert.match(elements.licenseError.textContent, /Could not reach Gumroad/);
  assert.deepEqual(requests, ['example-key']);
  assert(classes.has('pocket-locked'));
  assert.equal(starts, 0);
  await submit();
  assert.deepEqual(requests, ['example-key', 'example-key']);
  assert.equal(elements.licenseKey.value, '');
  assert(elements.licenseGate.hidden);
  assert(!classes.has('pocket-locked'));
  assert.equal(starts, 1);
});

test('missing native secure storage is visible and never triggers verification', async () => {
  const {start, elements, classes} = loadLicense({
    license_status: async () => { throw 'storage'; },
    license_activate: assert.fail
  });
  await start(assert.fail);
  assert(!elements.licenseGate.hidden);
  assert(elements.licenseSubmit.disabled);
  assert(classes.has('pocket-locked'));
  assert.match(elements.licenseError.textContent, /Secure storage is unavailable/);
});

test('all 13 application locales have every activation label and error', async () => {
  const {start, elements, sandbox, submit} = loadLicense({
    license_status: async () => false,
    license_activate: async () => { throw sandbox.errorCode; }
  });
  const localeOptions = html.match(/<select id="langSelect"[\s\S]*?<\/select>/)[0];
  const locales = Array.from(localeOptions.matchAll(/<option value="([^"]+)"/g), match => match[1]);
  const errors = ['invalid', 'device_limit', 'refunded', 'offline', 'storage', 'not_configured', 'busy'];
  assert.equal(locales.length, 13);
  assert.deepEqual(Array.from(vm.runInContext('Object.keys(licenseLocales)', sandbox)), locales);
  await start(assert.fail);
  for (const locale of locales) {
    sandbox.curLang = locale;
    const messages = new Set();
    for (const code of errors) {
      sandbox.errorCode = code;
      elements.licenseSubmit.disabled = false;
      await submit();
      assert(elements.licenseLabel.textContent.trim(), locale);
      assert(elements.licenseSubmit.textContent.trim(), locale);
      assert(elements.licenseError.textContent.trim(), locale + ':' + code);
      messages.add(elements.licenseError.textContent);
    }
    assert.equal(messages.size, errors.length, locale);
  }
});

test('native file drops dispatch only the host payload', async () => {
  const { api } = load({
    core: { invoke: assert.fail },
    event: {
      async listen(name, callback) {
        assert.equal(name, 'pocket-bot-files');
        callback({ payload: ['test.csv'] });
      }
    }
  });
  await api.onFiles(paths => assert.deepEqual(paths, ['test.csv']));
});

test('live trends request an API-supported country only with consent', async () => {
  const requests = [];
  let consent = false;
  const results = {textContent: ''};
  const sandbox = vm.createContext({
    curLang: 'pt-PT',
    window: {confirm: () => consent},
    pocketBridge: {net_fetch_v1: async args => { requests.push(args.endpoint); return {items: []}; }},
    decisionRows: () => ''
  });
  sandbox.button = {closest: () => ({querySelector: () => results})};
  vm.runInContext(native, sandbox);
  await vm.runInContext('fetchNativePulse(button)', sandbox);
  assert.deepEqual(requests, []);
  consent = true;
  await vm.runInContext('fetchNativePulse(button)', sandbox);
  await vm.runInContext("curLang = 'unknown'; fetchNativePulse(button)", sandbox);
  assert.deepEqual(requests, ['/api/v1/trending?country=PT', '/api/v1/trending?country=US']);
});

test('Brand Book Markdown includes only saved audit answers in the selected terminology', () => {
  const sandbox = vm.createContext({
    draft: {innovation: {1: {'stand-out': 'pass', findability: 'pass', 'weighted brand image': 'pass', 'assets match': 'no'}}},
    context: {locks: {visual: [], colors: [], sonic: []}}
  });
  vm.runInContext(appRange('const decisionGates =', 'function openDecisionGoal') +
    appRange('const plainGateLabels =', 'const gateChoices =') +
    appRange('function innovationMarkdown(', 'function exportBrandBook('), sandbox);
  const markdown = vm.runInContext('innovationMarkdown(draft, context)', sandbox);
  assert.match(markdown, /Check a design — OPTIMIZE/);
  assert.match(markdown, /Does it stand out\?[^\n]*pass/);
  assert.doesNotMatch(markdown, /Test the idea|Not supplied|Stand-Out/);
  assert.match(vm.runInContext('draft.enterprise = true; innovationMarkdown(draft, context)', sandbox), /Stand-Out/);
  assert.equal(vm.runInContext('innovationMarkdown({innovation: {1: {findability: ""}}}, context)', sandbox), '');
});

test('blank form submissions clear saved answers without creating empty answers elsewhere', () => {
  const draft = {briefInputs: {'today think': '“Old”'}, innovation: {0: {observation: 'Old'}}};
  const sandbox = vm.createContext({
    getBrandDraft: () => draft,
    personalBook: () => false, renderDecisionGoal() {}, playCue() {},
    FormData: class { constructor(form) { return form.entries; } },
    form: {
      workspace: {dataset: {goal: 'personal', decision: 'creative'}},
      closest() { return this.workspace; },
      elements: {namedItem: () => ({defaultValue: ''})},
      entries: [['today think', ' '], ['desired feel', 'Better'], ['timing', '']]
    }
  });
  vm.runInContext(appRange('function saveBriefAnswers(', 'function saveGateChoice(') +
    appRange('function updateTaskFields(', 'const outputTactics ='), sandbox);
  vm.runInContext('saveBriefAnswers(form)', sandbox);
  assert.deepEqual(draft.briefInputs, {'today think': '', 'desired feel': '“Better”'});
  vm.runInContext(`form.workspace.dataset = {goal: 'personal', decision: 'innovation', gate: '0'};
    form.entries = [['observation', ' '], ['benefit', 'Clearer'], ['end line', '']];
    saveGateAnswers(form)`, sandbox);
  assert.deepEqual(draft.innovation[0], {observation: '', benefit: 'Clearer'});
});

test('Rust intake results become local sources without rereading samples', async () => {
  const { api, sandbox } = load({
    core: {
      async invoke(command, {paths}) {
        assert.equal(command, 'ingest_paths');
        assert.deepEqual(Array.from(paths), ['picked']);
        return [
          {path: 'one', name: '00 - Sample Index.csv', outcome: {Extracted: {SampleIndex: [
            {file: 'one.wav', ucs: 'AMBIENCE', bpm: 124, pack: 'Example'}
          ]}}},
          {path: 'two', name: 'bad.json', outcome: {Quarantined: {reason: 'invalid JSON'}}}
        ];
      }
    }
  });
  sandbox.pocketBridge = api;
  sandbox.Blob = Blob;
  vm.runInContext(native, sandbox);
  const [sample, bad] = await vm.runInContext("nativeFiles(['picked'])", sandbox);
  assert.equal(await sample.text(), 'one.wav · AMBIENCE · 124 BPM · Example');
  assert.equal(await bad.text(), '');
  assert.match(bad.pocketSource.fileStatus, /original kept/);
});

test('reimporting an edited native source replaces its text without duplicating the item', () => {
  const draft = {items: [{id: 1, signature: '/notes.txt', text: 'legacy'}]};
  const file = {name: 'notes.txt', type: '', pocketPath: '/notes.txt',
    pocketRevision: '10:123', pocketSource: {text: 'edited', fileStatus: 'Read on this device'}};
  const sandbox = vm.createContext({draft, file, nextContextId: 1});
  vm.runInContext(appRange('function pdfSignature(', 'function receivePdf(') +
    appRange('function storeBrandFiles(', 'function runPreflightVisual('), sandbox);
  vm.runInContext('storeBrandFiles(draft, [file]); storeBrandFiles(draft, [file]);', sandbox);
  assert.equal(draft.items.length, 1);
  assert.equal(draft.items[0].id, 1);
  assert.equal(draft.items[0].text, 'edited');
  const first = draft.items[0].signature;
  vm.runInContext("file.pocketRevision = '10:124'; file.pocketSource.text = 'updated'; storeBrandFiles(draft, [file]);", sandbox);
  assert.notEqual(draft.items[0].signature, first);
  assert.equal(draft.items[0].text, 'updated');
});

test('desktop chat Undo calls the journal for the previous folder even after its card closes', async () => {
  const messages = [];
  const roots = [];
  const input = {value: 'Undo moves!'};
  const sandbox = vm.createContext({
    pocketBridge: {available: true, organize_undo: async ({root}) => { roots.push(root); return 2; }},
    document: {querySelector: () => null, getElementById: () => input},
    activeBook: 'personal', endVoice() {}, clearVoiceReview() {}, addThreadMessage() {},
    playCue() {}, escapeHtml: text => text, addMsg: (_, message) => messages.push(message)
  });
  sandbox.window = {};
  vm.runInContext(read('partners.js') + '\n' + native + '\n' + appRange('function sendInput(', 'function addThreadMessage('), sandbox);
  await vm.runInContext('undoNativeChat()', sandbox);
  assert.deepEqual(roots, []);
  vm.runInContext("lastNativeMoveRoot = '/approved'; sendInput();", sandbox);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(roots, ['/approved']);
  assert.deepEqual(messages, ['No moves to undo.', '2 files restored.']);
});

test('memory questions do not become copy review or brief draft input', async () => {
  const input = {value: ''};
  const workspace = {dataset: {goal: 'personal'}, hasAttribute: name => name === 'data-book', querySelector: () => ({})};
  const answers = [];
  const drafts = {creative: 'Keep this brief', copy: 'Keep this copy'};
  const {sandbox} = load();
  Object.assign(sandbox, {
    document: {querySelector: () => workspace, getElementById: () => input},
    pocketBridge: {available: false}, endVoice() {}, clearVoiceReview() {},
    addThreadMessage: (goal, role, text) => { if (role === 'bot') answers.push([goal, text]); },
    decisionGoals: {}, enterpriseGoals: {},
    submitDecisionInput: (book, text) => { drafts[book.dataset.decision] = text; return true; },
    reviewSuppliedCopy: (_form, text) => { drafts.copy = text; }
  });
  vm.runInContext(read('partners.js') + appRange('function sendInput(', 'function addThreadMessage('), sandbox);
  vm.runInContext('partners = {list: async () => []}', sandbox);
  for (const dataset of [{task: 'copy'}, {decision: 'creative'}]) {
    workspace.dataset = {goal: 'personal', ...dataset};
    input.value = 'What do you remember about me?';
    await vm.runInContext('sendInput()', sandbox);
  }
  assert.deepEqual(drafts, {creative: 'Keep this brief', copy: 'Keep this copy'});
  assert.equal(answers.length, 2);
  assert(answers.every(([goal, reply]) => goal === 'personal' && reply.includes('no saved memories')));
  input.value = 'New brief text';
  vm.runInContext('sendInput()', sandbox);
  assert.equal(drafts.creative, 'New brief text');
  const quotedDraft = 'This campaign asks: “What do you remember about me?”';
  input.value = quotedDraft;
  await vm.runInContext('sendInput()', sandbox);
  assert.equal(drafts.creative, quotedDraft);
  workspace.dataset = {goal: 'personal', task: 'copy'};
  input.value = quotedDraft;
  await vm.runInContext('sendInput()', sandbox);
  assert.equal(drafts.copy, quotedDraft);
  assert.equal(answers.length, 2);
});

test('saved recall replies only contain live counts and categories, not memory text', async () => {
  const {sandbox} = load();
  const input = {value: 'What have you saved about me?'};
  const notes = [{category: 'taste', content: 'A private phrase'}, {category: 'rule', content: 'A private rule'}];
  const messages = [];
  Object.assign(sandbox, {
    notes, activeBook: 'personal',
    document: {querySelector: () => null, getElementById: () => input},
    endVoice() {}, clearVoiceReview() {},
    addThreadMessage: (goal, role, text, save = true) => { if (save) messages.push({goal, role, text}); }
  });
  vm.runInContext(read('partners.js') + appRange('function sendInput(', 'function addThreadMessage('), sandbox);
  vm.runInContext('partners = {list: async () => notes}', sandbox);
  await vm.runInContext('sendInput()', sandbox);
  assert.match(messages[1].text, /2 saved memories \(rule, taste\).*What I remember about you/);
  notes.length = 0;
  input.value = 'What do you remember about me?';
  await vm.runInContext('sendInput()', sandbox);
  assert.match(messages[3].text, /no saved memories/);
  assert.doesNotMatch(JSON.stringify(messages), /A private phrase|A private rule/);
  vm.runInContext('partners = {list: async () => { throw new Error("Agent unavailable"); }}', sandbox);
  input.value = 'What do you remember about me?';
  await vm.runInContext('sendInput()', sandbox);
  assert.match(messages[5].text, /couldn’t check saved memories/);
});

test('all four v23 cues are complete 48 kHz stereo 16-bit PCM WAVs', () => {
  const cues = [...html.matchAll(/^\s*(wake|absorb|done|tap): 'data:audio\/wav;base64,([^']+)'/gm)];
  assert.deepEqual(cues.map(([, name]) => name).sort(), ['absorb', 'done', 'tap', 'wake']);
  for (const [, name, base64] of cues) {
    const wav = Buffer.from(base64, 'base64');
    const word = (start, end) => wav.toString('ascii', start, end);
    assert.equal(word(0, 4), 'RIFF', name);
    assert.equal(wav.readUInt32LE(4) + 8, wav.length, name);
    assert.equal(word(8, 16), 'WAVEfmt ', name);
    assert.equal(wav.readUInt16LE(20), 1, name);
    assert.equal(wav.readUInt16LE(22), 2, name);
    assert.equal(wav.readUInt32LE(24), 48000, name);
    assert.equal(wav.readUInt16LE(34), 16, name);
    assert.equal(word(36, 40), 'data', name);
    assert.equal(wav.readUInt32LE(40) + 44, wav.length, name);
  }
});

function nativeSoundHarness(brand_book_load) {
  const controls = new Map();
  const getElementById = id => {
    if (!controls.has(id)) controls.set(id, {
      classList: {toggle() {}}, setAttribute() {}, querySelector: () => ({}), addEventListener() {}
    });
    return controls.get(id);
  };
  const saves = [];
  const sandbox = vm.createContext({
    document: {getElementById, querySelectorAll: () => []},
    startLicenseGate: onUnlocked => onUnlocked(),
    pocketBridge: {
      available: true, brand_book_load, onFiles: async () => {},
      brand_book_save: async ({workspace}) => { saves.push(workspace); }
    },
    brandDrafts: {}, activeBook: 'personal', personalBook: () => true,
    playingCues: new Set(), playCue: assert.fail
  });
  vm.runInContext('let cueGain = {gain: {value: 1}}, cueVolume = 100, muted = false, audioGeneration = 0, lastAbsorb = 0;' +
    appRange('function stopCues(', '// --- rrweb') +
    appRange('let nativeSave =', 'function getBrandDraft('), sandbox);
  vm.runInContext(native + '\nfunction resetSim(initial, state = null) { restorePersonal(state); }\nstartPocketBot();', sandbox);
  return {sandbox, getElementById, saves};
}

test('native cue volume and mute round trip with an empty workspace', async () => {
  const {sandbox, getElementById, saves} = nativeSoundHarness(async () => null);
  await new Promise(setImmediate);
  await vm.runInContext('setCueVolume(37); toggleMute(); nativeSave;', sandbox);
  const [saved] = saves;
  assert.equal(saved.sound.volume, 37);
  assert.equal(saved.sound.muted, true);
  assert.deepEqual(Object.keys(saved.books), []);
  sandbox.saved = saved;
  vm.runInContext('restorePersonal(null); restorePersonal(saved);', sandbox);
  assert.equal(getElementById('chatMuteBtn').textContent, 'Sound off');
  assert.equal(getElementById('cueVolume').value, 37);
  assert.equal(vm.runInContext('cueGain.gain.value', sandbox), 0.37);
  vm.runInContext('restorePersonal({sound: {muted: "true", volume: "invalid"}});', sandbox);
  assert.equal(getElementById('chatMuteBtn').textContent, 'Sound on');
  assert.equal(getElementById('cueVolume').value, 100);

  const changeVolume = html.match(/id="cueVolume"[^>]*onchange="([^"]+)"/)[1];
  await vm.runInContext(`setCueVolume(25); ${changeVolume}; nativeSave;`, sandbox);
  assert.equal(saves[1].sound.volume, 25);
  assert.equal(saves[1].sound.muted, false);
});

test('native cue controls do not save before or after a failed workspace load', async () => {
  let rejectLoad;
  const {sandbox, getElementById, saves} = nativeSoundHarness(() => new Promise((_, reject) => { rejectLoad = reject; }));
  const changeVolume = html.match(/id="cueVolume"[^>]*onchange="([^"]+)"/)[1];

  await vm.runInContext(`setCueVolume(37); ${changeVolume}; nativeSave;`, sandbox);
  assert.deepEqual(saves, []);

  rejectLoad(new Error('Could not load workspace'));
  await new Promise(setImmediate);
  assert.equal(getElementById('storageStatus').textContent, 'Could not open the encrypted Brand Book.');

  await vm.runInContext(`setCueVolume(42); ${changeVolume}; toggleMute(); nativeSave;`, sandbox);
  assert.equal(getElementById('cueVolume').value, 42);
  assert.equal(getElementById('chatMuteBtn').textContent, 'Sound off');
  assert.deepEqual(saves, []);
  assert.equal(getElementById('storageStatus').textContent, 'Could not open the encrypted Brand Book.');
});

test('Brand Book edits still save after a failed native workspace load', async () => {
  const {sandbox, getElementById, saves} = nativeSoundHarness(async () => { throw new Error('Could not load workspace'); });
  await new Promise(setImmediate);
  assert.equal(getElementById('storageStatus').textContent, 'Could not open the encrypted Brand Book.');

  await vm.runInContext(`
    nativeBook = () => ({name: 'My Book'});
    brandDrafts.personal = {items: [{text: 'A new note'}]};
    persistPersonal();
    nativeSave;
  `, sandbox);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].books.personal.items[0].text, 'A new note');
});

test('locked v23 strings, 13 locales, and offline exclusions are preserved', () => {
  assert(html.includes('100% local · your files stay on this device'));
  assert(html.includes('€5 once · Offline · No subscription'));
  assert(html.includes('Export (.md)'));
  assert(html.includes('class="ambient-bot"'));
  assert(html.includes('class="orb-wrap preset-dot"'));
  assert(html.includes('<script src="tauri-bridge.js"></script>'));
  const locales = html.match(/<select id="langSelect"[\s\S]*?<\/select>/)[0];
  assert.deepEqual([...locales.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]),
    ['en', 'en-GB', 'pt', 'pt-PT', 'es', 'fr', 'de', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja']);
  assert.doesNotMatch(html + bridge + native, /\/api\/metrics|wikipedia\.org|role=["'](?:tab|tablist)["']/i);
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(script);
});
