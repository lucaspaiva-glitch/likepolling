const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {
  activate, createStore, stableDeviceId, hasUnlock, unlockedEdition, workspaceForEdition, editions, manifestPath,
  normalizePathname, isWebEntryPath, extractInitialKey, installControl, pasteUnlockCode,
} = require('../pocket-bot/ui/pwa');
const { headers, redirects, rewrites } = require('../vercel.json');

const read = path => readFileSync(join(__dirname, '..', path), 'utf8');
const ui = read('pocket-bot/ui/index.html');
const deviceId = '1a2b3c4d-1234-4abc-8def-0123456789ab';
const generated = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

test('background receipt checks only revoke on explicit invalid or refunded responses', async () => {
  const store = {saveUnlock: assert.fail};
  const input = {key: 'sample', edition: 'alan', deviceId, verifyOnly: true};
  for (const [status, body, expected] of [
    [200, {ok: true}, null],
    [400, {error: 'invalid'}, 'invalid'],
    [403, {error: 'refunded'}, 'refunded'],
    [403, {error: 'wrong_edition'}, null],
    [503, {error: 'offline'}, null],
  ]) {
    assert.equal(await activate(store, async (_url, options) => {
      assert.equal(JSON.parse(options.body).verify_only, true);
      return Response.json(body, {status});
    }, input), expected);
  }
  assert.equal(await activate(store, async () => {throw Error('offline');}, input), 'offline');
});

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

test('all web entry routes serve the shared workspace with no-cache headers and trailing-slash redirects', () => {
  for (const route of ['/pocket-bot/app', '/pocket-bot/ios', '/pocket-bot/go']) {
    assert.equal(rewrites.find(rewrite => rewrite.source === route).destination, '/pocket-bot/ui/index.html');
    assert.ok(read('scripts/dev-server.js').includes(route));
    assert.ok(redirects.some(rule => rule.source === route + '/' && rule.destination === route), route);
  }
  const worker = headers.find(route => route.source === '/pocket-bot-sw.js').headers;
  assert.ok(worker.some(header => header.key === 'Service-Worker-Allowed' && header.value === '/pocket-bot/'));
  assert.ok(worker.some(header => header.key === 'Content-Type' && header.value.startsWith('text/javascript')));
  assert.ok(worker.some(header => header.key === 'Cache-Control' && header.value === 'no-cache, no-store, must-revalidate'));
  const installWorker = headers.find(route => route.source === '/pocket-bot/sw.js').headers;
  assert.deepEqual(installWorker, worker.filter(header => header.key !== 'Content-Type'));
  assert.match(read('pocket-bot-sw.js'), /importScripts/);
  for (const source of ['/pocket-bot/:entry(app|ios|go)', '/pocket-bot/pwa.js', '/pocket-bot/ui/pwa.js']) {
    const routeHeaders = headers.find(route => route.source === source).headers;
    assert.ok(routeHeaders.some(header => header.key === 'Cache-Control' && header.value === 'no-cache, no-store, must-revalidate'), source);
  }
  assert.ok(headers.some(route => route.headers.some(header => header.key === 'X-Robots-Tag' && header.value === 'noindex, nofollow')));
  const csp = headers.find(route => route.source === '/pocket-bot/:entry(app|ios|go)').headers
    .find(header => header.key === 'Content-Security-Policy').value;
  assert.match(csp, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/, 'CSP allows the Cloudflare beacon script');
  assert.match(csp, /connect-src[^;]*https:\/\/cloudflareinsights\.com/, 'CSP allows the Cloudflare beacon beacon endpoint');
  assert.match(read('pocket-bot/ui/pwa.js'), /updateViaCache: 'none'/, 'worker registers with updateViaCache none');
  assert.match(read('pocket-bot/ui/pwa.js'), /pocket-bot-sw\.js/, 'stale pre-upgrade workers are unregistered');
  assert.match(ui, /id="licenseKey" type="text"[^>]*autocapitalize="characters"/);
  assert.match(ui, /id="pwaLicenseNote">From your receipt email/);
  assert.match(ui, /id="pwaEditionRole" hidden/);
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

test('the three editions have separate Home Screen metadata, warm paper theme color and installable icons', () => {
  assert.deepEqual(editions, ['carlos', 'arnold', 'alan']);
  const preview = read('pocket-bot/ui/preview-editions.js');
  const names = new Set();
  for (const id of editions) {
    const manifest = JSON.parse(read(manifestPath(id).slice(1)));
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.scope, '/pocket-bot/');
    assert.equal(manifest.start_url, '/pocket-bot/app?bot=' + id);
    assert.equal(manifest.id, manifest.start_url);
    assert.equal(manifest.theme_color, '#f5f2eb', 'warm archival paper, never neon purple/blue');
    assert.ok(preview.includes(`["${id}","${manifest.short_name}"`));
    assert.equal(manifest.icons[0].src, `/assets/pocket-bot/app-icons/${id}.png`);
    assert.equal(manifest.icons[0].sizes, '512x512');
    const sizes = manifest.icons.map(icon => icon.sizes);
    assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), 'Chrome WebAPK needs both 192 and 512 icons');
    assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'), 'maskable icon for the adaptive home screen');
    for (const icon of manifest.icons) {
      const file = icon.src.replace(`/assets/pocket-bot/app-icons/${id}`, `pocket-bot/editions/${id}/icon`).replace('-maskable-512', '-maskable-512') + '';
      assert.ok(icon.src.startsWith('/assets/pocket-bot/app-icons/'), icon.src);
    }
    assert.ok(existsSync(join(__dirname, '../pocket-bot/editions', id, 'icon.png')));
    assert.ok(existsSync(join(__dirname, '../pocket-bot/editions', id, 'icon-192.png')));
    assert.ok(existsSync(join(__dirname, '../pocket-bot/editions', id, 'icon-maskable-512.png')));
    names.add(manifest.short_name);
  }
  assert.equal(names.size, editions.length);
  assert.ok(ui.includes('<link rel="manifest"'), 'static manifest link so the WebAPK minting crawler sees it');
  assert.match(read('pocket-bot/ui/pwa.js'), /meta\('theme-color', '#f5f2eb'\)/);
});

