const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { activate, createStore, stableDeviceId, hasUnlock, unlockedEdition, editions, manifestPath } = require('../pocket-bot/ui/pwa');
const { headers, redirects, rewrites } = require('../vercel.json');

const read = path => readFileSync(join(__dirname, '..', path), 'utf8');
const ui = read('pocket-bot/ui/index.html');
const deviceId = '1a2b3c4d-1234-4abc-8def-0123456789ab';
const generated = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

test('file intake keeps the picker selection after the live list is cleared, even if local storage fails', async () => {
  const file = new File(['notes'], 'notes.txt', {type: 'text/plain'});
  for (const fails of [false, true]) {
    const liveFiles = [file];
    const draft = {items: []};
    const notice = {};
    const intakeFiles = vm.runInNewContext(
      '(' + ui.slice(ui.indexOf('async function intakeFiles(')).split('\n}')[0] + '\n})', {
        window: {pocketPwa: {saveFiles: async files => {
          assert.equal(files[0], file);
          await Promise.resolve();
          if (fails) throw Error('write failed');
        }}},
        document: {getElementById: () => notice},
        getBrandDraft: () => draft,
        storeBrandFiles: (target, files) => { target.items.push(...files); },
        personalBook: () => false,
      });
    const intake = intakeFiles('personal', liveFiles);
    liveFiles.length = 0;
    assert.deepEqual(Array.from(await intake), ['personal']);
    assert.deepEqual(draft.items, [file]);
    assert.equal(notice.hidden, !fails);
    assert.deepEqual(Array.from(await intakeFiles('personal')), []);
  }
});

test('both routes serve the shared workspace and scope a JavaScript service worker', () => {
  for (const route of ['/pocket-bot/app', '/pocket-bot/ios']) {
    assert.equal(rewrites.find(rewrite => rewrite.source === route).destination, '/pocket-bot/ui/index.html');
    assert.ok(read('scripts/dev-server.js').includes(route));
  }
  const worker = headers.find(route => route.source === '/pocket-bot-sw.js').headers;
  assert.ok(worker.some(header => header.key === 'Service-Worker-Allowed' && header.value === '/pocket-bot/'));
  assert.ok(worker.some(header => header.key === 'Content-Type' && header.value.startsWith('text/javascript')));
  assert.ok(worker.some(header => header.key === 'Cache-Control' && header.value === 'no-cache, no-store, must-revalidate'));
  for (const source of ['/pocket-bot/:entry(app|ios)', '/pocket-bot/pwa.js', '/pocket-bot/ui/pwa.js']) {
    const routeHeaders = headers.find(route => route.source === source).headers;
    assert.ok(routeHeaders.some(header => header.key === 'Cache-Control' && header.value === 'no-cache, no-store, must-revalidate'), source);
  }
  assert.ok(redirects.some(rule => rule.source === '/pocket-bot/app/' && rule.destination === '/pocket-bot/app'));
  assert.ok(headers.some(route => route.headers.some(header => header.key === 'X-Robots-Tag' && header.value === 'noindex, nofollow')));
  assert.match(ui, /id="licenseKey" type="text"[^>]*autocapitalize="characters"/);
  assert.match(ui, /id="pwaLicenseNote" hidden/);
  assert.match(ui, /id="pwaEditionLabel"/);
  assert.match(ui, /id="dropFiles" type="file" multiple hidden/);
});

test('the activation shell leaves PDF and fallback audio payloads out of the initial document', () => {
  assert.ok(Buffer.byteLength(ui) < 400_000);
  assert.doesNotMatch(ui, /application\/octet-stream|pdf-standard-fonts|data:audio\/wav;base64/);
  assert.doesNotMatch(ui, /(?:src|href)="(?:\.\/)?(?:pdf-(?:library|worker|fonts)|fallback-cues)\.js"/);
  for (const file of ['pdf-library.js', 'pdf-worker.js', 'pdf-fonts.js', 'pdf-license.txt', 'fallback-cues.js']) {
    assert.ok(existsSync(join(__dirname, '../pocket-bot/ui', file)), file);
    assert.ok(read('pocket-bot/scripts/build-edition.mjs').includes("'" + file + "'"), file);
  }
});

