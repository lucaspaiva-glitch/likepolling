const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const readBytes = file => readFileSync(path.join(__dirname, '..', file));
const html = read('index.html');
const bridge = read('tauri-bridge.js');
const native = read('native.js');
const appScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const appRange = (start, end) => appScript.slice(appScript.indexOf(start), appScript.indexOf(end));
const commands = [
  'license_status', 'license_activate', 'submit_issue_report',
  'brand_book_save', 'brand_book_load', 'brand_book_export_md',
  'personas_list', 'persona_get', 'persona_set',
  'partner_memory_list', 'partner_memory_upsert', 'partner_memory_delete',
  'tts_status', 'tts_set_enabled', 'tts_speak', 'tts_stop',
  'ingest_paths', 'organize_preview', 'organize_apply', 'organize_undo',
  'organize_trash', 'brain_query', 'brain_status', 'net_fetch_v1',
  'drop_plan', 'job_run', 'job_undo', 'job_latest', 'open_job_folder', 'brand_memory', 'watch_folders',
  'pick_sources', 'pick_source_folder', 'pick_brain', 'read_pdf', 'save_markdown',
  'updater_check', 'updater_install'
];

function load(tauri, search = '') {
  const window = { __TAURI__: tauri, location: {search} };
  const classes = new Set();
  const sandbox = vm.createContext({ window, URLSearchParams, document: { documentElement: { classList: classes } } });
  vm.runInContext(bridge, sandbox);
  vm.runInContext(read('preview-editions.js'), sandbox);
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

test('browser edition is locked while local memory still works without native voice', async () => {
  const {api, sandbox} = load(undefined, '?edition=alan');
  vm.runInContext(read('partners.js'), sandbox);
  const saved = new Map([['pocket-bot-demo-persona', 'carlos']]);
  const storage = {getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value)};
  const client = sandbox.partnerClient(api, () => storage);
  const cards = await client.cards();
  assert.equal(JSON.stringify(cards.map(card => [card.id, card.accent_color])),
    JSON.stringify([['alan', '#1f7a68']]));
  assert.equal(await client.get(), 'alan');
  assert.equal((await client.list()).length, 0);
  const entry = {id: 'one', category: 'taste', content: '  Plain language  ', confidence: 1.5, updated_at: 1};
  const item = await client.save(entry);
  assert.equal(item.content, 'Plain language');
  assert.equal(item.confidence, 1);
  for (const card of cards) assert.equal(await client.select(card.id), card.id);
  await assert.rejects(client.select('carlos'), /locked to Alan/);
  assert.equal(await client.get(), 'alan');
  assert.equal((await client.list())[0].content, item.content);
  await client.save({...item, category: 'rule', updated_at: 2});
  assert.equal((await client.list())[0].category, 'rule');
  await assert.rejects(client.select('unknown'), /locked to Alan/);
  await assert.rejects(client.save({...entry, content: ' '}), /Invalid memory/);
  assert.equal(await client.remove(item.id), true);
  assert.equal(await client.remove(item.id), false);
  assert.equal((await client.list()).length, 0);
  assert.equal((await client.status()).enabled, false);
  await assert.rejects(client.enable(true), /needs the native app/);
});

test('native edition ignores the preview query and never sends a switch request', async () => {
  const calls = [];
  const {api, sandbox} = load({core: {invoke: async (command, args) => {
    calls.push(command);
    if (command === 'personas_list') return [{id: 'arnold', display_name: 'Arnold'}];
    if (command === 'persona_get') return 'arnold';
    if (command === 'persona_set') return args.persona;
    assert.fail(command);
  }}}, '?edition=lucas');
  vm.runInContext(read('partners.js'), sandbox);
  assert.equal(sandbox.window.previewEdition, undefined);
  const client = sandbox.partnerClient(api, assert.fail);
  assert.equal((await client.cards()).length, 1);
  assert.equal(await client.get(), 'arnold');
  await assert.rejects(client.select('carlos'), /locked to Arnold/);
  assert.deepEqual(calls, ['personas_list', 'persona_get']);
  assert.equal(await client.select('arnold'), 'arnold');
  const {api: missing} = load({core: {invoke: async () => []}}, '?edition=lucas');
  await assert.rejects(sandbox.partnerClient(missing).cards(), /Could not load the locked/);
});

test('each preview room and installer use their own edition artwork and identity', () => {
  const profiles = [
    ['carlos', '#8b5cf6', 'Creative War Room', 'Hook Wall', 'SHIP IT'],
    ['arnold', '#4f6ef7', 'Ops / Money Workshop', 'Evidence Desk', 'ALL CLEAR'],
    ['alan', '#1f7a68', 'Sound Studio', 'Mix Desk', 'Studio Safe']
  ];
  const emblems = new Set();
  for (const [id, color, room, rail, badge] of profiles) {
    const {sandbox} = load(undefined, '?edition=' + id);
    const card = sandbox.window.previewEdition;
    assert.equal(card.accent_color, color);
    assert.equal(card.edition.room_name, room);
    assert.equal(card.edition.room_rail, rail);
    assert.equal(card.edition.room_badge, badge);
    assert.equal(card.edition.icon_asset, 'figures/' + id + '.png');
    const emblem = readBytes(card.edition.icon_asset);
    assert.equal(emblem.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(emblem.readUInt32BE(16), 1024);
    assert.equal(emblem.readUInt32BE(20), 1024);
    emblems.add(emblem.toString('base64'));
    const figure = readBytes('figures/' + id + '-body.webp');
    assert.equal(figure.toString('ascii', 8, 12), 'WEBP');
    assert.equal(figure.equals(readBytes('../../assets/pocket-bot/figures/' + id + '-body.webp')), id !== 'carlos');
    const iconPath = '../editions/' + id + '/icon.';
    assert.equal(readBytes(iconPath + 'png').subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(readBytes(iconPath + 'ico').readUInt32LE(0), 0x10000);
    assert.equal(readBytes(iconPath + 'icns').subarray(0, 4).toString(), 'icns');
    const config = JSON.parse(read('../editions/' + id + '/tauri.edition.conf.json'));
    assert.equal(config.app.windows[0].title, card.edition.window_title);
    assert.equal(config.identifier, 'com.likepolling.pocketbot.' + id);
    assert.equal(config.mainBinaryName, 'pocket-bot-' + id);
    assert.equal(config.productName, 'Pocket Bot ' + card.display_name);
    assert.deepEqual(config.plugins.updater.endpoints, [
      'https://www.likepolling.com/releases/pocket-bot/' + id + '/latest.json'
    ]);
    for (const icon of config.bundle.icon) {
      assert(read('..' + icon.slice(2)).length > 0);
    }
    const manifest = JSON.parse(read('../../assets/pocket-bot/room-packs/v1/' + id + '.json'));
    assert.deepEqual(manifest, {edition: id, revision: 3, rail, badge, prop: card.edition.room_prop,
      room_sound: {entry_chime: id + '-entry-v1.wav', reply: id + '-reply-v1.wav', file_drop: id + '-file-drop-v1.wav'}});
  }
  assert.equal(emblems.size, profiles.length);
  assert.equal(load().sandbox.window.previewEdition.id, 'carlos');
  assert.equal(load(undefined, '?edition=unknown').sandbox.window.previewEdition.id, 'carlos');
  const root = path.resolve(__dirname, '../..');
  const dry = spawnSync(process.execPath, ['scripts/build-edition.mjs', '--edition', 'arnold', '--dry-run'], {cwd: root});
  assert.equal(dry.status, 0, dry.stderr.toString());
  assert.match(dry.stdout.toString(), /POCKET_BOT_EDITION=arnold cargo.*arnold.*tauri\.edition\.conf\.json/);
  const invalid = spawnSync(process.execPath, ['scripts/build-edition.mjs', '--edition', 'test', '--dry-run'], {cwd: root});
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr.toString(), /POCKET_BOT_EDITION must be/);
});

test('each shipped room pack points to a short stereo PCM entry chime', () => {
  const {sandbox} = load();
  vm.runInContext(read('room-packs.js'), sandbox);
  const directory = '../../assets/pocket-bot/room-packs/v1/';
  const origin = 'https://www.likepolling.com/assets/pocket-bot/room-packs/v1/';
  for (const edition of ['carlos', 'arnold', 'alan']) {
    const pack = sandbox.validRoomPack(read(directory + edition + '.json'), edition);
    assert.ok(pack, edition + ' room pack');
    const sound = sandbox.validRoomSound(pack.room_sound, edition);
    const filename = edition + '-entry-v1.wav';
    assert.equal(sound?.entry_chime, origin + filename);
    assert.equal(sound.room_tone, null);
    const wav = readBytes(directory + filename);
    assert.ok(wav.length < 2 * 1024 * 1024);
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.readUInt32LE(4), wav.length - 8);
    assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
    assert.equal(wav.readUInt32LE(16), 16);
    assert.equal(wav.readUInt16LE(20), 1);
    assert.equal(wav.readUInt16LE(22), 2);
    assert.equal(wav.readUInt32LE(24), 48000);
    assert.equal(wav.readUInt32LE(28), 192000);
    assert.equal(wav.readUInt16LE(32), 4);
    assert.equal(wav.readUInt16LE(34), 16);
    assert.equal(wav.toString('ascii', 36, 40), 'data');
    assert.equal(wav.readUInt32LE(40), wav.length - 44);
    assert.equal(wav.readUInt32LE(40), 28800 * 4);
    assert.equal(wav.readUInt32LE(44), 0);
    assert.equal(wav.readUInt32LE(wav.length - 4), 0);
    let peak = 0;
    for (let offset = 44; offset < wav.length; offset += 2) {
      peak = Math.max(peak, Math.abs(wav.readInt16LE(offset)));
    }
    assert.ok(peak > 0 && peak / 32768 <= 10 ** (-10 / 20), filename + ' peak');
  }
});