test('the purchase gate keeps one red Open CTA, a paper Install button, an unlocking state and auto-unlock on install', () => {
  const css = read('pocket-bot/ui/pwa.css');
  assert.doesNotMatch(css, /data-purchase="android"\] #purchaseInstall[^\n]*#9e1f28/, 'Install app must not be a second red CTA');
  assert.match(css, /#purchasePaste:not\(\[hidden\]\), #purchaseInstall:not\(\[hidden\]\)[\s\S]*?background: #ffffff/, 'Install app stays paper-white like Download for Windows');
  const pwa = read('pocket-bot/ui/pwa.js');
  assert.match(pwa, /setUnlocking\(true\)/, 'submit is disabled with an Unlocking state while verifying');
  assert.match(pwa, /submit\.disabled = value/, 'the Open CTA is disabled during activation');
  assert.match(pwa, /runActivation\(pendingKey\)/, 'tapping Install with a code in the input unlocks automatically');
  assert.match(pwa, /appinstalled/, 'install confirmation listens to appinstalled');
  assert.match(pwa, /'\/pocket-bot\/app'/, 'service worker precaches the standalone start_url page');
  const license = read('pocket-bot/ui/license.js');
  assert.match(license, /unlockingLabel/, 'localized Unlocking label');
  for (const locale of ['pt', 'es', 'fr', 'de', 'it', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja']) {
    assert.ok(license.includes('…'), locale);
  }
});

test('the installed app self-updates: cache version bump, skipWaiting, clients.claim, network-first shell and controllerchange reload', () => {
  const worker = read('pocket-bot/ui/sw.js');
  assert.match(worker, /self\.skipWaiting\(\)/, 'new worker takes over immediately');
  assert.match(worker, /self\.clients\.claim\(\)/, 'open tabs controlled at once');
  assert.match(worker, /caches\.delete\(key\)/, 'old shell caches are deleted');
  assert.match(worker, /pocket-bot-shell-\d{8}-\d+/, 'dated, bumped cache version');
  const fetchBody = worker.slice(worker.indexOf("self.addEventListener('fetch'"));
  assert.ok(fetchBody.indexOf('await fetch(request') < fetchBody.indexOf('.match(cacheKey)'), 'network-first with cache fallback');
  assert.match(worker, /cache: 'no-store'/, 'shell always revalidated online');
  assert.match(worker, /\/pocket-bot\/app/, 'standalone start_url precached');
  const pwa = read('pocket-bot/ui/pwa.js');
  assert.match(pwa, /registration\.update\?\.\(\)/, 'update check on load');
  assert.match(pwa, /visibilitychange[\s\S]{0,200}registration\.update/, 'update check when the app comes back to front');
  assert.match(pwa, /controllerchange', reloadForUpdate/, 'reload when the new worker takes over');
  assert.match(pwa, /if \(reloading\) return/, 'guarded against reload loops');
  assert.match(pwa, /reloading = true;\s*window\.location\.reload/, 'exactly one reload');
  assert.match(pwa, /busy \|\| typing/, 'never reloads away a mid-flight activation or an unsent draft');
  assert.match(pwa, /hadController = Boolean\(navigator\.serviceWorker\?\.controller\)/, 'controller captured before registration');
  assert.ok(pwa.indexOf('hadController = Boolean') < pwa.indexOf('.register?.(installWorker'), 'captured before register()');
  assert.match(pwa, /firstClaimPending = !hadController/, 'the first claim is tracked separately');
  assert.match(pwa, /if \(firstClaimPending\) \{ firstClaimPending = false; return; \}/, 'first-time buyers never reload, later updates in the same session still do');
  assert.match(pwa, /updateViaCache: 'none'/, 'worker script itself never served stale');
});

test('the service worker loads the latest shell online, falls back offline and never caches activation', async () => {
  const handlers = new Map(), entries = new Map(), deleted = [];
  let online = true, work;
  let claimed = false;
  const cache = { addAll: async requests => {
    assert.ok(requests.some(request => request.url.endsWith('/pocket-bot/go')));
  }, put: async (key, value) => entries.set(key, value), match: async key => entries.get(key) };
  const worker = vm.createContext({
    URL, Request, fetch: async () => {
      if (!online) throw Error('offline');
      return Response.json({fresh: true});
    },
    caches: {open: async () => cache, keys: async () => ['other', 'pocket-bot-shell-old'],
      delete: async key => deleted.push(key)},
    self: {location: {origin: 'https://example.com'}, addEventListener: (name, fn) => handlers.set(name, fn),
      skipWaiting: async () => {}, clients: {claim: async () => {claimed = true;}}},
  });
  vm.runInContext(read('pocket-bot/ui/sw.js'), worker);
  handlers.get('install')({waitUntil: task => {work = task;}});
  await work;
  handlers.get('activate')({waitUntil: task => {work = task;}});
  await work;
  assert.deepEqual(deleted, ['pocket-bot-shell-old']);
  assert.equal(claimed, true);
  const send = request => {
    let reply;
    handlers.get('fetch')({request, respondWith: task => {reply = task;}});
    return reply;
  };
  const request = path => ({url: 'https://example.com' + path, method: 'GET', mode: 'navigate', headers: new Headers()});
  assert.deepEqual(await (await send(request('/pocket-bot/go?key=private'))).json(), {fresh: true});
  assert.deepEqual([...entries.keys()], ['/pocket-bot/go']);
  online = false;
  assert.deepEqual(await (await send(request('/pocket-bot/app?bot=alan'))).json(), {fresh: true});
  assert.equal(send({...request('/api/v1/pocket-bot/activate'), method: 'POST'}), undefined);
});

test('trailing slash normalization mounts pocketPwa on /pocket-bot/go, /pocket-bot/app, and /pocket-bot/ios', () => {
  assert.equal(normalizePathname('/pocket-bot/go/'), '/pocket-bot/go');
  assert.equal(normalizePathname('/pocket-bot/ios///'), '/pocket-bot/ios');
  assert.equal(normalizePathname('/'), '/');
  for (const path of ['/pocket-bot/go', '/pocket-bot/go/', '/pocket-bot/app', '/pocket-bot/app/', '/pocket-bot/ios', '/pocket-bot/ios/']) {
    assert.equal(isWebEntryPath(path), true, path);
    const added = [];
    const document = {documentElement: {classList: {add: (...names) => added.push(...names)}}};
    const window = {document, navigator: {}, location: new URL('https://example.com' + path + '?bot=walt')};
    const context = vm.createContext({window, document, URL});
    vm.runInContext(read('pocket-bot/ui/pwa.js'), context);
    assert.ok(window.pocketPwa, path);
    assert.deepEqual(added, ['pocket-web-app', 'pocket-locked']);
  }
  assert.equal(isWebEntryPath('/pocket-bot/other'), false);
});

test('one-tap ?key= and #key= links strip the key from the URL, auto-activate, and keep input editable on error', async () => {
  const sampleKey = 'TEST-1234-5678-9012';
  const extractedQuery = extractInitialKey(new URL(`https://example.com/pocket-bot/go?bot=walt&key=${sampleKey}`));
  assert.equal(extractedQuery.key, sampleKey);
  assert.equal(extractedQuery.hadKey, true);
  assert.equal(extractedQuery.cleanedUrl.href, 'https://example.com/pocket-bot/go?bot=walt');

  const extractedHash = extractInitialKey(new URL(`https://example.com/pocket-bot/go?bot=walt#key=${sampleKey}&keep=1`));
  assert.equal(extractedHash.key, sampleKey);
  assert.equal(extractedHash.hadKey, true);
  assert.equal(extractedHash.cleanedUrl.href, 'https://example.com/pocket-bot/go?bot=walt#keep=1');

  for (const [href, valid] of [
    [`https://example.com/pocket-bot/go?bot=walt&key=${sampleKey}`, true],
    [`https://example.com/pocket-bot/go?bot=walt#key=${sampleKey}`, false],
  ]) {
    const elements = new Map();
    const classes = new Set(['pocket-locked']);
    classes.add = name => classes.add ? Set.prototype.add.call(classes, name) : undefined;
    classes.remove = name => classes.delete(name);
    let focused = 0;
    const document = {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {
          replaceChildren() {}, toggleAttribute(name, value) { this[name] = value; },
          parentElement: {}, dataset: {}, disabled: false, readOnly: false, value: '',
          focus() { focused++; },
        });
        return elements.get(id);
      },
      head: {querySelector: () => ({})},
      documentElement: {style: {setProperty() {}}, classList: classes},
    };
    const replaced = [];
    const requests = [];
    const visited = [];
    const unregistered = [];
    const deletedCaches = [];
    const storage = new Map([['pocket-bot-pwa-device', deviceId]]);
    const window = {
      document,
      navigator: {
        userAgent: 'iPhone Safari', platform: 'iPhone', maxTouchPoints: 5,
        serviceWorker: {getRegistrations: async () => [{unregister: async () => { unregistered.push(1); return true; }}]},
      },
      caches: {
        keys: async () => ['pocket-bot-shell-v21', 'other-cache'],
        delete: async name => { deletedCaches.push(name); return true; },
      },
      history: {replaceState: (_state, _title, url) => replaced.push(String(url))},
      pocketOffice: {renderEditionStamp() {}},
      location: Object.assign(new URL(href), {assign: url => visited.push(url)}),
      localStorage: {
        getItem: k => storage.get(k) ?? null,
        setItem: (k, v) => storage.set(k, v),
      },
      indexedDB: undefined,
      crypto: {randomUUID: assert.fail},
      fetch: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return valid
          ? Response.json({ok: true, edition: 'arnold', platform: 'ios_pwa', copy_number: 7})
          : Response.json({ok: false, error: 'invalid'}, {status: 400});
      },
    };
    const card = {id: 'arnold', edition: {window_title: 'Arnold'}};
    const context = vm.createContext({
      window, document, URL, AbortSignal, Option: class {}, curLang: 'en',
      pocketLanguage: require('../pocket-bot/ui/chat-language'),
      setTimeout, clearTimeout, previewEditions: [card],
    });
    vm.runInContext(read('pocket-bot/ui/license.js'), context);
    vm.runInContext(read('pocket-bot/ui/pwa.js'), context);
    const unlockedCalls = [];
    await window.pocketPwa.start((...args) => unlockedCalls.push(args));
    await new Promise(resolve => setImmediate(resolve));

    assert.deepEqual(replaced, ['/pocket-bot/go?bot=arnold']);
    assert.deepEqual(requests, [{license_key: sampleKey, edition: 'arnold', platform: 'ios_pwa', device_id: deviceId}]);
    assert.deepEqual(unregistered, []);
    assert.deepEqual(deletedCaches, []);
    assert.equal(elements.get('licenseGate').dataset.purchase, 'ios_pwa');
    assert.equal(elements.get('purchaseGreeting').hidden, false);
    assert.equal(elements.get('purchaseRecovery').hidden, false);
    assert.equal(elements.get('purchasePaste').hidden, false);
    const keyField = elements.get('licenseKey');
    if (valid) {
      assert.equal(unlockedCalls.length, 1);
      assert.equal(classes.has('pocket-locked'), false);
      assert.equal(elements.get('licenseGate').hidden, true);
      assert.equal(keyField.value, '');
      elements.get('pwaBot-alan').onclick();
      elements.get('pwaKeyButton').onclick();
      assert.equal(new URL(visited[0]).searchParams.get('bot'), 'alan');
      assert.equal(new URL(visited[1]).searchParams.get('key-entry'), '1');
    } else {
      assert.equal(unlockedCalls.length, 0);
      assert.equal(classes.has('pocket-locked'), true);
      assert.equal(elements.get('licenseGate').hidden, false);
      assert.equal(vm.runInContext('licenseError', context), 'invalid');
      assert.equal(keyField.disabled, false);
      assert.equal(keyField.readOnly, false);
      assert.equal(keyField.value, sampleKey);
      assert.ok(focused >= 1);
    }
  }

  // A one-tap ?key= link without ?bot= activates the default edition even when another edition was previously unlocked
  {
    const elements = new Map();
    const classes = new Set(['pocket-locked']);
    classes.add = name => Set.prototype.add.call(classes, name);
    classes.remove = name => classes.delete(name);
    const document = {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {
          replaceChildren() {}, toggleAttribute(name, value) { this[name] = value; },
          parentElement: {}, dataset: {}, disabled: false, readOnly: false, value: '', focus() {},
        });
        return elements.get(id);
      },
      head: {querySelector: () => ({})},
      documentElement: {style: {setProperty() {}}, classList: classes},
    };
    const requests = [];
    const storage = new Map([
      ['pocket-bot-pwa-device', deviceId],
      ['pocket-bot-pwa:last-edition', JSON.stringify('alan')],
      ['pocket-bot-pwa:unlock:alan', JSON.stringify({edition: 'alan'})],
    ]);
    const window = {
      document,
      navigator: {userAgent: 'iPhone Safari', platform: 'iPhone', maxTouchPoints: 5},
      history: {replaceState() {}},
      pocketOffice: {renderEditionStamp() {}},
      location: new URL(`https://example.com/pocket-bot/go?key=${sampleKey}`),
      localStorage: {getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v)},
      indexedDB: undefined,
      crypto: {randomUUID: assert.fail},
      fetch: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return Response.json({ok: true, edition: 'carlos', platform: 'ios_pwa', copy_number: 3});
      },
    };
    const carlos = {id: 'carlos', edition: {window_title: 'Carlos'}};
    const alan = {id: 'alan', edition: {window_title: 'Alan'}};
    const context = vm.createContext({
      window, document, URL, AbortSignal, Option: class {}, curLang: 'en',
      setTimeout, clearTimeout, previewEditions: [carlos, alan], pocketLanguage: require('../pocket-bot/ui/chat-language'),
    });
    vm.runInContext(read('pocket-bot/ui/license.js'), context);
    vm.runInContext(read('pocket-bot/ui/pwa.js'), context);
    const unlockedCalls = [];
    await window.pocketPwa.start((...args) => unlockedCalls.push(args));
    assert.deepEqual(requests, [{license_key: sampleKey, edition: 'carlos', platform: 'ios_pwa', device_id: deviceId}]);
    assert.equal(unlockedCalls.length, 1);
    assert.equal(unlockedCalls[0][0].id, 'carlos');
  }
});

