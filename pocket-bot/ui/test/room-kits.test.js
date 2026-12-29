const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const packs = path.join(__dirname, '../../../assets/pocket-bot/room-packs/v1');
const origin = 'https://www.likepolling.com/assets/pocket-bot/room-packs/v1/';
const appScript = read('index.html').replace(/\r\n/g, '\n').match(/<script>([\s\S]*?)<\/script>/)[1];
const appRange = (start, end) => {
  const from = appScript.indexOf(start), to = appScript.indexOf(end, from);
  assert(from >= 0 && to > from, `missing app range ${start}`);
  return appScript.slice(from, to);
};
const approvedEntries = {
  lucas: '22808d3ea230f31293c636130e7a6083f7fef6b9dbfadd7c9d558ab96dc78519',
  walt: 'ae747a1ad2956b6a006a40cfc53e231bc21756e6121faa64a1ab5b5c6bfe7b3f',
  arnold: 'ace4ed3b71b649e8f6a1020467037b31c461c69d1e53148af6effab175662985',
  alan: 'd588066a8d1a98358e690fb196dd50fe879860b4c39c68f08e19c3f187e18492',
  carlos: 'fba61d7e7a4c058f5d81f499a693e65483cffbb72fd1c0973b99c0de632190d1'
};
const durations = { entry: [.6, .6], reply: [.06, .14], 'file-drop': [.12, .22] };

function bandShare(samples, rate, low, high) {
  const frames = samples.length;
  const total = samples.reduce((sum, value) => sum + value * value, 0);
  let band = 0;
  for (let bin = Math.ceil(low * frames / rate); bin <= high * frames / rate; bin++) {
    const coefficient = 2 * Math.cos(2 * Math.PI * bin / frames);
    let first = 0, second = 0;
    for (let i = 0; i < frames; i++) {
      const next = samples[i] + coefficient * first - second;
      second = first;
      first = next;
    }
    band += first * first + second * second - coefficient * first * second;
  }
  return 2 * band / (frames * total);
}

test('each of the 15 room-kit WAVs is a short, quiet, soft-edged stereo PCM cue', () => {
  const hashes = new Set();
  for (const [edition, approved] of Object.entries(approvedEntries)) {
    let kitBytes = 0;
    for (const [cue, [shortest, longest]] of Object.entries(durations)) {
      const name = `${edition}-${cue}-v1.wav`;
      const wav = readFileSync(path.join(packs, name));
      kitBytes += wav.length;
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF', name);
      assert.equal(wav.readUInt32LE(4), wav.length - 8, name);
      assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ', name);
      assert.deepEqual([wav.readUInt32LE(16), wav.readUInt16LE(20), wav.readUInt16LE(22), wav.readUInt32LE(24),
        wav.readUInt32LE(28), wav.readUInt16LE(32), wav.readUInt16LE(34)], [16, 1, 2, 48000, 192000, 4, 16], name);
      assert.equal(wav.toString('ascii', 36, 40), 'data', name);
      assert.equal(wav.readUInt32LE(40), wav.length - 44, name);
      const seconds = (wav.length - 44) / 192000;
      assert(seconds >= shortest && seconds <= longest, `${name} lasts ${seconds}s`);
      assert.equal(wav.readUInt32LE(44), 0, name + ' start');
      assert.equal(wav.readUInt32LE(wav.length - 4), 0, name + ' end');
      for (const channel of [0, 1]) {
        const samples = new Float64Array((wav.length - 44) / 4);
        for (let i = 0; i < samples.length; i++) samples[i] = wav.readInt16LE(44 + 4 * i + 2 * channel) / 32768;
        const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
        assert(peak > .1 && peak <= 10 ** (-10 / 20), `${name} peak ${peak}`);
        const share = bandShare(samples, 48000, 2500, 6000);
        assert(share >= 0 && share < .005, `${name} 2.5–6 kHz share ${share}`);
      }
      const hash = createHash('sha256').update(wav).digest('hex');
      hashes.add(hash);
      if (cue === 'entry') assert.equal(hash, approved, name + ' changed');
    }
    assert(kitBytes < 300_000, `${edition} kit is ${kitBytes} bytes`);
  }
  assert.equal(hashes.size, 15);
});

