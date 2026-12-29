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

test('browser drops prioritize contextual actions and keep the generic fallbacks', async () => {
  const files = [file('note.txt', ' Friday drop '), file('=cmd.png', 'x')];
  assert.deepEqual(webOffers(files).map(offer => offer.action), ['asset_prep', 'brand_fix', 'deliverables']);
  assert.deepEqual(webOffers([files[1]]).map(offer => offer.action), ['asset_prep', 'deliverables', 'list']);
  assert.deepEqual(webOffers([files[0]]).map(offer => offer.action), ['brand_fix', 'deliverables', 'text']);
  assert.equal((await webRun(files, 'text')).copy, 'Friday drop');
  assert.match((await webRun(files, 'list')).copy, /"'=cmd\.png",1/);
  assert.match((await webRun(files, 'sort')).copy, /note\.txt → Documents\/note\.txt/);
});

test('browser drops offer useful Step 2 jobs and apply Brand Memory to the copied text', async () => {
  const saved = new Map();
  global.localStorage = {getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value)};
  global.window = {pocketBridge: {available: false}};
  try {
    await remember([{kind: 'color', value: '#123456'}, {kind: 'font', value: 'Inter'},
      {kind: 'tone', value: 'friendly'}, {kind: 'asset', value: 'Sun logo'},
      {kind: 'banned', value: 'guaranteed results'}]);
    const draft = file('launch.md', 'Guaranteed RESULTS on Friday');
    const json = file('story.json', '{"post":"Guaranteed\\u0020results today","value":9007199254740993,"Guaranteed results":true}');
    const untouched = file('untouched.json', '  { "id": 9007199254740993123456789, "escaped":"\\u0041" }\n');
    const photo = file('Lisboa-sunset.webp');
    const csv = file('ads.csv', 'Date,Description,Amount,Currency');
    const files = [draft, json, photo, csv];
    assert.deepEqual(webOffers(files).map(offer => offer.action),
      ['asset_prep', 'money_clean', 'brand_fix']);
    assert.deepEqual(webOffers([file('blank.csv')]).map(offer => offer.action), ['deliverables', 'list', 'sort']);
    const assets = await webRun(files, 'asset_prep');
    assert.equal(assets.count, 1);
    for (const line of ['caption-and-hooks.txt', 'A closer look at Lisboa sunset.', '1280 × 720', '1080 × 1920', '1080 × 1080', '512 × 512', 'Tone: friendly']) assert.ok(assets.copy.includes(line), line);
    const fix = await webRun(files, 'brand_fix');
    assert.equal(fix.count, 2);
    assert.match(fix.copy, /launch\.md\non Friday\nRemoved wording\n− “Guaranteed RESULTS” × 1/);
    assert.ok(fix.copy.includes('{"post":" today","value":9007199254740993,"Guaranteed results":true}'));
    assert.ok((await webRun([untouched], 'brand_fix')).copy.includes('untouched.json\n' + await untouched.text() + '\nNo saved claims matched.'));
    assert.match(fix.copy, /Locked assets: Sun logo/);
    const punctuation = await webRun([
      file('hours.txt', '... Keep this line.\r\n  Guaranteed results. Open on Friday!\r\nGuaranteed results.\r\nGuaranteed results .5 is the rate.'),
      file('hours.json', '{"post":"Guaranteed results. Open on Friday.","number":".5"}')
    ], 'brand_fix');
    assert.ok(punctuation.copy.includes('... Keep this line.\r\n  Open on Friday!\r\n\r\n .5 is the rate.'));
    assert.ok(punctuation.copy.includes('{"post":"Open on Friday.","number":".5"}'));
    assert.match(punctuation.copy, /− “Guaranteed results” × 3/);
    const pack = await webRun(files, 'deliverables');
    assert.equal(pack.count, 4);
    for (const line of ['PDF · XLSX · PPTX · DOCX · PNG', 'Colors: #123456', 'Fonts: Inter', 'on Friday']) assert.ok(pack.copy.includes(line), line);
    assert.doesNotMatch(pack.copy, /guaranteed results/i);
  } finally {
    await remember([]);
    delete global.window;
    delete global.localStorage;
    await remember([]);
  }
});

test('browser statement cleaning parses quoted and decimal-comma CSV, stays local, and groups currencies and use', async () => {
  const statement = file('bank.csv', [
    'Date;Description;Amount;Currency;Category;Reference',
    '2026-12-01;"Sale; campaign";"200,00";EUR;Business;r1',
    '2026-12-01;"Sale; campaign";"200,00";EUR;Business;r1',
    '2026-12-08;Ads;-10,00;EUR;Business;c1',
    '2026-12-08;Ads;-10,00;EUR;Business;c2',
    '2026-12-09;"Retail ""shop""";-100,00;EUR;Personal;c3',
    '2026-12-10;Sale;30,00;USD;Business;r2',
    '2026-12-10;Bank;-25,00;;;c4'
  ].join('\r\n'));
  const result = await webRun([statement], 'money_clean');
  assert.equal(result.count, 1);
  assert.match(result.copy, /Duplicates removed: 1\nBusiness · EUR\nRevenue: 200\.00 · Expenses: 20\.00 · Net: 180\.00\nMargin: 90% · Break-even revenue: 20\.00/);
  assert.match(result.copy, /Personal · EUR\nRevenue: 0\.00 · Expenses: 100\.00/);
  assert.match(result.copy, /Business · USD\nRevenue: 30\.00/);
  assert.match(result.copy, /Sale; campaign/);
  assert.equal(result.copy.match(/Possible duplicate charge/g).length, 2);
  assert.match(result.copy, /Retail "shop" · -100\.00 EUR · Personal · Unusually large charge/);
  assert.match(result.copy, /Bank · -25\.00 — · Needs review · Unknown currency; excluded from totals/);
});

