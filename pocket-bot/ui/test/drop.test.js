const assert = require('node:assert/strict');
const test = require('node:test');
const {extractBrand, applyMemory, remember, webOffers, webRun} = require('../drop.js');

const file = (name, body = '') => ({name, size: body.length, text: async () => body});

test('brand facts are captured silently from dropped text', () => {
  assert.deepEqual(extractBrand('Colors: #ff5500 and #123\n- **Font:** Inter, Lora\nTone of voice: warm, plain\nLogo: two dots\nNever say: guaranteed; #1\nOrder #4521'), [
    {kind: 'color', value: '#FF5500'}, {kind: 'color', value: '#123'},
    {kind: 'font', value: 'Inter'}, {kind: 'font', value: 'Lora'},
    {kind: 'tone', value: 'warm, plain'}, {kind: 'asset', value: 'two dots'},
    {kind: 'banned', value: 'guaranteed'}, {kind: 'banned', value: '#1'}
  ]);
  assert.deepEqual(extractBrand('', 'Acme-logo.png'), [{kind: 'asset', value: 'Acme-logo.png'}]);
  assert.deepEqual(extractBrand('We avoid traffic on Fridays'), []);
});

test('remembered facts apply to later deliverables without overriding their sources', async () => {
  const saved = new Map();
  global.localStorage = {getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value)};
  global.window = {pocketBridge: {available: false}};
  await remember([{kind: 'banned', value: 'Guaranteed'}, {kind: 'tone', value: 'warm'}]);
  await remember([{kind: 'banned', value: 'guaranteed'}]);
  const locks = {colors: [], visual: [], banned: []};
  const fields = new Map();
  applyMemory(fields, locks);
  assert.equal(locks.banned.length, 1);
  assert.deepEqual(fields.get('tone'), ['warm']);
  const own = new Map([['voice', ['formal']]]);
  applyMemory(own, locks);
  assert.equal(own.has('tone'), false);
  delete global.window;
  delete global.localStorage;
});

test('phone and browser drops offer three jobs that only prepare text', async () => {
  const files = [file('note.txt', ' Friday drop '), file('=cmd.png', 'x')];
  assert.deepEqual(webOffers(files).map(offer => offer.action), ['text', 'list', 'sort']);
  assert.deepEqual(webOffers([files[1]]).map(offer => offer.action), ['list', 'sort']);
  assert.equal((await webRun(files, 'text')).copy, 'Friday drop');
  assert.match((await webRun(files, 'list')).copy, /"'=cmd\.png",1/);
  assert.match((await webRun(files, 'sort')).copy, /note\.txt → Documents\/note\.txt/);
});

test('watched arrivals never enter an open Brand Book or brand memory by themselves', () => {
  const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', name), 'utf8');
  assert.match(read('native.js'), /onWatched\(async paths => \{\s*if \([^)]*\) await pocketDrop\.offerPaths\(paths, true\);\s*\}\)/);
  assert.match(read('drop.js'), /if \(!watched\) await capture\(\);/);
  assert.match(read('../src-tauri/src/commands.rs'), /"pocket-bot-watched"/);
});

test('phone picks go through Brand Book intake when a book is open', () => {
  const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', name), 'utf8');
  assert.match(read('drop.js'), /if \(files\.length\) receiveChatDrop\(\{pocketFiles: files/);
  assert.match(read('index.html'), /!bookOpen\) return window\.pocketDrop\.offerFiles/);
  assert.match(read('drop.js'), /pocketPwa\?\.saveFiles\?\.\(files\)/);
});

test('every drop card string is translated for pt-PT, pt-BR, es-ES, en-US and every other locale', () => {
  const vm = require('node:vm');
  const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', name), 'utf8');
  const html = read('index.html');
  const app = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const sandbox = vm.createContext({});
  vm.runInContext(app.slice(app.indexOf('const workspaceKeys'), app.indexOf('function briefProgress')), sandbox);
  const keys = vm.runInContext('dropKeys', sandbox);
  const source = read('drop.js') + html + read('../crates/pocket-bot-bridge/src/jobs.rs');
  for (const key of keys) assert(source.includes(key), key);
  for (const [, key] of read('drop.js').matchAll(/(?:button\(|ui\(|say\(element, |label: |title: )'([^']+)'/g))
    assert(keys.includes(key) || key.endsWith('talk.'), key);
  for (const [, key] of read('../crates/pocket-bot-bridge/src/jobs.rs').split('#[cfg(test)]')[0]
    .matchAll(/(?:label: |\(|^\s+)"([A-Z][a-z][^"{]*(?:\{n\})?)",/gm)) assert(keys.includes(key), key);
  const locales = [...html.match(/<select id="langSelect"[\s\S]*?<\/select>/)[0].matchAll(/value="([^"]+)"/g)].map(match => match[1]);
  for (const locale of locales.filter(locale => !locale.startsWith('en'))) {
    const same = keys.filter(key => vm.runInContext(`curLang = ${JSON.stringify(locale)}; ui(${JSON.stringify(key)})`, sandbox) === key);
    assert.deepEqual([...same].filter(key => !(key === 'Bytes' && locale === 'fr')), [], locale);
  }
  const detect = tag => vm.runInContext(`Object.hasOwn(workspaceStrings, ${JSON.stringify(tag)}) ? ${JSON.stringify(tag)} : ${JSON.stringify(tag.split('-')[0])}`, sandbox);
  assert.deepEqual(['pt-PT', 'pt-BR', 'es-ES', 'en-US'].map(detect), ['pt-PT', 'pt', 'es', 'en']);
});