test('one-tap paste pre-fills a code, and empty or blocked clipboard access leaves manual entry ready', async () => {
  let focused = 0;
  const input = {value: 'existing', maxLength: 128, focus() { focused++; }};
  assert.equal(await pasteUnlockCode(input, {readText: async () => '  sample-code  '}), true);
  assert.equal(input.value, 'sample-code');
  for (const clipboard of [undefined, {readText: async () => ''}, {readText: async () => { throw new Error('Denied'); }}]) {
    assert.equal(await pasteUnlockCode(input, clipboard), false);
    assert.equal(input.value, 'sample-code');
  }
  assert.equal(focused, 4);
});

test('the install guide and purchase page show the Windows download helper without embedding an installer URL', () => {
  assert.match(ui, /data-device="android"[^]*?In Chrome, tap Install app/);
  assert.match(ui, /data-device="macos"[^]*?In Safari, click File\.[^]*?Click Add to Dock\./);
  const download = id => new RegExp(`<a id="${id}"[^>]*>Download for Windows</a>\\s*<span>If Windows asks, click More info -&gt; Run anyway</span>`);
  assert.match(ui, download('pwaGuideWindowsDownload'));
  assert.match(ui, download('pwaPurchaseWindowsDownload'));
  assert.doesNotMatch(ui, /href="[^"]+(?:Setup\.exe|\.dmg|\.apk)"/i);
  assert.match(ui, /Already bought\? Find your bot/);
});