test('each revision 3 manifest wires its own entry, reply and file-drop cues', () => {
  const sandbox = vm.createContext({window: {}});
  vm.runInContext(read('room-packs.js'), sandbox);
  for (const edition of Object.keys(approvedEntries)) {
    const pack = sandbox.validRoomPack(readFileSync(path.join(packs, edition + '.json'), 'utf8'), edition);
    assert.equal(pack?.revision, 3, edition);
    assert.deepEqual({...sandbox.validRoomSound(pack.room_sound, edition)}, {
      entry_chime: `${origin}${edition}-entry-v1.wav`,
      room_tone: null,
      reply: `${origin}${edition}-reply-v1.wav`,
      file_drop: `${origin}${edition}-file-drop-v1.wav`
    });
  }
  assert.equal(sandbox.validRoomSound({reply: 'walt-reply-v1.wav', file_drop: 'https://example.com/a.wav'}, 'alan'), null);
});

test('a bundled room pack provides local cues offline, ignoring stale or invalid packs', async () => {
  const manifest = readFileSync(path.join(packs, 'alan.json'), 'utf8');
  const sandbox = vm.createContext({window: {pocketBundledRoomPack: manifest}});
  vm.runInContext(read('room-packs.js'), sandbox);
  const card = {id: 'alan', edition: {room_rail: 'Default', room_badge: '', room_prop: 'meters'}};
  const results = [];
  const start = cached => sandbox.startRoomPack(card, pack => results.push(pack), {
    storage: () => ({getItem: () => cached}), online: () => false, onOnline: () => {}
  });
  await start(null);
  await start(manifest.replace('"revision": 3', '"revision": 2'));
  await start('{invalid');
  sandbox.window.pocketBundledRoomPack = manifest.replace('"alan"', '"walt"');
  await start(null);

  for (const pack of results.slice(0, 3)) {
    assert.equal(pack.revision, 3);
    assert.deepEqual({...pack.room_sound}, {
      entry_chime: 'room-kit/alan-entry-v1.wav',
      room_tone: null,
      reply: 'room-kit/alan-reply-v1.wav',
      file_drop: 'room-kit/alan-file-drop-v1.wav'
    });
  }
  assert.equal(results[3].room_sound, null);
});