test('room packs apply once online, return quietly offline, and reject foreign or stale updates', async () => {
  const {sandbox} = load(undefined, '?edition=arnold');
  Object.assign(sandbox, {AbortSignal, TextDecoder});
  vm.runInContext(read('room-packs.js'), sandbox);
  const saved = new Map(), applied = [], sounds = [];
  const storage = () => ({getItem: key => saved.get(key), setItem: (key, text) => saved.set(key, text)});
  let refresh, online = false, requests = 0, response;
  const network = {storage, online: () => online, onOnline: callback => { refresh = callback; },
    request: async (url, options) => {
      requests++;
      assert.equal(url, 'https://www.likepolling.com/assets/pocket-bot/room-packs/v1/arnold.json');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      if (!response) throw new Error('Offline');
      return new Response(JSON.stringify(response));
    }};
  const card = sandbox.window.previewEdition;
  const apply = pack => {
    applied.push(pack.rail);
    sounds.push(pack.room_sound);
  };
  await sandbox.startRoomPack(card, apply, network);
  assert.deepEqual(applied, ['Evidence Desk']);
  assert.equal(requests, 0);

  online = true;
  await refresh();
  response = {edition: 'arnold', revision: 2, rail: 'Decision Desk', badge: 'READY', prop: 'desk',
    room_sound: {entry_chime: 'arnold-entry.wav', room_tone: 'arnold-tone.wav'}};
  await refresh();
  assert.deepEqual(applied, ['Evidence Desk', 'Decision Desk']);
  assert(saved.has('pocket-bot-room-pack-v1-arnold'));
  for (const invalid of [{edition: 'lucas'}, {revision: 1}, {revision: 3, rail: '<img>'},
      {revision: 3, prop: 'https://example.com'}, {revision: 3, extra: 'x'.repeat(2048)}]) {
    const valid = response;
    response = {...valid, rail: 'Do not render', ...invalid};
    await refresh();
    response = valid;
  }
  assert.deepEqual(applied, ['Evidence Desk', 'Decision Desk']);
  online = false;
  await sandbox.startRoomPack(card, apply, network);
  assert.deepEqual(applied, ['Evidence Desk', 'Decision Desk', 'Decision Desk']);
  assert.equal(sounds[0], null);
  for (const sound of sounds.slice(1)) {
    assert.equal(sound.entry_chime, 'https://www.likepolling.com/assets/pocket-bot/room-packs/v1/arnold-entry.wav');
    assert.equal(sound.room_tone, 'https://www.likepolling.com/assets/pocket-bot/room-packs/v1/arnold-tone.wav');
  }
  for (const entry_chime of ['carlos-test.wav', 'https://example.com/arnold-entry.wav', 'arnold-../entry.wav', 'arnold-entry.mp3']) {
    assert.equal(sandbox.validRoomSound({entry_chime}, 'arnold'), null);
  }
  assert.equal(requests, 7);
});

test('confirmed Reset demo clears partner memory without changing the locked room', async () => {
  const {api, sandbox} = load(undefined, '?edition=carlos');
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
    replaceChildren(...children) { this.children = children; }
  });
  const nodes = new Map();
  const element = id => nodes.get(id) || nodes.set(id, node()).get(id);
  element('roomEmblem').parentElement = {hidden: true};
  element('licenseEmblem').parentElement = {hidden: true};
  const dialog = element('partnerMemory');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.events.close(); };
  element('partnerMemoryNote').focus = () => {};
  element('roomSettings').focus = () => {};
  let confirmed = false;
  Object.assign(sandbox.window, {localStorage: storage, confirm: () => confirmed});
  const noop = () => {};
  Object.assign(sandbox, {
    pocketBridge: api, document: {documentElement: node(), getElementById: element, querySelector: () => element('roomSettings'), createElement: node},
    initialActiveCreators: [], initialArchivedCreators: [], matchMedia: () => ({matches: false}),
    clearTimeout: noop, setTimeout: noop, addThreadMessage: noop, clearVoiceReview: noop, endVoice: noop, persistPersonal: noop,
    runPreflightVisual: noop, setChatOpen: noop, setDevice: noop, setGumroadUnlock: noop, setLang: noop,
    showHome: noop, stopCues: noop, stopReplay: noop, updateSoundControls: noop,
    startRoomPack: (card, apply) => apply({rail: card.edition.room_rail, badge: card.edition.room_badge, prop: card.edition.room_prop}),
    ui: message => message
  });
  vm.runInContext('let intakeController, organizeTimer;' + read('partners.js') +
    appRange('function resetSim(', 'function setGumroadUnlock('), sandbox);
  const client = sandbox.partnerClient(api, () => storage);
  await client.select('carlos');
  await client.save({id: 'one', category: 'taste', content: 'Private demo note', confidence: 1, updated_at: 1});
  await client.save({id: 'yt-channel-demo', category: 'context', content: 'YouTube channel: Demo\nRecent uploads: Hello', confidence: 1, updated_at: 2});
  await sandbox.window.startPartners();
  await element('partnerMemoryButton').events.click();
  assert.equal(dialog.open, true);
  const saved = element('partnerSavedMemories');
  assert.equal(saved.hidden, false);
  assert.equal(saved.children[0].children[0].textContent, 'YouTube channel: Demo');
  await saved.children[0].children[1].events.click();
  assert.equal(saved.children.length, 1);
  assert.equal(saved.children[0].children[0].textContent, 'Private demo note');
  assert.deepEqual(Array.from(await client.list(), item => item.id), ['one']);
  const note = element('partnerMemoryNote');
  assert.match(note.placeholder, /Tell Carlos/);
  note.value = 'We sell handmade mugs.';
  await element('partnerMemoryForm').events.submit({preventDefault: noop});
  assert.equal(element('partnerMemoryStatus').textContent, 'Saved');
  assert.equal(await vm.runInContext('businessNote("carlos")', sandbox), 'We sell handmade mugs.');
  assert.equal(await vm.runInContext('businessNote("arnold")', sandbox), '');
  element('partnerMemoryClose').events.click();
  assert.equal(dialog.open, false);
  await element('partnerMemoryButton').events.click();
  assert.equal(note.value, 'We sell handmade mugs.');
  assert.equal(element('partnerNotice').textContent, undefined);
  assert.equal(element('roomName').textContent, 'Carlos');
  assert.equal(element('roomProp').title, 'Hook Wall · SHIP IT');
  assert.equal(element('roomProp').dataset.prop, 'pin');
  assert.equal(element('partnerNotice').textContent, undefined);
  vm.runInContext('resetSim()', sandbox);
  assert.equal((await client.list()).length, 1);
  assert.equal(await client.get(), 'carlos');
  confirmed = true;
  vm.runInContext('resetSim()', sandbox);
  const reloaded = sandbox.partnerClient(api, () => storage);
  assert.equal(await reloaded.get(), 'carlos');
  assert.equal((await reloaded.list()).length, 0);
  assert.equal(element('roomName').textContent, 'Carlos');
  assert.equal(element('roomEmblem').src, 'figures/carlos-body.webp');
  assert.equal(element('licenseEmblem').src, 'figures/carlos-body.webp');
  assert.equal(element('roomEmblem').parentElement.hidden, false);
  assert.equal(element('licenseEmblem').parentElement.hidden, false);
  assert.equal(dialog.open, false);
  assert.equal(await vm.runInContext('businessNote("carlos")', sandbox), '');
  await element('partnerMemoryButton').events.click();
  assert.equal(saved.hidden, true);
  assert.doesNotThrow(() => sandbox.partnerClient({available: true}, assert.fail).reset());
});