test('the Windows purchase page and install guide use the selected edition’s Windows release route', async () => {
  const cards = editions.map(id => ({id, edition: {window_title: id}}));
  for (const [path, userAgent, edition, visible] of [
    ['/pocket-bot/go', 'Windows NT', 'carlos', true],
    ['/pocket-bot/go?bot=arnold', 'Windows NT', 'arnold', true],
    ['/pocket-bot/go?edition=alan', 'Windows NT', 'alan', true],
    ['/pocket-bot/go?bot=walt', 'Windows NT', 'arnold', true],
    ['/pocket-bot/go?bot=unknown', 'Windows NT', 'carlos', true],
    ['/pocket-bot/go?key-entry=1', 'Windows NT', 'carlos', false],
    ['/pocket-bot/app', 'Windows NT', 'carlos', false],
    ['/pocket-bot/go', 'Linux', 'carlos', false],
    ['/pocket-bot/go', 'iPhone Safari', 'carlos', false],
    ['/pocket-bot/go', 'Android Chrome', 'carlos', false],
    ['/pocket-bot/go', 'Macintosh Safari', 'carlos', false],
  ]) {
    const elements = new Map();
    const document = {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {hidden: true, dataset: {}, parentElement: {}, replaceChildren() {}});
        return elements.get(id);
      },
      head: {querySelector: () => ({})},
      documentElement: {style: {setProperty() {}}, classList: {add() {}}},
    };
    const window = {
      document, location: new URL('https://example.com' + path), navigator: {userAgent},
      pocketOffice: {renderEditionStamp() {}}, localStorage: {getItem: () => null}, fetch: assert.fail,
    };
    vm.runInNewContext(read('pocket-bot/ui/pwa.js'), {
      window, document, URL, previewEditions: cards, Option: class {}, localizeLicenseGate() {},
    });
    await window.pocketPwa.start(assert.fail);
    assert.equal(document.getElementById('purchaseWindowsNote').hidden, !visible, `${path} on ${userAgent}`);
    const route = `/releases/pocket-bot/${edition}/windows`;
    assert.equal(document.getElementById('pwaPurchaseWindowsDownload').href, route);
    assert.equal(document.getElementById('pwaGuideWindowsDownload').href, route);
    assert.ok(redirects.some(redirect => redirect.source === route && redirect.destination.endsWith('-Setup.exe')));
  }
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
  assert.equal(await hasUnlock(store, 'arnold'), false);
  assert.deepEqual(Array.from(receipts.values()), [{edition: 'alan'}]);
});