test('all Windows editions stage byte-identical 3D art and play all three cues with zero remote fetches', async () => {
  const root = path.resolve(__dirname, '../..');
  for (const edition of Object.keys(approvedEntries)) {
    execFileSync(process.execPath, ['scripts/build-edition.mjs', '--edition', edition, '--prepare'], {cwd: root});
    const frontend = path.join(root, 'target', 'editions', edition, 'ui');
    const staged = file => readFileSync(path.join(frontend, file));
    const html = staged('index.html').toString();
    assert.match(html, /<script src="room-kit\/manifest\.js"><\/script>\s*<script src="room-packs\.js">/);
    assert.match(html, /<script src="issue-report\.js"><\/script>/);
    assert.deepEqual(staged('issue-report.js'), readFileSync(path.join(root, 'ui', 'issue-report.js')));
    const audio = harness({localAsset: url => {
      assert.match(url, /^room-kit\//);
      return new Response(staged(url));
    }});
    await audio.run(staged('room-kit/manifest.js').toString());
    await audio.run(`startRoomPack(
      {id: ${JSON.stringify(edition)}, edition: {}},
      pack => window.setPocketRoomSound(pack.room_sound),
      {online: () => false, onOnline: () => {}}
    )`);
    const assets = ['entry', 'reply', 'file-drop'].map(cue => `${edition}-${cue}-v1.wav`);
    for (const asset of ['room-plate', 'hardware'].map(suffix => `${edition}-${suffix}.webp`)) {
      assert.deepEqual(staged('rooms/' + asset), readFileSync(path.join(root, 'ui', 'rooms', asset)));
    }
    for (const asset of assets) assert.deepEqual(staged('room-kit/' + asset), readFileSync(path.join(packs, asset)));
    await audio.run('playCue("wake", roomSound.entry_chime)');
    await audio.run('playCue("tap")');
    await audio.run('playCue("absorb", roomSound.file_drop)');
    assert.deepEqual(audio.fetched, assets.map(asset => 'room-kit/' + asset));
    assert.deepEqual(audio.heard(), assets.map(asset => createHash('sha256').update(staged('room-kit/' + asset)).digest('hex')));
  }
});

test('Android stages each locked edition with its original rooms, three WAVs and offline brain', {
  skip: !process.getBuiltinModule?.('node:sqlite') && 'node:sqlite is unavailable',
}, t => {
  const root = path.resolve(__dirname, '../..');
  const temp = mkdtempSync(path.join(tmpdir(), 'pocket-android-stage-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const brain = path.join(temp, 'brain.sqlite');
  const db = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(brain);
  db.exec('CREATE TABLE fixture (id INTEGER);');
  db.close();
  const expected = readFileSync(brain);
  const args = ['scripts/build-edition.mjs', '--platform', 'android', '--prepare', '--android-brain', brain];
  for (const edition of Object.keys(approvedEntries)) {
    execFileSync(process.execPath, [...args, '--edition', edition], {cwd: root});
    const staged = path.join(root, 'target', 'editions', edition);
    assert.deepEqual(readFileSync(path.join(staged, 'android-assets', 'pocket-brain.sqlite')), expected);
    assert.equal(readFileSync(path.join(staged, 'android-assets', 'pocket-brain.sha256'), 'utf8'), createHash('sha256').update(expected).digest('hex'));
    const html = readFileSync(path.join(staged, 'ui', 'index.html'), 'utf8');
    assert.match(html, /src="room-kit\/manifest\.js"/);
    assert.doesNotMatch(html, /src="preview-editions\.js"/);
    assert.match(html, /<script src="issue-report\.js"><\/script>/);
    assert.deepEqual(readFileSync(path.join(staged, 'ui', 'issue-report.js')), readFileSync(path.join(root, 'ui', 'issue-report.js')));
    for (const suffix of ['room-plate', 'hardware']) {
      const asset = path.join('rooms', `${edition}-${suffix}.webp`);
      assert.deepEqual(readFileSync(path.join(staged, 'ui', asset)), readFileSync(path.join(root, 'ui', asset)));
    }
    if (edition === 'lucas') {
      const asset = path.join('rooms', 'lucas-film-edge.webp');
      assert.deepEqual(readFileSync(path.join(staged, 'ui', asset)), readFileSync(path.join(root, 'ui', asset)));
    }
    for (const cue of ['entry', 'reply', 'file-drop']) {
      const file = `${edition}-${cue}-v1.wav`;
      assert.deepEqual(readFileSync(path.join(staged, 'ui', 'room-kit', file)), readFileSync(path.join(packs, file)));
    }
  }
  const dry = execFileSync(process.execPath, ['scripts/build-edition.mjs', '--platform', 'android', '--edition', 'alan',
    '--target', 'aarch64,x86_64', '--dry-run'], {cwd: root, encoding: 'utf8'});
  assert.match(dry, /POCKET_BOT_EDITION=alan tauri "android" "build".*"--apk".*"aarch64" "x86_64"/);
  assert.match(dry, /^APK: .*pocket-bot-alan-android\.apk$/m);
  writeFileSync(brain, '');
  assert.throws(() => execFileSync(process.execPath, args, {cwd: root, stdio: 'pipe'}), /must be an offline SQLite bundle/);
});

test('non-ARM64 single-target APKs get a separate artifact path', () => {
  const root = path.resolve(__dirname, '../..');
  const args = ['scripts/build-edition.mjs', '--platform', 'android', '--edition', 'alan', '--dry-run'];
  for (const [target, suffix] of [['aarch64', ''], ['x86_64', '-x86_64'], ['armv7', '-armv7']]) {
    const dry = execFileSync(process.execPath, [...args, '--target', target], {cwd: root, encoding: 'utf8'});
    assert.ok(dry.trimEnd().endsWith(`pocket-bot-alan-android${suffix}.apk`));
  }
});

function harness({offline = false, localAsset} = {}) {
  const fetched = [], played = [], spoken = [], motion = [];
  const node = () => ({dataset: {}, classList: {add() {}, toggle() {}}, setAttribute() {}, append() {}, scrollTo() {},
    querySelector: () => null});
  const nodes = new Map();
  const element = id => nodes.get(id) || nodes.set(id, node()).get(id);
  const workspace = {dataset: {goal: 'personal'}, isConnected: true};
  const sandbox = vm.createContext({
    document: {getElementById: element, createElement: node, querySelector: () => workspace, querySelectorAll: () => []},
    atob, performance, AbortSignal, escapeHtml: text => text, addMsg: node,
    pocketBridge: {available: false}, personalBook: () => false, speakPartnerReply: text => spoken.push(text), persistSound() {},
    intakeController: undefined, intakeFiles: async () => [], switchBook() {}, syncBrandContext() {},
    reviewSuppliedCopy() {}, submitDecisionInput: () => true,
    window: {
      pocketOffice: {pulse: (kind, text) => motion.push([kind, text, played.at(-1)?.buffer])},
      async fetch(url) {
        fetched.push(url);
        if (localAsset) return localAsset(url);
        if (offline) throw new Error('Offline');
        return new Response(new TextEncoder().encode(url.slice(url.lastIndexOf('/') + 1)));
      },
      AudioContext: class {
        currentTime = 2;
        decodeAudioData(data) {
          return localAsset ? createHash('sha256').update(new Uint8Array(data)).digest('hex') : new TextDecoder().decode(data);
        }
        createGain() {
          const automation = [];
          return {automation, connect() {}, disconnect() {}, gain: {
            setValueAtTime: (value, time) => automation.push(['set', value, time]),
            linearRampToValueAtTime: (value, time) => automation.push(['ramp', value, time])
          }};
        }
        createBufferSource() {
          return {playbackRate: {value: 1}, connect(voice) { this.voice = voice; }, disconnect() {},
            start() { played.push(this); }, stop(time) { this.stopTime = time; }};
        }
      }
    }
  });
  const cues = JSON.stringify(Object.fromEntries(['wake', 'absorb', 'done', 'tap'].map(name =>
    [name, 'data:audio/wav;base64,' + Buffer.from(name).toString('base64')])));
  vm.runInContext(read('room-packs.js') + `\nconst cueData = ${cues};
    async function fallbackCueBytes(slot) {
      return Uint8Array.from(atob(cueData[slot].split(',')[1]), char => char.charCodeAt(0)).buffer;
    }\n` +
    appRange('const cueBuffers =', '// --- rrweb') +
    appRange('function addThreadMessage(', 'function answerBrandQuestion(') +
    appRange('async function addBrandFiles(', 'async function intakeFiles(') +
    appRange('async function reviewCopyFile(', 'function editCopyDraft(') +
    appRange('async function addTaskSource(', '\n}\n') + '\n}', sandbox);
  const run = async script => {
    const result = await vm.runInContext(script, sandbox);
    await new Promise(resolve => setTimeout(resolve, script.startsWith('add') || script.startsWith('review') ? 130 : 5));
    return result;
  };
  run(`window.setPocketRoomSound(validRoomSound(
    {reply: "alan-reply-v1.wav", file_drop: "alan-file-drop-v1.wav"}, "alan"))`);
  return {run, fetched, played, spoken, motion, heard: () => played.map(source => source.buffer)};
}

test('taps and bot replies use the reply cue; file intake uses the file-drop cue', async () => {
  const {run, played, heard, spoken, motion} = harness();
  await run('playCue("tap")');
  await run('addThreadMessage("personal", "user", "Hi")');
  await run('addThreadMessage("personal", "bot", "Old reply", false)');
  await run('addThreadMessage("personal", "bot", "Hello")');
  await run('addBrandFiles("personal", [{name: "notes.txt"}])');
  await run('reviewCopyFile({isConnected: true}, {name: "draft.txt", size: 4, text: async () => "copy"})');
  await run('addTaskSource({closest: () => ({}), isConnected: true}, {name: "a.txt", size: 4, text: async () => "a: b"})');
  assert.deepEqual(heard(), ['alan-reply-v1.wav', 'alan-reply-v1.wav', 'alan-file-drop-v1.wav',
    'alan-file-drop-v1.wav', 'alan-file-drop-v1.wav']);
  assert(played.every(source => source.playbackRate.value === 1), 'room cues keep their tuning');
  assert.deepEqual(spoken, ['Hello']);
  assert.deepEqual(motion, [['reply', 'Hello', 'alan-reply-v1.wav'],
    ...Array.from({length: 3}, () => ['drop', undefined, 'alan-file-drop-v1.wav'])]);
  await run('playCue("tap", null)');
  assert.equal(heard().at(-1), 'tap');
});

test('Sound off fades kit cues out over 12 ms and blocks new ones', async () => {
  const {run, played, fetched, motion} = harness();
  await run('playCue("tap")');
  await run('addBrandFiles("personal", [{}])');
  await run('toggleMute()');
  for (const source of played) {
    assert.equal(source.stopTime, 2.012);
    assert.deepEqual(source.voice.automation, [['set', 1, 2], ['ramp', 0, 2.012]]);
  }
  await run('playCue("tap")');
  await run('addThreadMessage("personal", "bot", "Quiet")');
  await run('addBrandFiles("personal", [{}])');
  assert.equal(played.length, 2);
  assert.equal(fetched.length, 2);
  assert.deepEqual(motion.slice(-2).map(([kind]) => kind), ['reply', 'drop']);
  await run('toggleMute()');
  assert.equal(played.at(-1).buffer, 'alan-reply-v1.wav');
});

test('offline rooms fall back to the built-in cue for each action', async () => {
  const {run, heard, motion} = harness({offline: true});
  await run('playCue("tap")');
  await run('addThreadMessage("personal", "bot", "Hello")');
  await run('addBrandFiles("personal", [{}])');
  assert.deepEqual(heard(), ['tap', 'done', 'absorb']);
  assert.deepEqual(motion, [['reply', 'Hello', 'done'], ['drop', undefined, 'absorb']]);
});