test('the five editions have separate Home Screen metadata, matching studio colors and native icons', () => {
  assert.deepEqual(editions, ['lucas', 'walt', 'arnold', 'alan', 'carlos']);
  const preview = read('pocket-bot/ui/preview-editions.js');
  const themes = new Set();
  for (const id of editions) {
    const manifest = JSON.parse(read(manifestPath(id).slice(1)));
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.scope, '/pocket-bot/');
    assert.equal(manifest.start_url, '/pocket-bot/app?bot=' + id);
    assert.equal(manifest.id, manifest.start_url);
    assert.ok(preview.includes(`["${id}","${manifest.short_name}","${manifest.theme_color}"`));
    assert.equal(manifest.icons[0].src, `/assets/pocket-bot/app-icons/${id}.png`);
    assert.equal(manifest.icons[0].sizes, '512x512');
    assert.ok(existsSync(join(__dirname, '../pocket-bot/editions', id, 'icon.png')));
    themes.add(manifest.theme_color);
  }
  assert.equal(themes.size, editions.length);
});

test('the service worker precaches both app entries, all room plates, figures, brain, manifests and sound kits but not activation', async () => {
  const handlers = new Map();
  let precache;
  let work;
  let fetchImpl = async () => new Response('fresh shell', {status: 200});
  const worker = vm.createContext({
    URL,
    Response,
    caches: {open: async () => ({addAll: async entries => { precache = Array.from(entries); }, match: async () => new Response('offline shell'), put: async () => {}})},
    self: {addEventListener: (type, fn) => handlers.set(type, fn), skipWaiting() {}, location: {origin: 'https://example.com'}},
    fetch: (...args) => fetchImpl(...args),
  });
  vm.runInContext(read('pocket-bot-sw.js'), worker);
  handlers.get('install')({waitUntil: task => { work = task; }});
  await work;
  for (const path of ['/pocket-bot/app', '/pocket-bot/ios', '/pocket-bot/offline-brain.js', '/pocket-bot/living-office.css', '/pocket-bot/native.css']) {
    assert.ok(precache.includes(path), path);
  }
  assert.ok(precache.includes('/pocket-bot/rooms/lucas-film-edge.webp'));
  for (const file of ['pdf-library.js', 'pdf-worker.js', 'pdf-fonts.js', 'fallback-cues.js']) {
    assert.ok(!precache.includes('/pocket-bot/' + file), file);
  }
  for (const id of editions) {
    for (const path of [
      manifestPath(id), `/assets/pocket-bot/app-icons/${id}.png`,
      `/pocket-bot/rooms/${id}-room-plate.webp`, `/pocket-bot/rooms/${id}-hardware.webp`, `/pocket-bot/figures/${id}-body.webp`,
      ...['entry', 'reply', 'file-drop'].map(sound => `/assets/pocket-bot/room-packs/v1/${id}-${sound}-v1.wav`),
    ]) assert.ok(precache.includes(path), path);
  }
  assert.ok(precache.every(path => !path.startsWith('/api/')));
  handlers.get('fetch')({
    request: {method: 'GET', mode: 'navigate', url: 'https://example.com/pocket-bot/ios?bot=alan'},
    respondWith: task => { work = task; },
  });
  assert.equal(await (await work).text(), 'fresh shell');
  fetchImpl = async () => { throw new Error('offline'); };
  handlers.get('fetch')({
    request: {method: 'GET', mode: 'navigate', url: 'https://example.com/pocket-bot/ios?bot=alan'},
    respondWith: task => { work = task; },
  });
  assert.equal(await (await work).text(), 'offline shell');
  handlers.get('fetch')({
    request: {method: 'GET', url: 'https://example.com/pocket-bot/pwa.js'},
    respondWith: task => { work = task; },
  });
  assert.equal(await (await work).text(), 'offline shell');
  handlers.get('fetch')({
    request: {method: 'POST', url: 'https://example.com/api/v1/pocket-bot/activate'},
    respondWith: assert.fail,
  });
});

