const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const source = readFileSync(path.join(__dirname, '../updater.js'), 'utf8');

function load({available = true, preview = '', initiallyOnline = true, check, install, beforeInstall} = {}) {
  let online = initiallyOnline;
  let progressListener;
  let checks = 0;
  let installs = 0;
  let unsubscribes = 0;
  const events = {};
  function element() {
    return {
      hidden: true,
      addEventListener(name, callback) { this[name] = callback; },
      removeAttribute(name) { delete this[name]; }
    };
  }
  const nodes = Object.fromEntries(
    ['updateBanner', 'updateStatus', 'updateActions', 'updateInstall', 'updateLater', 'updateProgress']
      .map(id => [id, element()])
  );
  const sandbox = vm.createContext({
    navigator: {get onLine() { return online; }},
    window: {
      location: {search: preview},
      addEventListener(name, callback) { events[name] = callback; }
    },
    document: {getElementById: id => nodes[id]},
    URLSearchParams,
    nativeSave: beforeInstall,
    pocketBridge: {
      available,
      async updater_check() { checks++; return check ? check() : {version: '0.2.0'}; },
      async updater_install() { installs++; return install?.(); },
      async onUpdateProgress(callback) {
        progressListener = callback;
        return () => unsubscribes++;
      }
    }
  });
  vm.runInContext(source, sandbox);
  sandbox.startPocketUpdater();
  return {
    ...nodes, checks: () => checks, installs: () => installs, unsubscribes: () => unsubscribes,
    progress: percent => progressListener({percent}),
    setOnline: async value => {
      online = value;
      await events[value ? 'online' : 'offline']?.();
    }
  };
}

test('the updater mounts in chat and is called by the Pocket Bot ready hook', () => {
  assert.match(html, /id="chatCard"[\s\S]*?id="updateBanner" class="update-banner" hidden/);
  assert.match(html, /<script src="native\.js"><\/script>\s*<script src="updater\.js"><\/script>/);
  assert.match(html, /startPocketBot\(startPocketUpdater\)/);
  let unlock;
  let updaterStarts = 0;
  let roomStarts = 0;
  const sandbox = vm.createContext({
    pocketBridge: {available: true},
    startLicenseGate: ready => { unlock = ready; },
    startPocketRoom() { roomStarts++; },
    workspaceStart() {}
  });
  vm.runInContext(
    readFileSync(path.join(__dirname, '../native.js'), 'utf8') + '\nstartNativeWorkspace = workspaceStart;',
    sandbox
  );
  sandbox.startPocketBot(() => updaterStarts++);
  assert.equal(roomStarts, 1);
  assert.equal(updaterStarts, 0);
  unlock();
  assert.equal(updaterStarts, 1);
});

test('offline is silent and reconnecting checks in the background', async () => {
  const ui = load({initiallyOnline: false});
  assert.equal(ui.checks(), 0);
  assert(ui.updateBanner.hidden);
  await ui.setOnline(true);
  assert.equal(ui.checks(), 1);
  assert(!ui.updateBanner.hidden);
  assert.equal(ui.updateStatus.textContent, 'Update ready · v0.2.0');
  await ui.setOnline(false);
  assert(ui.updateBanner.hidden);
});

test('offline during a pending check suppresses the result', async () => {
  let resolve;
  const ui = load({check: () => new Promise(done => { resolve = done; })});
  await ui.setOnline(false);
  resolve({version: '0.2.0'});
  await new Promise(setImmediate);
  assert(ui.updateBanner.hidden);
});

test('up-to-date, rejected or malformed native responses are silent', async () => {
  for (const check of [
    () => null,
    () => ({version: '<b>not a version</b>'}),
    () => { throw new Error('endpoint unavailable'); }
  ]) {
    const ui = load({check, preview: '?previewUpdate=9.9.9'});
    await new Promise(setImmediate);
    assert.equal(ui.checks(), 1);
    assert(ui.updateBanner.hidden);
  }
});

test('Later dismisses the update until the next session', async () => {
  const ui = load({check: () => ({version: 'v0.2.0'})});
  await new Promise(setImmediate);
  assert.equal(ui.updateStatus.textContent, 'Update ready · v0.2.0');
  ui.updateLater.click();
  await ui.setOnline(false);
  await ui.setOnline(true);
  await ui.updateInstall.click();
  assert(ui.updateBanner.hidden);
  assert.equal(ui.checks(), 1);
  assert.equal(ui.installs(), 0);
});

test('one-click install waits for pending saves and displays download progress and restart', async () => {
  let completeSave;
  let completeInstall;
  const ui = load({
    beforeInstall: new Promise(done => { completeSave = done; }),
    install: () => new Promise(done => { completeInstall = done; })
  });
  await new Promise(setImmediate);
  const installing = ui.updateInstall.click();
  assert(ui.updateInstall.disabled);
  assert(ui.updateLater.disabled);
  assert.equal(ui.updateStatus.textContent, 'Downloading…');
  assert.equal(ui.updateProgress.value, undefined);
  await ui.updateInstall.click();
  assert.equal(ui.installs(), 0);
  completeSave();
  await new Promise(setImmediate);
  assert.equal(ui.installs(), 1);
  ui.progress(42);
  assert.equal(ui.updateStatus.textContent, 'Downloading… 42%');
  assert.equal(ui.updateProgress.value, 42);
  ui.progress(null);
  assert.equal(ui.updateProgress.value, undefined);
  completeInstall();
  await installing;
  assert.equal(ui.updateStatus.textContent, 'Restarting…');
  assert(ui.updateProgress.hidden);
  assert.equal(ui.unsubscribes(), 1);
});

test('an Android update opens a direct APK only on tap without a restart or progress bar', async () => {
  const ui = load({check: () => ({
    version: '0.2.0', apk_url: 'https://github.com/lucaspaiva-glitch/likepolling/releases/download/pocket-bot-v0.2.0/pocket-bot-alan-android.apk',
  })});
  await new Promise(setImmediate);
  assert.equal(ui.updateInstall.textContent, 'Download APK');
  assert.equal(ui.installs(), 0);
  await ui.updateInstall.click();
  assert.equal(ui.installs(), 1);
  assert.equal(ui.unsubscribes(), 0);
  assert(ui.updateBanner.hidden);
  assert(ui.updateProgress.hidden);
});

test('install rejection hides the banner without retrying or showing an error', async () => {
  const ui = load({install: () => { throw new Error('verification failed'); }});
  await new Promise(setImmediate);
  await ui.updateInstall.click();
  await ui.setOnline(true);
  assert(ui.updateBanner.hidden);
  assert.equal(ui.updateStatus.textContent, '');
  assert.equal(ui.checks(), 1);
  assert.equal(ui.unsubscribes(), 1);
});

test('preview is opt-in and cannot check or install native updates', async () => {
  const browser = load({available: false});
  assert(browser.updateBanner.hidden);
  assert.equal(browser.checks(), 0);
  const preview = load({available: false, preview: '?previewUpdate=0.2.0'});
  assert.equal(preview.updateStatus.textContent, 'Update ready · v0.2.0');
  await preview.updateInstall.click();
  assert.equal(preview.installs(), 0);
  assert.equal(preview.checks(), 0);
});
