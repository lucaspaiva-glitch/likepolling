const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('index.html');
const removedVoice = /spokenVoice|spokenStop|micBtn|voiceStatus|Voice demo|voiceReview|confirmVoiceReview|Use transcript|voiceTranscript|toggleBornVoice|cancelListening|data-voice-toggle|data-listening|SpeechRecognition|speechSynthesis|MediaRecorder|getUserMedia|tts_(?:status|set_enabled|speak|stop)|Click me to talk/i;

test('the Pocket Bot app source, scripts and styles contain no voice controls or runtime', () => {
  const linkedAssets = [...html.matchAll(/(?:<script src|<link rel="stylesheet" href)="([^"?]+)(?:\?[^"]*)?"/g)]
    .map(([, file]) => file).filter(file => !file.startsWith('/'));
  assert(linkedAssets.includes('partners.js'));
  assert(linkedAssets.includes('pwa.css'));
  assert.doesNotMatch(html, removedVoice);
  for (const file of linkedAssets) assert.doesNotMatch(read(file), removedVoice, file);
});

test('no speech model or recorder ships with the app', () => {
  assert.doesNotMatch(read('tauri-bridge.js') + read('native.js'), /voice_(start|stop|prepare)/);
  assert.doesNotMatch(read('../src-tauri/Cargo.toml') + read('../Cargo.toml'), /pocket-bot-voice|whisper/);
});

test('no app source or locale tells users to use the removed mic', () => {
  const microphone = /\b(?:mic|microphones?|microfone|micrófono|microfono|mikrofon)\b|микрофон|мікрофон|麦克风|麥克風|マイク|마이크|माइक|माइक्रोफ़ोन|\b(?:utiliser|touchez|maintiens|appuyez sur) (?:le )?micro\b/iu;
  const sourceFiles = readdirSync(path.join(__dirname, '..'), {recursive: true})
    .filter(file => !file.startsWith('test' + path.sep) && /\.(?:html|js|css|json|webmanifest)$/.test(file));
  for (const file of sourceFiles) assert.doesNotMatch(read(file), microphone, file);
});

test('no dictation or transcript review labels remain in any app locale', () => {
  const appScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const from = appScript.indexOf('const workspaceKeys'), to = appScript.indexOf('function briefProgress');
  assert(from >= 0 && to > from);
  const sandbox = vm.createContext({});
  vm.runInContext(appScript.slice(from, to), sandbox);
  const translated = vm.runInContext('workspaceLocales', sandbox);
  const options = [...html.match(/<select id="langSelect"[\s\S]*?<\/select>/)[0].matchAll(/value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(Object.keys(translated).sort(), options.sort());
  for (const [locale, labels] of Object.entries(translated)) {
    for (const [key, value] of Object.entries(labels)) {
      assert.notEqual(key, 'undefined', locale);
      assert.doesNotMatch(key + ' ' + value, /Spoken voice|Voice demo|dictat|transcript|hands-free|\bMic\b|cancel listening|start voice|stop and review/i, locale);
    }
  }
});

test('thinking motion stays on the edition figure and honors reduced motion', () => {
  const css = read('native.css');
  const motion = css.match(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n}/)[1];
  assert.match(motion, /\.worker-eyes > span::after\s*\{\s*animation: workerBlink/);
  assert.match(motion, /\[data-thinking\][^\n]+\.worker-eyes > span::before\s*\{\s*animation: workerScan/);
  assert.match(motion, /\.worker-figure\s*\{\s*animation: workerHover/);
  assert.doesNotMatch(css.replace(motion, ''), /animation:\s*worker(?:Blink|Scan|Hover)/);
  assert.doesNotMatch(css, /\.worker-eyes::after/);
  assert.equal([...html.matchAll(/class="worker-eyes"/g)].length, 2);
});