test('device identity prioritizes stored IndexedDB identity and falls back to a persistent local copy', async () => {
  const storage = new Map();
  const local = () => ({setItem: (k, v) => storage.set(k, v), getItem: k => storage.get(k)});
  const failing = {getOrCreateDevice: async () => { throw Error('IndexedDB unavailable'); }};
  assert.equal(await stableDeviceId(failing, local, () => generated), generated);
  assert.equal(await stableDeviceId(failing, local, assert.fail), generated);
  const indexed = {getOrCreateDevice: async candidate => {
    assert.equal(candidate, generated);
    return deviceId;
  }};
  assert.equal(await stableDeviceId(indexed, local, assert.fail), deviceId);
  assert.equal(await stableDeviceId(failing, local, assert.fail), deviceId);
});

test('successful activation persists only an edition receipt, which is read offline without the key', async () => {
  const receipts = new Map();
  const store = {get: async id => receipts.get(id), saveUnlock: async edition => receipts.set('unlock:' + edition, {edition})};
  const fetchImpl = async (url, options) => {
    assert.equal(url, '/api/v1/pocket-bot/activate');
    assert.equal(options.method, 'POST');
    assert.equal(options.cache, 'no-store');
    assert.deepEqual(JSON.parse(options.body), {license_key: 'test-key', edition: 'alan', platform: 'ios_pwa', device_id: deviceId});
    return Response.json({ok: true, edition: 'alan', platform: 'ios_pwa'});
  };
  assert.equal(await hasUnlock(store, 'alan'), false);
  assert.equal(await activate(store, fetchImpl, {key: ' test-key ', edition: 'alan', deviceId}), null);
  assert.equal(await hasUnlock({get: store.get}, 'alan'), true);
  assert.equal(await hasUnlock(store, 'walt'), false);
  assert.deepEqual(Array.from(receipts.values()), [{edition: 'alan'}]);
});

test('relaunch prefers an unlocked requested edition, then the last edition with an offline receipt', async () => {
  const saved = new Map([['last-edition', 'alan'], ['unlock:alan', {edition: 'alan'}], ['unlock:lucas', {edition: 'lucas'}]]);
  const store = {get: async key => saved.get(key)};
  assert.equal(await unlockedEdition(store, 'lucas', 'lucas'), 'lucas');
  assert.equal(await unlockedEdition(store, 'walt', 'walt'), 'alan');
  assert.equal(await unlockedEdition(store, null, 'lucas'), 'alan');
  saved.delete('unlock:alan');
  assert.equal(await unlockedEdition(store, 'walt', 'walt'), undefined);
  assert.equal(await unlockedEdition(store, 'unknown', 'lucas'), 'lucas');
  saved.clear();
  assert.equal(await unlockedEdition(store, null, 'lucas'), undefined);
});

test('a numbered receipt persists in localStorage when IndexedDB is unavailable and reloads offline', async () => {
  const values = new Map();
  const local = () => ({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  });
  const response = copy_number => async () => Response.json({ok: true, edition: 'alan', platform: 'ios_pwa', copy_number});
  const input = {key: 'test-key', edition: 'alan', deviceId};
  const store = createStore(undefined, local);
  assert.equal(await hasUnlock(store, 'alan'), false);
  assert.equal(await activate(store, response(0), input), 'offline');
  assert.equal(values.size, 0);
  assert.equal(await activate(store, response(1), input), null);
  const reopened = createStore(undefined, local);
  assert.equal(await unlockedEdition(reopened, null, 'lucas'), 'alan');
  assert.deepEqual(await reopened.get('unlock:alan'), {edition: 'alan', copy_number: 1});
  assert(!JSON.stringify([...values]).includes('test-key'));
});