test('browser statements keep refund credits positive and count processing fees once', async () => {
  const bank = file('bank.csv', 'Date,Description,Debit,Credit,Currency,Category,Type\n2026-12-01,Refund,,10,EUR,Business,Refund');
  const shop = file('shop.csv', 'Date,Description,Amount,Currency,Category,Processing Fee\n2026-12-01,Sale,90,EUR,Business,3');
  const net = file('net.csv', 'Date,Description,Net,Currency,Category,Fee\n2026-12-02,Sale,50,EUR,Business,4');
  const result = await webRun([bank, shop, net, shop], 'money_clean');
  assert.match(result.copy, /Duplicates removed: 1\nBusiness · EUR\nRevenue: 150\.00 · Expenses: 3\.00 · Net: 147\.00\nMargin: 98% · Break-even revenue: 3\.00/);
  assert.match(result.copy, /Refund · 10\.00 EUR/);
  const badFee = file('fee.csv', 'Date,Description,Amount,Fee\n2026-12-01,Sale,100,bad');
  await assert.rejects(webRun([badFee], 'money_clean'));
});

test('browser drop jobs do not return empty or fabricated results for missing, malformed, or unsupported inputs', async () => {
  assert.deepEqual(webOffers([]), []);
  for (const action of ['asset_prep', 'money_clean', 'brand_fix', 'deliverables']) await assert.rejects(webRun([], action));
  await assert.rejects(webRun([file('launch.json', '{bad json')], 'brand_fix'));
  await assert.rejects(webRun([file('blank.txt', '    ')], 'brand_fix'));
  await assert.rejects(webRun([file('statement.csv', 'Date,Description,Amount\n2026-12-10,Shop,not-money')], 'money_clean'));
  await assert.rejects(webRun([file('note.txt', 'text')], 'asset_prep'));
  await assert.rejects(webRun([file('note.txt', 'text')], 'unknown'));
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

test('browser audio drops offer two populated plans and skip protected audio', async () => {
  const files = [file('Master.wav', 'fake audio'), file('Cover.png', 'fake picture')];
  assert.deepEqual(webOffers(files).map(offer => offer.action), ['ucs_organize', 'release_pack', 'asset_prep']);
  const protectedFile = {...file('private.wav', 'audio'), webkitRelativePath: 'Project/Samples/private.wav'};
  for (const [action, expected] of [['ucs_organize', /CatID_FXName_Pack\.ext/], ['release_pack', /−14 LUFS.*3000 × 3000/]]) {
    const result = await webRun([...files, protectedFile], action);
    assert.match(result.copy, expected);
    assert.match(result.copy, /Master.wav/);
    assert.doesNotMatch(result.copy, /private.wav/);
    assert.equal(result.count, 1);
    await assert.rejects(webRun([protectedFile], action));
  }
  assert.deepEqual(webOffers([]), []);
  assert.ok(webOffers([protectedFile]).every(offer => !['ucs_organize', 'release_pack'].includes(offer.action)));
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
  const copy = code => Array.from(vm.runInContext(`curLang = ${JSON.stringify(code)}; stepTwoKeys.map(ui)`, sandbox));
  const english = copy('en');
  assert.deepEqual(english.slice(0, 8), ['Prep images', 'Prepared assets: {n}', 'Clean statements',
    'Statement exports: {n}', 'Fix brand copy', 'Brand-safe files: {n}', 'Export pack', 'Finished files: {n}']);
  for (const locale of locales.filter(locale => !locale.startsWith('en'))) {
    const strings = copy(locale);
    const translated = vm.runInContext(`stepTwoKeys.every(key => Object.hasOwn(workspaceLocales[${JSON.stringify(locale)}], key))`, sandbox);
    assert.equal(translated, true, locale);
    for (const [i, value] of strings.entries()) {
      if (i < 8) assert.notEqual(value, english[i], `${locale}: ${english[i]}`);
      assert.ok(value, `${locale}: ${english[i]}`);
      assert.deepEqual(value.match(/\{\w+\}/g), english[i].match(/\{\w+\}/g), `${locale}: ${value}`);
    }
  }
  assert.equal(copy(detect('pt-PT'))[7], 'Ficheiros finalizados: {n}');
  assert.equal(copy(detect('pt-BR'))[7], 'Arquivos finalizados: {n}');
  assert.equal(copy(detect('es-ES'))[7], 'Archivos terminados: {n}');
  for (const locale of ['pt-PT', 'pt-BR', 'es-ES']) {
    const strings = copy(detect(locale));
    for (const key of ['A closer look at {name}.', 'In focus: {name}.']) {
      const translated = strings[english.indexOf(key)];
      assert.notEqual(translated, key, locale);
      assert.ok(translated.includes('{name}'), locale);
    }
  }
});