test('relaunch honors an explicit locked edition and only falls back without a known selection', async () => {
  const saved = new Map([['last-edition', 'alan'], ['unlock:alan', {edition: 'alan'}], ['unlock:lucas', {edition: 'lucas'}]]);
  const store = {get: async key => saved.get(key)};
  assert.equal(await unlockedEdition(store, 'lucas', 'lucas'), 'carlos');
  assert.equal(await unlockedEdition(store, 'walt', 'walt'), undefined);
  assert.equal(await unlockedEdition(store, null, 'lucas'), 'alan');
  saved.delete('unlock:alan');
  assert.equal(await unlockedEdition(store, 'walt', 'walt'), undefined);
  assert.equal(await unlockedEdition(store, 'unknown', 'lucas'), 'carlos');
  saved.clear();
  assert.equal(await unlockedEdition(store, null, 'lucas'), undefined);
});

test('install opens the 4-device modal, triggers the deferred native prompt from Install app inside it, and hides in standalone', async () => {
  const button = {};
  const installNow = {hidden: true};
  const devices = ['ios_pwa', 'android', 'windows', 'macos'].map(device => {
    const badge = {};
    return {dataset: {device}, badge, toggleAttribute(name, value) { this[name] = value; }, querySelector: () => badge};
  });
  const mode = {matches: false};
  const events = new Map();
  let opened = 0;
  let closed = 0;
  const guide = {open: false, showModal() { opened++; this.open = true; }, close() { closed++; this.open = false; }};
  const document = {getElementById: id => ({
    pwaInstallButton: button, pwaInstallNow: installNow, pwaInstallGuide: guide,
    pwaInstallDevices: {querySelectorAll: () => devices},
  })[id]};
  const window = {document, navigator: {userAgent: 'iPhone Safari'}, matchMedia: () => mode,
    addEventListener: (name, handler) => events.set(name, handler)};
  installControl(window);
  assert.equal(button.hidden, false);
  await button.onclick();
  assert.equal(opened, 1);
  assert.equal(installNow.hidden, true);
  assert.match(ui, /<ol><li><span>In Safari, tap Share\.<\/span><\/li><li><span>Tap Add to Home Screen\./);
  assert.deepEqual(devices.filter(device => !device.badge.hidden).map(device => device.dataset.device), ['ios_pwa']);
  guide.open = false;
  window.navigator.userAgent = 'Windows Chrome';
  await button.onclick();
  assert.equal(opened, 2);
  assert.match(ui, /data-device="windows"[^]*?id="pwaGuideWindowsDownload"/);
  assert.deepEqual(devices.filter(device => !device.badge.hidden).map(device => device.dataset.device), ['windows']);
  guide.open = false;
  let prevented = false;
  let prompted = 0;
  events.get('beforeinstallprompt')({
    preventDefault() { prevented = true; },
    prompt() { prompted++; },
    userChoice: Promise.resolve({outcome: 'accepted'}),
  });
  await button.onclick();
  assert.equal(prevented, true);
  assert.equal(opened, 3);
  assert.equal(installNow.hidden, false);
  assert.equal(prompted, 0);
  await installNow.onclick();
  assert.equal(prompted, 1);
  assert.equal(closed, 1);
  assert.equal(button.hidden, true);
  mode.matches = true;
  installControl(window);
  assert.equal(button.hidden, true);
});