test('restoring a numbered receipt distinguishes an empty workspace from an unreadable one', async () => {
  for (const [workspace, readFails, fallback] of [
    [{saved: true}, false, false], [undefined, false, false], [undefined, true, false], [undefined, true, true],
  ]) {
    const elements = new Map();
    const classes = new Set(['pocket-locked']);
    const document = {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {replaceChildren() {}, toggleAttribute() {}, parentElement: {}});
        return elements.get(id);
      },
      head: {querySelector: () => ({})},
      documentElement: {style: {setProperty() {}}, classList: classes},
    };
    classes.remove = name => classes.delete(name);
    const card = {id: 'alan', edition: {window_title: 'Alan'}};
    const receipt = {edition: 'alan', copy_number: 1};
    const writes = [];
    const window = {
      document, navigator: {userAgent: '', platform: ''},
      location: new URL('https://example.com/pocket-bot/app?bot=alan'),
      matchMedia: () => ({matches: false}),
      localStorage: {getItem: key => key === 'pocket-bot-pwa:unlock:alan' ? JSON.stringify(receipt) : null},
      pocketOffice: {renderEditionStamp() {}},
      indexedDB: fallback ? undefined : {open() {
        const request = {result: {transaction() {
          const tx = {objectStore: () => ({
            get(key) {
              const read = {result: key === 'unlock:alan' ? receipt : workspace};
              queueMicrotask(() => {
                if (key === 'workspace:alan' && readFails) {
                  tx.error = Error('read failed');
                  tx.onabort();
                } else {
                  read.onsuccess();
                  tx.oncomplete();
                }
              });
              return read;
            },
            put(value, key) {
              writes.push([key, value]);
              queueMicrotask(() => tx.oncomplete());
            },
          })};
          return tx;
        }}};
        queueMicrotask(() => request.onsuccess());
        return request;
      }},
    };
    const context = vm.createContext({
      window, document, URL, setTimeout, clearTimeout, Option: class {}, licenseError: '', localizeLicenseGate() {},
      previewEditions: [card],
    });
    vm.runInContext(read('pocket-bot/ui/pwa.js'), context);
    const calls = [];
    await window.pocketPwa.start((...args) => calls.push(args));
    assert.deepEqual(calls, [[card, workspace, 1]]);
    assert.equal(context.licenseError, '');
    assert.equal(classes.has('pocket-locked'), false);
    assert.equal(elements.get('licenseGate').hidden, true);
    const changed = {sound: {muted: true}};
    await window.pocketPwa.saveWorkspace(changed);
    assert.deepEqual(writes, readFails ? [] : [['workspace:alan', changed]]);
  }
});