test('desktop business notes use native memory IPC and migrate any previous local copy', async () => {
  const nativeNotes = new Map();
  const commands = [];
  let failed = false;
  const {api, sandbox} = load({core: {async invoke(command, {entry, id}) {
    commands.push(command);
    if (command === 'partner_memory_list') return [...nativeNotes.values()];
    if (command === 'partner_memory_upsert') {
      if (failed) throw Error('Save failed');
      nativeNotes.set(entry.id, entry);
      return entry;
    }
    if (command === 'partner_memory_delete') return nativeNotes.delete(id);
    assert.fail(command);
  }}});
  vm.runInContext(read('partners.js'), sandbox);
  const key = 'pocket-bot-business-note:carlos';
  const legacy = new Map([[key, 'Existing business note']]);
  const storage = () => ({getItem: key => legacy.get(key), removeItem: key => legacy.delete(key), setItem: assert.fail});
  const client = sandbox.partnerClient(api, storage);
  const notes = () => sandbox.businessNotes(api, client, storage);
  failed = true;
  await assert.rejects(notes().load('carlos'), /Save failed/);
  assert.equal(legacy.get(key), 'Existing business note');
  failed = false;
  assert.equal(await notes().load('carlos'), 'Existing business note');
  assert.equal(legacy.has(key), false);
  await notes().save('carlos', 'New note');
  assert.equal(await notes().load('carlos'), 'New note');
  await notes().save('carlos', '   ');
  assert.equal(await notes().load('carlos'), '');
  assert.equal(commands.at(-2), 'partner_memory_delete');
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

test('the worker keeps scanning until overlapping requests settle, including rejected requests', async () => {
  const states = [];
  const sandbox = vm.createContext({
    document: {
      getElementById(id) {
        assert.equal(id, 'orbWrap');
        return {toggleAttribute(name, value) { states.push([name, value]); }};
      }
    }
  });
  vm.runInContext(native, sandbox);
  let resolve;
  const first = sandbox.withPocketThinking(() => new Promise(done => { resolve = done; }));
  const second = sandbox.withPocketThinking(() => { throw new Error('Unavailable'); });
  await assert.rejects(second, /Unavailable/);
  assert.deepEqual(states, [['data-thinking', true]]);
  resolve('ready');
  assert.equal(await first, 'ready');
  assert.deepEqual(states, [['data-thinking', true], ['data-thinking', false]]);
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

test('a numbered native receipt restores its serial without reactivating', async () => {
  const {start, elements} = loadLicense({
    license_status: async () => ({unlocked: true, copy_number: 1}),
    license_activate: assert.fail,
  });
  let copyNumber;
  await start(value => { copyNumber = value; });
  assert.equal(copyNumber, 1);
  assert(elements.licenseGate.hidden);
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

test('missing native secure storage is visible, never triggers verification, and never disables #licenseKey', async () => {
  for (const bridge of [
    {license_status: async () => { throw 'storage'; }, license_activate: assert.fail},
    {},
    undefined,
  ]) {
    const {start, elements, classes} = loadLicense(bridge);
    await start(assert.fail);
    assert(!elements.licenseGate.hidden);
    assert(elements.licenseSubmit.disabled);
    assert.equal(elements.licenseKey.disabled, false);
    assert.equal(elements.licenseKey.readOnly, false);
    assert(classes.has('pocket-locked'));
    assert.match(elements.licenseError.textContent, /Secure storage is unavailable/);
  }
});

test('all 14 application locales have every activation label and error', async () => {
  const {start, elements, sandbox, submit} = loadLicense({
    license_status: async () => false,
    license_activate: async () => { throw sandbox.errorCode; }
  });
  const localeOptions = html.match(/<select id="langSelect"[\s\S]*?<\/select>/)[0];
  const locales = Array.from(localeOptions.matchAll(/<option value="([^"]+)"/g), match => match[1]);
  const errors = ['invalid', 'device_limit', 'refunded', 'offline', 'storage', 'not_configured', 'busy'];
  assert.equal(locales.length, 14);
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
  const sandbox = vm.createContext({draft, file, nextContextId: 1, offlineBrain: require('../offline-brain.js')});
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
  vm.runInContext(read('partners.js') + '\n' + native + '\n'
    + appRange('const workspaceKeys', 'function briefProgress')
    + appRange('function sendInput(', 'function addThreadMessage('), sandbox);
  await vm.runInContext('undoNativeChat()', sandbox);
  assert.deepEqual(roots, []);
  vm.runInContext("lastNativeMoveRoot = '/approved'; sendInput();", sandbox);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(roots, ['/approved']);
  assert.deepEqual(messages, ['No moves to undo.', '2 files restored.']);
});

test('short, narrow Brand Book intake makes room for the privacy helper without reserving empty status space', () => {
  const config = JSON.parse(read('../src-tauri/tauri.conf.json'));
  const [{width, height}] = config.app.windows;
  const css = read('native.css');
  const compact = css.match(/@media \(max-width: (\d+)px\) and \((\d+)px < height <= (\d+)px\) \{([\s\S]*?)\n}/);
  assert(compact);
  assert(width <= Number(compact[1]) && height > Number(compact[2]) && height <= Number(compact[3]));
  assert.doesNotMatch(compact[4], /--figure-height/);
  assert.match(compact[4], /\.chat-card\[data-view=intake\] \.born-upload \{ padding-block: 8px; }/);
  const intake = appRange('function openBrandBuilder(', 'async function folderDemo(');
  assert.match(intake, /<p class="meta-foot">Original files stay untouched\. Online chat can send excerpts or summaries to the AI/);
  assert.match(intake, /<p class="meta-foot" role="status" data-born-status><\/p>/);
  assert.match(html, /\[data-born-status\]:empty \{ display: none; }/);
});

test('native chat searches offline from Brand Book intake and chat but preserves active task input', async () => {
  const calls = [];
  let search;
  const {api, sandbox} = load({core: {invoke: async (command, args) => {
    calls.push([command, {...args}]);
    return search();
  }}});
  const input = {value: ''};
  const chatCard = {dataset: {view: 'intake'}};
  const copyForm = {};
  const workspace = {dataset: {goal: 'personal'}, hasAttribute: name => name === (intake ? 'data-born' : 'data-book'),
    querySelector: () => copyForm};
  let intake = false;
  let state, cardTitle;
  const lookingUp = [];
  const messages = [];
  const answers = [];
  const taskInput = [];
  Object.assign(sandbox, {
    pocketBridge: api, activeBook: 'personal', endVoice() {}, clearVoiceReview() {}, scrollBrandPanel() {},
    offlineBrain: require('../offline-brain.js'),
    decisionGoals: {}, enterpriseGoals: {},
    document: {
      querySelector: () => workspace,
      getElementById: id => id === 'chatInput' ? input : id === 'chatCard' ? chatCard : {
        toggleAttribute: (name, enabled) => lookingUp.push([name, enabled])
      }
    },
    addThreadMessage: (_goal, role, text) => messages.push([role, text]),
    answerBrandQuestion: (_goal, text) => answers.push(text),
    submitDecisionInput: (book, text) => {
      taskInput.push([book.dataset.decision, text]);
      return true;
    },
    reviewSuppliedCopy: (form, text) => {
      assert.equal(form, copyForm);
      taskInput.push(['copy', text]);
    },
    finishBorn: assert.fail,
    addMsg(role, markup) {
      assert.equal(role, 'bot');
      cardTitle = markup.match(/<h4>(.*?)<\/h4>/)[1];
      state = {};
      const card = {
        querySelector: selector => state[selector] ??= {},
        closest: () => null,
        insertBefore(results, form) {
          assert.equal(results, state['[data-brain-results]']);
          assert.equal(form, state.form);
        }
      };
      return {querySelector: () => card};
    }
  });
  vm.runInContext(read('partners.js') + native + appRange('function sendInput(', 'function addThreadMessage(')
    + appRange('function escapeHtml(', 'function resetSim(')
    + appRange('function decisionRows(', 'const decisionGoals'), sandbox);
  const ask = async (question, dataset, result) => {
    workspace.dataset = {goal: 'personal', ...dataset};
    input.value = question;
    search = result;
    await vm.runInContext('sendInput()', sandbox);
    assert.deepEqual(messages.at(-1), ['user', question]);
    return state?.['[data-brain-results]'];
  };

  await ask('Audience: viewers tracking Brazil GDP', {decision: 'creative'}, assert.fail);
  await ask('Our latest U.S. GDP analysis is out now.', {task: 'copy'}, assert.fail);
  assert.deepEqual(taskInput, [
    ['creative', 'Audience: viewers tracking Brazil GDP'],
    ['copy', 'Our latest U.S. GDP analysis is out now.']
  ]);
  assert.equal(calls.length, 0);

  intake = true;
  let result = await ask('Brazil GDP', {}, () => ({
    available: true, documents: [{title: 'Brazil: Economy size (GDP)', body: 'World Bank: <value>'}]
  }));
  assert.match(cardTitle, /Live Data \/ GDP/);
  assert.equal(chatCard.dataset.view, 'chat');
  assert.match(result.innerHTML, /Brazil: Economy size \(GDP\).*World Bank: &lt;value&gt;/);
  assert.deepEqual(calls.at(-1), ['brain_query', {query: 'Brazil GDP', domain: 'world_bank'}]);

  intake = false;
  result = await ask("What's the latest U.S. GDP?", {}, () => ({available: true, documents: []}));
  assert.equal(result.textContent, 'No matching records.');
  assert.deepEqual(calls.at(-1), ['brain_query', {query: 'United States GDP', domain: 'world_bank'}]);

  result = await ask('top YouTube', {}, () => ({available: false, documents: []}));
  assert.match(cardTitle, /Live Data$/);
  assert.equal(result.textContent, 'Choose an offline bundle first.');
  assert.deepEqual(calls.at(-1), ['brain_query', {query: 'YouTube Rank', domain: 'rankings'}]);

  result = await ask('Like Polling: GDELT events in Brazil', {}, () => { throw new Error('Unavailable'); });
  assert.equal(result.textContent, 'Could not search this offline bundle.');
  assert.deepEqual(calls.at(-1), ['brain_query', {query: 'GDELT events in Brazil'}]);
  assert.deepEqual(lookingUp, Array.from({length: 4}, () => [
    ['data-thinking', true], ['data-thinking', false]
  ]).flat());

  await ask('What should go into my Brand Book?', {}, assert.fail);
  assert.deepEqual(answers, ['what should go into my brand book?']);
  assert.equal(calls.length, 4);
});

test('chat hides intake routing without disabling visible intake', () => {
  const input = {};
  const card = {dataset: {view: 'chat'}};
  const workspace = {dataset: {goal: 'personal'}, hasAttribute: name => name === 'data-born'};
  const answers = [], notes = [], messages = [];
  const sandbox = vm.createContext({
    activeBook: 'personal', pocketBridge: {available: false}, isPartnerRecallQuestion: () => false,
    offlineBrain: require('../offline-brain.js'),
    document: {getElementById: id => id === 'chatInput' ? input : card, querySelector: () => workspace},
    endVoice() {}, clearVoiceReview() {}, addThreadMessage: (_goal, role, text) => messages.push([role, text]),
    answerBrandQuestion: (_goal, _low, original) => answers.push(original), webPublicDataQuery: () => undefined,
    finishBorn: (_workspace, _files, _links, _samples, submitted) => notes.push(...submitted)
  });
  vm.runInContext(appRange('function sendInput(', 'function addThreadMessage('), sandbox);
  for (const text of ['', '  ', '🙂', 'A follow-up statement', 'مرحبا، ما هو الناتج المحلي الإجمالي؟']) {
    input.value = text;
    sandbox.sendInput();
  }
  assert.deepEqual(answers, ['🙂', 'A follow-up statement', 'مرحبا، ما هو الناتج المحلي الإجمالي؟']);
  assert.deepEqual(messages, answers.map(text => ['user', text]));
  assert.deepEqual(notes, []);
  card.dataset.view = 'intake';
  input.value = 'A source note';
  sandbox.sendInput();
  assert.deepEqual(notes, ['A source note']);
  input.value = '¿Quién eres?';
  sandbox.sendInput();
  assert.equal(answers.at(-1), '¿Quién eres?');
  assert.deepEqual(notes, ['A source note']);
  const brandNotes = ['The campaign opens with “Who are you?”', 'Audience: new artists\nOpening line: Who are you?'];
  for (const note of brandNotes) {
    input.value = note;
    sandbox.sendInput();
  }
  assert.deepEqual(notes, ['A source note', ...brandNotes]);
  assert.equal(answers.at(-1), '¿Quién eres?');
});

test('multilingual GDP and inflation prompts use canonical offline queries', () => {
  const sandbox = vm.createContext({});
  vm.runInContext(native, sandbox);
  for (const [text, query] of [
    ['Olá! Qual é o PIB do Brasil e como você pode me ajudar com estratégia?', 'Brazil GDP'],
    ['¿Cuál es la inflación y cómo organizo mi proyecto?', 'Inflation'],
    ['Quelle est le PIB de la France ?', 'France GDP'],
    ['Wie hoch ist das BIP von Deutschland?', 'Germany GDP'],
    ['こんにちは、アメリカのGDPと今後の戦略を教えてください', 'United States GDP'],
    ['مرحبا، ما هو الناتج المحلي الإجمالي للولايات المتحدة؟', 'United States GDP'],
    ['PIB por habitante de Portugal', 'Portugal GDP per person'],
    ['GDP growth in France in 2024', 'France GDP growth 2024'],
    ['What is the GDP of South Africa?', 'GDP South Africa']
  ]) {
    assert.deepEqual({...sandbox.nativeBrainChatQuery(text)}, {query, domain: 'world_bank'});
  }
  for (const text of ['', 'Bonjour, quelles sont les tendances récentes ?', 'https://example.test/PIB']) {
    assert.equal(sandbox.nativeBrainChatQuery(text), undefined);
  }
});

test('offline YouTube ranking queries preserve market and topic terms', () => {
  const sandbox = vm.createContext({});
  vm.runInContext(native, sandbox);
  for (const [text, query] of [
    ['top YouTube videos in Brazil', 'YouTube Brazil'],
    ['What are the trending YouTube music videos in Brazil?', 'YouTube music Brazil'],
    ['top YouTube', 'YouTube Rank']
  ]) {
    assert.deepEqual({...sandbox.nativeBrainChatQuery(text)}, {query, domain: 'rankings'});
  }
});

test('offline GDP rows show the newest data first and format legacy World Bank amounts', async () => {
  const results = {};
  const sandbox = vm.createContext({
    document: {getElementById: () => ({toggleAttribute() {}})},
    pocketBridge: {brain_query: async () => ({
      available: true,
      documents: [
        {title: 'Brazil GDP', ref_date: '2015', body: 'World Bank indicator NY.GDP.MKTP.CD: 1800000000000'},
        {title: 'Brazil GDP', ref_date: '2024', body: 'World Bank indicator NY.GDP.MKTP.CD: 2185821610689.31'},
        {title: 'Brazil GDP', ref_date: '1990', body: 'World Bank indicator NY.GDP.MKTP.CD: 450200000000'}
      ]
    })},
    card: {querySelector: () => results, closest: () => null},
    decisionRows: rows => JSON.stringify(rows)
  });
  vm.runInContext(native, sandbox);
  await vm.runInContext("renderNativeBrainResults(card, {query: 'Brazil GDP', domain: 'world_bank'})", sandbox);
  assert.deepEqual(JSON.parse(results.innerHTML), [
    ['Brazil · Economy size (GDP) · 2024', 'For Brazil, the economy was worth $2.19T in 2024. Source: World Bank.'],
    ['Brazil · Economy size (GDP) · 2015', 'For Brazil, the economy was worth $1.80T in 2015. Source: World Bank.'],
    ['Brazil · Economy size (GDP) · 1990', 'For Brazil, the economy was worth $450.2B in 1990. Source: World Bank.']
  ]);
});

test('US GDP presents localized live and offline data, and handles missing bundles and failed requests', async () => {
  const tile = {label: 'Economy size (GDP)', value: 30.77e12, year: 2025};
  const results = {}, status = {}, field = {};
  const card = {querySelector: selector => selector === '[data-brain-results]' ? results
    : selector === '[data-brain-status]' ? status : field, insertBefore() {}, closest: () => null};
  const doc = {title: 'United States GDP', country_code: 'US', ref_date: '2025',
    body: 'World Bank indicator NY.GDP.MKTP.CD: 30.77e12'};
  let query, fetch, nativeReply, markup;
  const sandbox = vm.createContext({
    document: {getElementById: () => ({dataset: {}, toggleAttribute() {}})}, navigator: {onLine: true},
    addMsg: (_, html) => { markup = html; return {querySelector: () => card}; }, scrollBrandPanel() {},
    pocketBridge: {brain_query: args => { query = args.query; return nativeReply(); }},
    AbortSignal, fetch: url => fetch(url), decisionRows: (rows, _, takeaway) => JSON.stringify([rows, takeaway])
  });
  vm.runInContext(native, sandbox);
  for (const [locale, metric, takeaway, search, fallback] of [
    ['pt-PT', 'Dimensão da economia', 'Em resumo', 'Pesquisar sem ligação', 'aplicações'],
    ['pt-BR', 'Tamanho da economia', 'Em resumo', 'Pesquisar sem conexão', 'aplicativos'],
    ['es-ES', 'Tamaño de la economía', 'En resumen', 'Buscar sin conexión', 'aplicaciones']
  ]) {
    sandbox.curLang = locale;
    nativeReply = () => ({available: true, documents: [doc]});
    await vm.runInContext("showNativeBrainChat(nativeBrainChatQuery('US GDP'))", sandbox);
    assert.equal(query, 'United States GDP');
    assert.match(markup, new RegExp(search));
    assert.equal(field.value, 'PIB · Estados Unidos');
    const localized = new RegExp(metric + '.*Banco Mundial.*' + takeaway, 's');
    assert.match(results.innerHTML, localized);
    const live = () => vm.runInContext("webPublicDataReply('US GDP', {domain: 'world_bank'})", sandbox);
    fetch = async url => {
      assert.equal(url, '/api/v1/about?q=United%20States');
      return {ok: true, json: async () => ({key_stats: {kind: 'country', tiles: [tile]}})};
    };
    assert.match(await live(), new RegExp(takeaway + '.*' + metric + '.*Banco Mundial', 's'));
    fetch = async () => ({ok: false});
    assert.match(await live(), new RegExp(fallback));
    nativeReply = () => ({available: false, documents: []});
    await vm.runInContext("showNativeBrainChat(nativeBrainChatQuery('US GDP'))", sandbox);
    assert.match(results.textContent, /Escolh|Elige/);
    nativeReply = () => { throw new Error('English bridge failure'); };
    await vm.runInContext("showNativeBrainChat(nativeBrainChatQuery('US GDP'))", sandbox);
    assert.match(results.textContent, /Não foi possível|No se pudo/);
    assert.doesNotMatch([markup, status.textContent, results.innerHTML, results.textContent].join(' '),
      /Live Data|Search offline|United States|World Bank|Offline brain|English bridge failure/);
  }
});

test('editing countries in localized GDP search retains the displayed metric and year', async () => {
  const field = {};
  const card = {querySelector: selector => selector === 'input[name=query]' ? field : {},
    insertBefore() {}, closest: () => null};
  const form = {closest: () => card};
  const queries = [];
  const sandbox = vm.createContext({
    form, FormData: class { get() { return field.value; } },
    document: {getElementById: () => ({dataset: {}, toggleAttribute() {}})},
    addMsg: () => ({querySelector: () => card}), scrollBrandPanel() {},
    pocketBridge: {brain_query: ({query}) => { queries.push(query); return {available: false, documents: []}; }}
  });
  vm.runInContext(native, sandbox);
  for (const [locale, request, metric, display] of [
    ['pt-PT', 'PIB por habitante do Brasil em 2021', 'GDP per person', 'PIB por habitante'],
    ['pt-BR', 'Crescimento do PIB do Brasil em 2021', 'GDP growth', 'Crescimento do PIB'],
    ['es-ES', 'Crecimiento del PIB de Brasil en 2021', 'GDP growth', 'Crecimiento del PIB']
  ]) {
    Object.assign(sandbox, {curLang: locale, request});
    await vm.runInContext('showNativeBrainChat(nativeBrainChatQuery(request))', sandbox);
    assert.equal(field.value, `${display} · Brasil · 2021`);
    assert.deepEqual(queries.splice(0), [`Brazil ${metric} 2021`]);
    const search = () => vm.runInContext('searchNativeBrain(form)', sandbox);
    field.value = field.value.replace('Brasil', 'Portugal · Japón');
    if (locale !== 'es-ES') field.value = field.value.replace('Japón', 'Japão');
    await search();
    assert.deepEqual(queries.splice(0), [`Portugal ${metric} 2021`, `Japan ${metric} 2021`]);
    field.value = '';
    await search();
    assert.deepEqual(queries, []);
  }
});

test('Alan keeps the previous download working after a new upload and reply', async () => {
  const urls = new Set(), downloads = [];
  let serial = 0;
  const stream = {querySelector: () => null, append() {}, scrollTo() {}};
  const sandbox = vm.createContext({
    URL: {
      createObjectURL() { const url = 'blob:' + ++serial; urls.add(url); return url; },
      revokeObjectURL(url) { urls.delete(url); }
    },
    document: {
      getElementById: id => id === 'chatStream' ? stream : {dataset: {}},
      createElement: tag => {
        const node = {dataset: {}, append() {}};
        if (tag === 'a') downloads.push(node);
        return node;
      }
    },
    currentPartner: {id: 'alan'}, offlineBrain: {rememberAudio: () => []},
    getBrandDraft: () => ({}), personalBook: () => false, ui: value => value,
    addMsg: () => ({classList: {add() {}}, dataset: {}, append() {}}), escapeHtml: value => value,
    roomSound: {}, playOfficeCue() {}, speakPartnerReply() {}
  });
  vm.runInContext(appRange('async function receiveEditionFiles(', 'async function receiveAnalyticsFiles(')
    + appRange('function addThreadMessage(', 'function answerBrandQuestion('), sandbox);
  const reply = () => vm.runInContext('addThreadMessage("personal", "bot", "Done", true, undefined, {before: {}, blob: {}, name: "track.wav"})', sandbox);
  reply();
  await vm.runInContext('receiveEditionFiles([{name: "new.wav"}], "personal")', sandbox);
  assert.ok(urls.has(downloads[0].href));
  reply();
  assert.ok(urls.has(downloads[0].href));
  reply();
  reply();
  assert.deepEqual([...urls], downloads.slice(1).map(link => link.href));
});

test('earlier messages and settings labels and accessibility names use the current locale', () => {
  const attrs = {}, text = {data: '', parentElement: {closest: () => null}};
  const element = {dataset: {uiLabel: ''}, setAttribute: (key, value) => { attrs[key] = value; }};
  const root = {querySelectorAll: () => [element]};
  const history = {dataset: {}, querySelectorAll: () => [],
    set innerHTML(value) { text.data = value.replace(/<[^>]+>/g, ''); }};
  const sandbox = vm.createContext({root, history, element, text, pocketLanguage: require('../chat-language'), NodeFilter: {SHOW_TEXT: 4},
    document: {getElementById: () => ({querySelector: () => null, append() {}}), createElement: () => history,
      createTreeWalker: () => { let first = true; return {nextNode: () => { if (first) { first = false; return text; } }}; }},
    personalBook: () => false, addMsg: () => ({classList: {add() {}}, dataset: {}}), escapeHtml: value => value});
  vm.runInContext(appRange('const workspaceKeys', 'function setLang(') + appRange('function addThreadMessage(', 'function answerBrandQuestion('), sandbox);
  const locales = [...html.match(/<select id="langSelect"[\s\S]*?<\/select>/)[0].matchAll(/value="([^"]+)"/g)].map(match => match[1]);
  for (const locale of locales) {
    sandbox.locale = locale;
    vm.runInContext('curLang = locale; addThreadMessage("personal", "user", "Hi", false); localizeWorkspace(history);', sandbox);
    assert.equal(text.data, vm.runInContext('ui("Earlier messages")', sandbox));
    for (const key of ['Settings', 'Language', 'Sound effects', 'Memory', 'Spoken voice · Off', 'Spoken voice · On']) {
      element.dataset.uiLabel = text.data = key;
      vm.runInContext('localizeWorkspace(root)', sandbox);
      assert.equal(attrs.title, text.data);
      assert.equal(attrs['aria-label'], text.data);
      if (!locale.startsWith('en')) assert.notEqual(text.data, key, locale);
    }
  }
  assert.match(html, /Português \(Brasil\)/);
  assert.match(html, /Português \(Portugal\)/);
  assert.match(read('native.css'), /\.settings-panel #langSelect \{ width: 100%; min-width: 0; field-sizing: fixed; \}/);
});

test('localized organizer intents precede intake and native status never exposes bridge errors', async () => {
  const calls = [], status = {}, card = {dataset: {count: '2'}, querySelector: () => status, querySelectorAll: () => []};
  const sandbox = vm.createContext({card, activeBook: 'personal', pocketBridge: {available: false},
    document: {getElementById: () => ({dataset: {view: 'intake'}}),
      querySelector: selector => selector === '.organize-card' ? card : {dataset: {goal: 'intake'}}},
    addThreadMessage() {}, openOrganize: goal => calls.push(goal), organized: false, organizeTimer: undefined});
  vm.runInContext(native + appRange('const workspaceKeys', 'function briefProgress')
    + appRange('function syncOrganizeCard(', 'function applyOrganize(')
    + appRange('function sendInput(', 'function addThreadMessage('), sandbox);
  for (const [locale, prompts, preview, empty, error] of [
    ['pt-PT', ['Arruma os meus ficheiros', 'Organiza os meus ficheiros', 'Podes arrumar os meus ficheiros?'], /Operações prontas a simular/, /Não há operações/, /Não foi possível/],
    ['pt', ['Organize meus arquivos', 'Arruma meus arquivos'], /Movimentações prontas para simular/, /Não há movimentações/, /Não foi possível/],
    ['es', ['Organiza mis archivos', 'Ordena mis archivos', '¿Puedes ordenar mis archivos?'], /Movimientos listos para simular/, /No hay movimientos/, /No se pudo/]
  ]) {
    sandbox.locale = locale;
    vm.runInContext('curLang = locale; syncOrganizeCard();', sandbox);
    assert.match(status.textContent, preview);
    for (const prompt of prompts) {
      sandbox.prompt = prompt;
      vm.runInContext('dispatchChatInput(prompt)', sandbox);
      assert.equal(calls.pop(), 'intake');
    }
    sandbox.pocketBridge.organize_undo = async () => 0;
    assert.match(await vm.runInContext('undoNativeRoot("/folder")', sandbox), empty);
    await vm.runInContext('nativeOrganizeAction(card, () => { throw "Raw bridge error"; })', sandbox);
    assert.match(status.textContent, error);
    assert.doesNotMatch(status.textContent, /Raw bridge error/);
  }
});

test('data cards explain World Bank numbers without surfacing indicator codes or guessing units', () => {
  const sandbox = vm.createContext({});
  vm.runInContext(native, sandbox);
  for (const [code, value, expected] of [
    ['NY.GDP.PCAP.PP.CD', '85809.91', /economic output per person adjusted for local prices was \$85,810 \(international dollars\)/],
    ['NY.GDP.MKTP.CD', '2.918e13', /economy was worth \$29.18T/],
    ['NY.GDP.MKTP.KD.ZG', '2.8', /annual growth rate was 2.8%/],
    ['FP.CPI.TOTL.ZG', '-0.4', /consumer price inflation was −0.4%/],
    ['SP.POP.TOTL', '340100000', /population was 340,100,000 people/],
    ['AB.NEW.CODE', '12700', /reported value was 12,700/],
    ['NY.GDP.PCAP.CD', 'null', /No value is available/]
  ]) {
    const [title, body] = sandbox.nativeBrainRow({title: 'United States: ' + code, ref_date: '2024',
      body: `World Bank indicator ${code}: ${value}`});
    assert.match(title, /United States .* 2024/);
    assert.match(body, expected);
    assert.match(body, /Source: World Bank\./);
    assert.ok(![title, body].join(' ').includes(code));
  }
  assert.deepEqual([...sandbox.nativeBrainRow({title: 'Video title', body: 'YouTube Rank 1'})], ['Video title', 'YouTube Rank 1']);
});

test('async cards pin chat only at the bottom on success, empty and failed results', async () => {
  for (const [gap, outcome] of [[0, 'rows'], [12, 'rows'], [90, 'rows'], [0, 'empty'], [0, 'error']]) {
    const positions = [];
    let complete, fail;
    const stream = {scrollHeight: 500, clientHeight: 200, scrollTop: 200,
      scrollTo({top, behavior}) { positions.push([top, behavior]); this.scrollTop = top - this.clientHeight; }};
    const results = {set innerHTML(_) { stream.scrollHeight += 1000; }};
    const sandbox = vm.createContext({
      document: {getElementById: () => ({toggleAttribute() {}})},
      pocketBridge: {brain_query: () => new Promise((resolve, reject) => { complete = resolve; fail = reject; })},
      card: {querySelector: () => results, closest: () => stream},
      decisionRows: rows => JSON.stringify(rows)
    });
    vm.runInContext(native, sandbox);
    const pending = sandbox.renderNativeBrainResults(sandbox.card, {query: 'United States GDP', domain: 'world_bank'});
    assert.equal(results.textContent, 'Searching locally…');
    stream.scrollTop = 300 - gap;
    if (outcome === 'error') fail(new Error('Offline'));
    else complete({available: true, documents: outcome === 'empty' ? [] : [{title: 'GDP', body: 'World Bank'}]});
    await pending;
    assert.deepEqual(positions, gap <= 24 ? [[stream.scrollHeight, 'instant']] : []);
    if (outcome === 'rows') assert.equal(stream.scrollTop, gap <= 24 ? 1300 : 210);
    else assert.equal(results.textContent, outcome === 'empty' ? 'No matching records.' : 'Could not search this offline bundle.');
  }
  assert.match(read('native.css'), /\[data-brain-results\] \+ form input\[name=query\] \{\s*min-width: 0;\s*max-width: 100%;\s*text-overflow: ellipsis;/);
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

test('organizer commands are treated as draft text while copy review is active', () => {
  const form = {};
  const input = {value: ''};
  const workspace = {dataset: {goal: 'personal', task: 'copy'},
    hasAttribute: name => name === 'data-book', querySelector: () => form};
  const reviews = [], organizer = [];
  const sandbox = vm.createContext({
    activeBook: 'personal', document: {querySelector: () => workspace, getElementById: () => input},
    pocketBridge: {available: false}, isPartnerRecallQuestion: () => false,
    decisionGoals: {}, enterpriseGoals: {}, addThreadMessage() {}, endVoice() {}, clearVoiceReview() {},
    openOrganize: goal => organizer.push(goal), reviewSuppliedCopy: (form, text) => reviews.push([form, text])
  });
  vm.runInContext(appRange('function sendInput(', 'function addThreadMessage('), sandbox);
  const prompts = ['Organize my files', 'Arruma os meus ficheiros', 'Organize meus arquivos', 'Organiza mis archivos'];
  for (const value of ['', ...prompts]) {
    input.value = value;
    vm.runInContext('sendInput()', sandbox);
  }
  assert.deepEqual(reviews, prompts.map(text => [form, text]));
  assert.deepEqual(organizer, []);
  delete workspace.dataset.task;
  input.value = prompts[0];
  vm.runInContext('sendInput()', sandbox);
  assert.deepEqual(organizer, ['personal']);
});

test('saved recall replies only contain live counts and categories, not memory text', async () => {
  const {sandbox} = load();
  const input = {value: 'What have you saved about me?'};
  const notes = [{id: '1', category: 'taste', content: 'A private phrase'}, {id: '2', category: 'rule', content: 'A private rule'}];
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
  assert.match(messages[1].text, /2 saved memories \(rule, taste\).*About my business/);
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
  const cues = [...read('fallback-cues.js').matchAll(/^\s*(wake|absorb|done|tap): 'data:audio\/wav;base64,([^']+)'/gm)];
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
    window: {},
    document: {getElementById, querySelectorAll: () => []},
    startLicenseGate: onUnlocked => onUnlocked(),
    pocketDrop: {start() {}},
    pocketBridge: {
      available: true, brand_book_load, onFiles: async () => {}, onWatched: async () => {},
      brand_book_save: async ({workspace}) => { saves.push(workspace); }
    },
    brandDrafts: {}, activeBook: 'personal', personalBook: () => true,
    playingCues: new Map(), playCue: assert.fail, ui: label => label
  });
  vm.runInContext('let cueGain = {gain: {value: 1}}, cueVolume = 100, muted = false, audioGeneration = 0, lastAbsorb = 0;' +
    appRange('let roomSound =', 'async function playCue(') +
    appRange('function stopCues(', '// --- rrweb') +
    appRange('let nativeSave =', 'function getBrandDraft('), sandbox);
  vm.runInContext(native + '\nfunction resetSim(initial, state = null) { restorePersonal(state); }\nstartPocketBot();', sandbox);
  return {sandbox, getElementById, saves};
}

test('optional room audio uses the cue volume, starts only on demand, and falls back quietly offline', async () => {
  const calls = [], sources = [];
  const destination = {};
  let gain;
  const nodes = new Map();
  const element = id => {
    if (!nodes.has(id)) nodes.set(id, {hidden: id === 'chatCard', setAttribute(name, value) { this[name] = value; },
      classList: {toggle() {}}});
    return nodes.get(id);
  };
  const sandbox = vm.createContext({
    document: {getElementById: element, querySelectorAll: () => []},
    endVoice() {}, clearVoiceReview() {}, performance, atob, AbortSignal, TextDecoder, ui: label => label,
    pocketBridge: {available: false},
    window: {
      async fetch(url, options) {
        calls.push(url);
        assert.equal(options.credentials, 'omit');
        assert.equal(options.redirect, 'error');
        return url.endsWith('entry.wav') ? new Response(null, {status: 404}) : new Response(new Uint8Array([9, 8]));
      },
      AudioContext: class {
        currentTime = 1;
        destination = destination;
        decodeAudioData(data) { return data.byteLength; }
        createGain() {
          const automation = [];
          const node = {
            automation,
            gain: {
              setValueAtTime(value, time) { automation.push(['set', value, time]); },
              linearRampToValueAtTime(value, time) { automation.push(['ramp', value, time]); }
            },
            connect(bus) { assert.equal(bus, this === gain ? destination : gain); },
            disconnect() { this.disconnected = true; }
          };
          gain ??= node;
          return node;
        }
        createBufferSource() {
          return {connect(voice) { this.voice = voice; },
            disconnect() { this.disconnected = true; },
            start() { sources.push(this); }, stop(time) { this.stopped = true; this.stopTime = time; }};
        }
      }
    }
  });
  vm.runInContext(read('room-packs.js') + '\nasync function fallbackCueBytes() { return new Uint8Array(1).buffer; }\n' +
    appRange('const cueBuffers =', '// --- rrweb') + appRange('function setChatOpen(', '// --- Guided Goal State'), sandbox);
  const run = script => vm.runInContext(script, sandbox);
  run('window.setPocketRoomSound(null)');
  assert.equal(element('roomToneBtn').hidden, true);
  run('window.setPocketRoomSound(validRoomSound({entry_chime: "arnold-entry.wav", room_tone: "arnold-tone.wav"}, "arnold")); setCueVolume(37)');
  assert.equal(element('roomToneBtn').hidden, false);
  assert.equal(element('roomToneBtn')['aria-pressed'], 'false');
  assert.equal(calls.length, 0);
  await run('playCue("wake", roomSound.entry_chime)');
  assert.equal(sources[0].buffer, 1);
  assert.equal(sources[0].loop, false);
  run('setChatOpen(true)');
  await run('toggleRoomTone()');
  assert.equal(sources[1].buffer, 2);
  assert.equal(sources[1].loop, true);
  assert.equal(gain.gain.value, .37);
  assert.equal(element('roomToneBtn')['aria-pressed'], 'true');
  run('setChatOpen(false)');
  assert.equal(sources[1].stopped, true);
  run('setChatOpen(true)');
  const cancelled = run('toggleRoomTone()');
  run('toggleMute()');
  await cancelled;
  assert.equal(sources.length, 2);
  assert.equal(element('roomToneBtn').disabled, true);
  assert.equal(element('roomToneBtn')['aria-pressed'], 'false');
  assert.equal(calls.length, 2);
  assert.deepEqual(sources[0].voice.automation, [['set', 1, 1], ['ramp', 0, 1.012]]);
  assert.equal(sources[0].stopTime, 1.012);
  sources[0].onended();
  assert.equal(sources[0].disconnected, true);
  assert.equal(sources[0].voice.disconnected, true);
});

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

test('intake uses its own layout before aligning the first card with the stream inset', () => {
  const chat = {dataset: {}};
  const stream = {
    clientTop: 0,
    scrollTop: 19,
    querySelector: () => null,
    getBoundingClientRect: () => ({top: 50}),
    scrollTo({top}) { this.scrollTop = Math.max(0, top); }
  };
  const sandbox = {
    document: {getElementById: id => id === 'chatCard' ? chat : stream},
    endVoice() {},
    clearVoiceReview() {},
    getComputedStyle: () => ({paddingTop: '12px'}),
    addMsg() {
      assert.equal(chat.dataset.view, 'intake');
      return {dataset: {}, getBoundingClientRect: () => ({top: 43})};
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(appRange('function showBrandWorkspace', 'function openBrandBuilder'), sandbox);
  sandbox.showBrandWorkspace('personal', '<h2>Add context</h2>', 'intake');
  assert.equal(stream.scrollTop, 0);
  sandbox.scrollBrandPanel({getBoundingClientRect: () => ({top: 130})});
  assert.equal(stream.scrollTop, 68);
});

test('locked v23 strings, 14 locales, and offline exclusions are preserved', () => {
  assert(html.includes('File inspection runs in this browser'));
  assert(html.includes('€5 once · No subscription'));
  assert(!html.includes('€5 once · Offline · No subscription'));
  assert(html.includes('Export (.md)'));
  assert(html.includes('class="room-figure"'));
  const plaque = html.match(/<header class="room-plaque"[\s\S]*?<\/header>/)[0];
  assert.match(plaque, /<h1 id="roomName">/);
  assert.doesNotMatch(plaque, /roomArt|roomProp|roomSubtitle|roomRail|roomBadge/);
  assert.match(html, /<div class="chat-head">\s*<div class="chat-title">[\s\S]*?id="roomProp"/);
  assert.doesNotMatch(html + read('native.css'), /partnerPicker|partner-picker|orb-core|license-eye|preset-dot|data-orb=/);
  assert(html.includes('<script src="tauri-bridge.js"></script>'));
  const locales = html.match(/<select id="langSelect"[\s\S]*?<\/select>/)[0];
  assert.deepEqual([...locales.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]),
    ['en', 'en-GB', 'pt', 'pt-PT', 'es', 'fr', 'de', 'it', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja']);
  assert.doesNotMatch(html + bridge + native, /\/api\/metrics|wikipedia\.org|role=["'](?:tab|tablist)["']/i);
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(script);
});

test('native organize card typed without a Brand Book task opens in the chat view', async () => {
  const chatCard = {dataset: {view: 'intake'}};
  let task = null;
  const sandbox = vm.createContext({
    playCue() {}, startBookTask() {}, addMsg: () => { throw new Error('card added'); },
    document: {querySelector: selector => selector === '[data-book]' ? task : null, getElementById: () => chatCard}
  });
  vm.runInContext(native, sandbox);
  await assert.rejects(vm.runInContext("openNativeOrganize('personal')", sandbox), /card added/);
  assert.equal(chatCard.dataset.view, 'chat');
  chatCard.dataset.view = 'workspace';
  task = {dataset: {goal: 'personal'}};
  await assert.rejects(vm.runInContext("openNativeOrganize('personal')", sandbox), /card added/);
  assert.equal(chatCard.dataset.view, 'workspace');
});

test('GDP and inflation prompts keep unaliased countries and every side of a comparison', () => {
  const sandbox = vm.createContext({});
  vm.runInContext(native, sandbox);
  const ask = text => JSON.parse(JSON.stringify(sandbox.nativeBrainChatQuery(text)));
  for (const [text, query] of [
    ['PIB dos EUA', 'United States GDP'],
    ['PIB de EE.UU.', 'United States GDP'],
    ['PIB do Canadá', 'Canada GDP'],
    ['¿Cuál es el PIB de México?', 'Mexico GDP'],
    ['Wie hoch ist das BIP von Südafrika?', 'South Africa GDP'],
    ['インドのGDPは', 'India GDP'],
    ['ما هو الناتج المحلي الإجمالي لكندا؟', 'Canada GDP'],
    ['PIB da Guiné-Bissau', 'Guinea-Bissau GDP']
  ]) assert.deepEqual(ask(text), {query, domain: 'world_bank'});
  for (const [text, countries, metric] of [
    ['Compare o PIB do Brasil e de Portugal', ['Brazil', 'Portugal'], 'GDP'],
    ['Inflation in Canada vs the US', ['Canada', 'United States'], 'Inflation'],
    ['GDP growth of India and China in 2024', ['India', 'China'], 'GDP growth 2024']
  ]) assert.deepEqual(ask(text), {query: [...countries, metric].join(' '), domain: 'world_bank',
    queries: countries.map(country => `${country} ${metric}`)});
});

test('browser public-data questions use live figures or say so, never the persona fallback', async () => {
  const input = {}, messages = [], answers = [], requests = [];
  const tiles = [
    {label: 'Economy size (GDP)', value: 30769700000000, year: 2025},
    {label: 'Economic growth', value: 2.2, year: 2025},
    {label: 'Inflation (prices)', value: 2.9, year: 2024},
    {label: 'Population', value: 341784857, year: 2025}
  ];
  let respond;
  const navigator = {onLine: true};
  const sandbox = vm.createContext({
    navigator, AbortSignal, curLang: 'en', activeBook: 'personal', pocketBridge: {available: false},
    fetch: async url => { requests.push(url); return respond(url); },
    isPartnerRecallQuestion: () => false, endVoice() {}, clearVoiceReview() {}, finishBorn: assert.fail,
    document: {getElementById: id => id === 'chatInput' ? input : {dataset: {view: 'chat'}}, querySelector: () => null},
    addThreadMessage: (_goal, role, text) => messages.push([role, text]),
    answerBrandQuestion: (_goal, _low, original) => answers.push(original)
  });
  vm.runInContext(native + appRange('function sendInput(', 'function addThreadMessage('), sandbox);
  const ask = async question => {
    input.value = question;
    await vm.runInContext('sendInput()', sandbox);
    assert.equal(messages.at(-1)[0], 'bot');
    return messages.at(-1)[1];
  };
  const unavailable = 'The full offline public-data bundle lives in the Windows, Mac, and Android apps. Connect to the internet to check live Like Polling data here, or drop your own file for offline help.';

  respond = () => ({ok: true, json: async () => ({key_stats: {kind: 'country', tiles}})});
  for (const question of ['US GDP', 'us gdp']) {
    const reply = await ask(question);
    assert.equal(requests.at(-1), '/api/v1/about?q=United%20States');
    assert.match(reply, /economy was worth \$30\.77T in 2025\. Source: World Bank\./);
    assert.match(reply, /growth rate was 2\.2% in 2025/);
    assert.doesNotMatch(reply, /inflation|population|NY\.GDP/i);
  }
  assert.match(await ask('Inflation in the US'), /inflation was 2\.9% in 2024/);
  assert.match(await ask('What is the population of Brazil?'), /population was 341,784,857 people/);
  assert.equal(requests.at(-1), '/api/v1/about?q=Brazil');
  assert.match(await ask('What is inflation?'), /^Name a country/);

  respond = () => ({ok: true, json: async () => ({items: [{title: 'Clip', channel_title: 'Maker'}]})});
  assert.match(await ask('top YouTube videos in Brazil'), /trending in BR\n\n1\. Clip · Maker/);
  assert.equal(requests.at(-1), '/api/v1/trending?country=BR');

  for (const failure of [() => { throw new TypeError('Failed to fetch'); }, () => ({ok: false, status: 503}),
    () => ({ok: true, json: async () => ({key_stats: null})})]) {
    respond = failure;
    assert.equal(await ask('US GDP'), unavailable);
  }
  navigator.onLine = false;
  const sent = requests.length;
  for (const question of ['US GDP', 'World Bank stats for France', 'US unemployment', 'Search Like Polling data for coffee']) {
    assert.equal(await ask(question), unavailable);
  }
  assert.equal(requests.length, sent);
  assert.deepEqual(answers, []);

  for (const question of ['Our target population is students', 'Write a hook for my coffee shop']) {
    input.value = question;
    await vm.runInContext('sendInput()', sandbox);
    assert.equal(answers.at(-1), question);
  }
  assert.equal(answers.length, 2);
});

test('connected desktop routes latest tech trends to the installed native data bundle', () => {
  const input = {value: 'Show me the latest tech trends'};
  const requests = [];
  const sandbox = vm.createContext({
    navigator: {onLine: true}, activeBook: 'personal', pocketBridge: {available: true, net_fetch_v1: assert.fail},
    requests, rejectWeb: assert.fail,
    endVoice() {}, clearVoiceReview() {}, isPartnerRecallQuestion: () => false, addThreadMessage() {},
    document: {getElementById: id => id === 'chatInput' ? input : {dataset: {view: 'chat'}}, querySelector: () => null},
  });
  vm.runInContext(native + appRange('function sendInput(', 'function addThreadMessage(') + `
    webPublicDataQuery = rejectWeb;
    webPublicDataReply = rejectWeb;
    showNativeBrainChat = ({query, domain, trend}) => requests.push([query, domain, trend]);
    sendInput();
  `, sandbox);
  assert.deepEqual(Array.from(requests[0]), ['github', 'github_ai', 'tech']);
});

test('beginner audio requests and attachments reach the full reply path', () => {
  const input = {};
  let items = [];
  const requests = [], replies = [];
  const sandbox = vm.createContext({
    navigator: {onLine: true}, activeBook: 'personal', currentPartner: {id: 'alan'}, pocketBridge: {available: false},
    offlineBrain: require('../offline-brain'), getBrandDraft: () => ({items}),
    webPublicDataQuery: () => null, endVoice() {}, clearVoiceReview() {}, isPartnerRecallQuestion: () => false,
    addThreadMessage: (_goal, role, reply) => { if (role === 'bot') replies.push(reply); },
    answerBrandQuestion: (_goal, _low, text) => requests.push(text),
    document: {getElementById: id => id === 'chatInput' ? input : {dataset: {view: 'chat'}}, querySelector: () => null},
  });
  vm.runInContext(appRange('function sendInput(', 'function addThreadMessage('), sandbox);
  const ask = text => { input.value = text; vm.runInContext('sendInput()', sandbox); };
  ask("I'm a beginner.");
  assert.match(replies[0], /turning the volume down/);
  ask("I'm a beginner; can you master this track?");
  ask("I'm a beginner; can you process this song?");
  items = [{label: 'Demo.wav'}];
  ask("I'm a beginner, can you help with this?");
  assert.deepEqual(requests, ["I'm a beginner; can you master this track?", "I'm a beginner; can you process this song?",
    "I'm a beginner, can you help with this?"]);
  assert.equal(replies.length, 1);
});

test('YouTube rankings about the economy stay in rankings', () => {
  const sandbox = vm.createContext({});
  vm.runInContext(native, sandbox);
  for (const [text, query] of [
    ['YouTube trending videos about inflation', 'YouTube inflation'],
    ['top YouTube videos about GDP in Brazil', 'YouTube GDP Brazil']
  ]) assert.deepEqual({...sandbox.nativeBrainChatQuery(text)}, {query, domain: 'rankings'});
});

test('offline lookups search each compared country and fall back when a year is not indexed', async () => {
  const calls = [];
  const sandbox = vm.createContext({pocketBridge: {brain_query: async args => {
    calls.push({...args});
    return {available: true, documents: /\d{4}/.test(args.query) ? [] : [{title: args.query}]};
  }}});
  vm.runInContext(native, sandbox);
  const result = await sandbox.queryNativeBrain({query: 'Brazil Portugal GDP 2024', domain: 'world_bank',
    queries: ['Brazil GDP 2024', 'Portugal GDP 2024']});
  assert.deepEqual([...result.documents].map(doc => doc.title), ['Brazil GDP', 'Portugal GDP']);
  assert.deepEqual(calls.map(call => call.query).sort(), ['Brazil GDP', 'Brazil GDP 2024', 'Portugal GDP', 'Portugal GDP 2024']);
  assert(calls.every(call => call.domain === 'world_bank' && !('queries' in call)));
  calls.length = 0;
  await sandbox.queryNativeBrain({query: 'Events in 2024'});
  assert.equal(calls.length, 1);
});