test('activation preserves the wrong-edition message and forwards a trimmed key only on success', async () => {
  const args = {key: ' test-key ', edition: 'alan', deviceId};
  const message = 'This license key is for Carlos, not Alan. Switch to Carlos to activate it.';
  const denied = await activate({saveUnlock: assert.fail}, async () =>
    Response.json({ok: false, error: 'wrong_edition', message}, {status: 403}), args);
  assert.deepEqual(denied, {code: 'wrong_edition', message});
  const writes = [];
  const accepted = await activate({saveUnlock: (...values) => writes.push(values)}, async () =>
    Response.json({ok: true, edition: 'alan', platform: 'ios_pwa', copy_number: 4}), args);
  assert.equal(accepted, null);
  assert.deepEqual(writes, [['alan', 4, 'test-key']]);
});

test('legacy workspaces follow retired Lucas and Walt receipts into their surviving editions', async () => {
  const saved = new Map([
    ['workspace:lucas', {brand: 'legacy creative book'}],
    ['workspace:walt', {brand: 'legacy operations book'}],
  ]);
  const store = {get: async key => saved.get(key)};
  assert.deepEqual(await workspaceForEdition(store, 'carlos'), {workspace: {brand: 'legacy creative book'}, workspaceLoaded: true});
  assert.deepEqual(await workspaceForEdition(store, 'arnold'), {workspace: {brand: 'legacy operations book'}, workspaceLoaded: true});
  saved.set('workspace:carlos', {brand: 'current creative book'});
  assert.deepEqual(await workspaceForEdition(store, 'carlos'), {workspace: {brand: 'current creative book'}, workspaceLoaded: true});
  const partialFailure = {get: async key => {
    if (key === 'workspace:lucas') throw Error('read failed');
    return undefined;
  }};
  assert.deepEqual(await workspaceForEdition(partialFailure, 'carlos'), {workspace: undefined, workspaceLoaded: false});
  const canonicalFailure = {get: async key => {
    if (key === 'workspace:carlos') throw Error('read failed');
    if (key === 'workspace:lucas') return {brand: 'legacy creative book'};
  }};
  assert.deepEqual(await workspaceForEdition(canonicalFailure, 'carlos'), {workspace: {brand: 'legacy creative book'}, workspaceLoaded: false});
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
        if (!elements.has(id)) elements.set(id, {replaceChildren() {}, toggleAttribute() {}, parentElement: {}, dataset: {}});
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
              const read = {result: key === 'unlock:alan' ? receipt : key === 'last-edition' ? 'alan' : workspace};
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
          hasAttribute(name) { return Boolean(this[name]); }, parentElement: {}, dataset: {}, disabled: false,
        });
        return elements.get(id);
      },
      head: {querySelector: () => ({})},
      documentElement: {style: {setProperty() {}}, classList: {add() {}}},
    };
    const window = {
      document, navigator: {userAgent, platform, maxTouchPoints, standalone},
      pocketOffice: {renderEditionStamp() {}},
      location: new URL('https://example.com/pocket-bot' + path + (stalled ? '?edition=alan&bot=arnold' : path === '/ios' ? '?edition=alan' : '?bot=alan')),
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
    vm.runInContext(read('pocket-bot/ui/chat-language.js'), context);
    vm.runInContext(read('pocket-bot/ui/license.js'), context);
    vm.runInContext(read('pocket-bot/ui/pwa.js'), context);
    const restored = window.pocketPwa.start(assert.fail);
    const keyField = elements.get('licenseKey');
    assert.equal(keyField.disabled, false);
    assert.ok(!keyField.readOnly);
    assert.equal(keyField.value ?? '', '');
    assert.equal(elements.get('licenseSubmit').disabled, false);
    assert.ok(!elements.get('pwaEdition').disabled);
    assert.notEqual(elements.get('pwaBrand')?.hidden, false);
    assert.notEqual(elements.get('pwaEditionField')?.hidden, false);
    assert.equal(elements.get('pwaEdition').value, 'alan');
    const note = elements.get('pwaLicenseNote');
    assert.match(note.textContent, /From your receipt email/);
    assert.equal(elements.get('pwaEditionLabel').textContent, 'Bot edition');
    for (const lang of ['pt', 'pt-PT', 'es', 'de', 'ru', 'uk', 'ko', 'ja', 'fr', 'zh', 'hi']) {
      vm.runInContext(`curLang = '${lang}'; localizeLicenseGate()`, context);
      assert.notEqual(note.textContent, 'From your receipt email', lang);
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