test('the PWA key field and activation work across browser platforms, including with stalled storage', async () => {
  const key = 'ABCD1234-EF567890-ABCD1234-EF567890';
  for (const [userAgent, platform, maxTouchPoints, standalone, path, expected, stalled] of [
    ['iPhone Safari', 'iPhone', 5, false, '/ios', 'ios_pwa'],
    ['iPhone Safari', 'iPhone', 5, true, '/app', 'ios_pwa', true],
    ['Macintosh Safari', 'MacIntel', 5, false, '/app', 'ios_pwa'],
    ['Macintosh Safari', 'MacIntel', 0, false, '/ios', 'macos'],
    ['Chrome Android', 'Linux armv8l', 5, true, '/app', 'android'],
    ['Chrome Windows', 'Win32', 0, false, '/app', 'windows'],
  ]) {
    const elements = new Map();
    const document = {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {
          replaceChildren() {}, toggleAttribute(name, value) { this[name] = value; },
          hasAttribute(name) { return Boolean(this[name]); }, parentElement: {}, disabled: false,
        });
        return elements.get(id);
      },
      head: {querySelector: () => ({})},
      documentElement: {style: {setProperty() {}}, classList: {add() {}}},
    };
    const window = {
      document, navigator: {userAgent, platform, maxTouchPoints, standalone},
      pocketOffice: {renderEditionStamp() {}},
      location: new URL('https://example.com/pocket-bot' + path + '?bot=alan'),
      matchMedia: () => ({matches: false}),
      localStorage: {getItem: () => deviceId, setItem() {}},
      indexedDB: {open() {
        if (stalled) return {};
        const request = {result: {transaction(_store, mode) {
          const tx = {objectStore: () => ({get() {
            const read = {result: mode === 'readwrite' ? deviceId : undefined};
            queueMicrotask(() => { read.onsuccess(); tx.oncomplete(); });
            return read;
          }})};
          return tx;
        }}};
        queueMicrotask(() => request.onsuccess());
        return request;
      }},
      crypto: {randomUUID: assert.fail},
      fetch: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return Response.json({ok: false}, {status: 400});
      },
    };
    const requests = [];
    const change = {preventDefault() {}};
    const context = vm.createContext({
      window, document, URL, AbortSignal, Option: class {}, curLang: 'en',
      setTimeout: stalled ? queueMicrotask : setTimeout, clearTimeout,
      previewEditions: [{id: 'alan', edition: {window_title: 'Alan'}}],
    });
    vm.runInContext(read('pocket-bot/ui/license.js'), context);
    vm.runInContext(read('pocket-bot/ui/pwa.js'), context);
    const restored = window.pocketPwa.start(assert.fail);
    const keyField = elements.get('licenseKey');
    assert.equal(keyField.disabled, false);
    assert.ok(!keyField.readOnly);
    assert.equal(keyField.value ?? '', '');
    assert.equal(elements.get('licenseSubmit').disabled, false);
    assert.ok(!elements.get('pwaEdition').disabled);
    assert.equal(elements.get('pwaBrand').hidden, false);
    const note = elements.get('pwaLicenseNote');
    assert.match(note.textContent, /Gumroad receipt/);
    assert.equal(elements.get('pwaEditionLabel').textContent, 'Bot edition');
    for (const lang of ['pt', 'pt-PT', 'es', 'de', 'ru', 'uk', 'ko', 'ja', 'fr', 'zh', 'hi']) {
      const original = note.textContent;
      vm.runInContext(`curLang = '${lang}'; localizeLicenseGate()`, context);
      assert.notEqual(note.textContent, original, lang);
      assert.notEqual(elements.get('pwaEditionLabel').textContent, 'Bot edition', lang);
    }
    keyField.value = key;
    await elements.get('licenseForm').onsubmit(change);
    await restored;
    assert.deepEqual(requests, [{license_key: key, edition: 'alan', platform: expected, device_id: deviceId}]);
    assert.equal(vm.runInContext('licenseError', context), 'invalid');
    assert.ok(!keyField.readOnly);
    assert.equal(keyField.value, key);
  }
});

test('missing keys, ineligible platforms, device conflicts, offline status and storage errors do not unlock', async () => {
  const store = {saveUnlock: assert.fail};
  const data = {key: 'key', edition: 'alan', deviceId};
  assert.equal(await activate(store, assert.fail, {...data, key: ' '}), 'invalid');
  assert.equal(await activate(store, assert.fail, {...data, edition: 'other'}), 'invalid');
  for (const [status, error] of [[400, 'invalid'], [403, 'refunded'], [409, 'device_limit'], [503, 'not_configured']]) {
    assert.equal(await activate(store, async () => Response.json({ok: false}, {status}), data), error);
  }
  assert.equal(await activate(store, async () => { throw Error('offline'); }, data), 'offline');
  assert.equal(await activate(store, async () => Response.json({ok: true, edition: 'alan', platform: 'windows'}), data), 'offline');
  assert.equal(await activate({saveUnlock: () => { throw Error('storage'); }},
    async () => Response.json({ok: true, edition: 'alan', platform: 'ios_pwa'}), data), 'storage');
});
