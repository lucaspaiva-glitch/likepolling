(() => {
  const editions = ['carlos', 'arnold', 'alan'];
  const legacyEditions = {lucas: 'carlos', walt: 'arnold'};
  const canonicalEdition = edition => legacyEditions[edition] || edition;
  const webEntryPaths = new Set(['/pocket-bot/app', '/pocket-bot/ios', '/pocket-bot/go']);
  const deviceKey = 'pocket-bot-pwa-device';

  function normalizePathname(pathname) {
    return typeof pathname === 'string' ? pathname.replace(/\/+$/, '') || '/' : '';
  }

  function isWebEntryPath(pathname) {
    return webEntryPaths.has(normalizePathname(pathname));
  }

  function extractInitialKey(url) {
    const cleanedUrl = new URL(url.href);
    let hadKey = cleanedUrl.searchParams.has('key');
    let rawKey = hadKey ? cleanedUrl.searchParams.get('key') : '';
    if (hadKey) cleanedUrl.searchParams.delete('key');
    const rawHash = cleanedUrl.hash.replace(/^#/, '');
    if (rawHash) {
      const hashQuery = rawHash.startsWith('?') ? rawHash.slice(1) : rawHash;
      const hashParams = new URL('https://pocket-bot.invalid/?' + hashQuery).searchParams;
      if (hashParams.has('key')) {
        hadKey = true;
        if (!rawKey) rawKey = hashParams.get('key');
        hashParams.delete('key');
        const remaining = hashParams.toString();
        cleanedUrl.hash = remaining ? '#' + remaining : '';
      }
    }
    return {key: (rawKey || '').trim(), cleanedUrl, hadKey};
  }

  function clearStaleServiceWorkers(win) {
    const tasks = [];
    const sw = win.navigator?.serviceWorker;
    if (sw?.getRegistrations) {
      tasks.push(
        sw.getRegistrations()
          .then(regs => Promise.all(regs.map(reg => reg.unregister().catch(() => false))))
          .catch(() => {})
      );
    }
    const cacheStorage = win.caches;
    if (cacheStorage?.keys) {
      tasks.push(
        cacheStorage.keys()
          .then(keys => Promise.all(keys
            .filter(key => key.startsWith('pocket-bot-shell-'))
            .map(key => cacheStorage.delete(key).catch(() => false))))
          .catch(() => {})
      );
    }
    return Promise.all(tasks);
  }
  const validDevice = value => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);
  const validCopyNumber = value => Number.isInteger(value) && value > 0;
  const storageTimeout = 2000;

  function createStore(indexedDB, local) {
    let database;
    const open = () => database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('pocket-bot-pwa', 1);
      let failed = false;
      const fail = error => {
        failed = true;
        clearTimeout(timer);
        reject(error);
      };
      const timer = setTimeout(() => fail(new Error('Pocket Bot storage did not open.')), storageTimeout);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('settings');
        request.result.createObjectStore('files');
      };
      request.onsuccess = () => {
        clearTimeout(timer);
        if (failed) request.result.close();
        else resolve(request.result);
      };
      request.onerror = () => fail(request.error);
      request.onblocked = () => fail(new Error('Pocket Bot storage is in use.'));
    });

    async function transact(name, mode, operation) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(name, mode);
        let result;
        const timer = setTimeout(() => {
          reject(new Error('Pocket Bot storage operation timed out.'));
          try { transaction.abort(); } catch {}
        }, storageTimeout);
        transaction.oncomplete = () => { clearTimeout(timer); resolve(result); };
        transaction.onabort = () => { clearTimeout(timer); reject(transaction.error); };
        try { operation(transaction.objectStore(name), value => { result = value; }); }
        catch (error) {
          clearTimeout(timer);
          reject(error);
          try { transaction.abort(); } catch {}
        }
      });
    }

    const update = (entries, name = 'settings') => transact(name, 'readwrite', store => {
      for (const [key, value] of entries) store.put(value, key);
    });
    const receiptSetting = key => key === 'last-edition' || key.startsWith('unlock:');
    const fallbackKey = key => 'pocket-bot-pwa:' + key;
    return {
      async get(key) {
        try {
          const value = await transact('settings', 'readonly', (store, done) => {
            const request = store.get(key);
            request.onsuccess = () => done(request.result);
          });
          if (value !== undefined || !receiptSetting(key)) return value;
        } catch (error) {
          if (!receiptSetting(key)) throw error;
          return JSON.parse(local().getItem(fallbackKey(key)));
        }
        try { return JSON.parse(local().getItem(fallbackKey(key))); } catch {}
      },
      set: (key, value) => update([[key, value]]),
      getOrCreateDevice: candidate => transact('settings', 'readwrite', (store, done) => {
        const request = store.get('device');
        request.onsuccess = () => {
          if (validDevice(request.result)) return done(request.result);
          store.put(candidate, 'device');
          done(candidate);
        };
      }),
      async saveUnlock(edition, copyNumber) {
        const receipt = {edition};
        if (validCopyNumber(copyNumber)) receipt.copy_number = copyNumber;
        const entries = [['unlock:' + edition, receipt], ['last-edition', edition]];
        let saved;
        try { await update(entries); saved = true; } catch {}
        try {
          for (const [key, value] of entries) local().setItem(fallbackKey(key), JSON.stringify(value));
        } catch (error) { if (!saved) throw error; }
      },
      saveFiles: (edition, files) => update(files.map(file => [
        [edition, file.name, file.type, file.size, file.lastModified], file,
      ]), 'files'),
    };
  }

  async function stableDeviceId(store, local, randomUUID) {
    let fallback;
    try { fallback = local().getItem(deviceKey); } catch {}
    const candidate = validDevice(fallback) ? fallback : randomUUID();
    const id = await store.getOrCreateDevice(candidate).catch(() => candidate);
    try { local().setItem(deviceKey, id); } catch {}
    return id;
  }

  function activationPlatform(navigator) {
    const {userAgent, platform, maxTouchPoints} = navigator;
    if (/iPhone|iPad|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)) return 'ios_pwa';
    if (/Android/i.test(userAgent)) return 'android';
    if (/Mac/i.test(platform) || /Macintosh/i.test(userAgent)) return 'macos';
    return 'windows';
  }

  async function activate(store, fetchImpl, {key, edition, deviceId, platform = 'ios_pwa'}) {
    const license_key = key.trim();
    if (!license_key || !editions.includes(edition) || !validDevice(deviceId)) return 'invalid';
    let response, result;
    try {
      response = await fetchImpl('/api/v1/pocket-bot/activate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({license_key, edition, platform, device_id: deviceId}),
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      });
      result = await response.json();
    } catch { return 'offline'; }
    if (!response.ok || result?.ok !== true || result.edition !== edition || result.platform !== platform) {
      const errors = {400: 'invalid', 403: 'refunded', 409: 'device_limit', 503: 'not_configured'};
      return errors[response.status] ?? 'offline';
    }
    if (result.copy_number != null && !validCopyNumber(result.copy_number)) return 'offline';
    try { await store.saveUnlock(edition, result.copy_number); } catch { return 'storage'; }
    return null;
  }

  function manifestPath(edition) {
    return '/assets/pocket-bot/pwa/manifest' + (edition === 'carlos' ? '' : '-' + edition) + '.webmanifest';
  }

  async function unlockReceipt(store, edition) {
    const canonical = canonicalEdition(edition);
    if (!editions.includes(canonical)) return;
    const current = await store.get('unlock:' + canonical);
    if (current?.edition === canonical) return current;
    for (const legacy of Object.keys(legacyEditions).filter(id => legacyEditions[id] === canonical)) {
      const receipt = await store.get('unlock:' + legacy);
      if (receipt?.edition === legacy) return {...receipt, edition: canonical};
    }
  }

  async function hasUnlock(store, edition) {
    return (await unlockReceipt(store, edition))?.edition === canonicalEdition(edition);
  }

  async function workspaceForEdition(store, edition) {
    const canonical = canonicalEdition(edition);
    let workspace, readFailed = false;
    const read = async key => {
      try { return {ok: true, value: await store.get(key)}; }
      catch { return {ok: false}; }
    };
    const current = await read('workspace:' + canonical);
    readFailed = !current.ok;
    workspace = current.value;
    if (workspace == null) {
      for (const legacy of Object.keys(legacyEditions).filter(id => legacyEditions[id] === canonical)) {
        const legacyRead = await read('workspace:' + legacy);
        if (!legacyRead.ok) {
          readFailed = true;
          break;
        }
        if (legacyRead.value != null) {
          workspace = legacyRead.value;
          break;
        }
      }
    }
    return {workspace, workspaceLoaded: !readFailed};
  }

  async function unlockedEdition(store, requestedEdition, defaultEdition) {
    requestedEdition = canonicalEdition(requestedEdition);
    defaultEdition = canonicalEdition(defaultEdition);
    if (await hasUnlock(store, requestedEdition)) return requestedEdition;
    const lastEdition = canonicalEdition(await store.get('last-edition'));
    if (lastEdition !== requestedEdition && await hasUnlock(store, lastEdition)) return lastEdition;
    if (!editions.includes(requestedEdition) && defaultEdition !== lastEdition &&
        await hasUnlock(store, defaultEdition)) return defaultEdition;
  }

  function mount(window) {
    const {document, navigator} = window;
    const store = createStore(window.indexedDB, () => window.localStorage);
    const element = id => document.getElementById(id);
    const initialUrl = new URL(window.location.href);
    const rawRequestedEdition = initialUrl.searchParams.get('bot');
    const requestedEdition = canonicalEdition(rawRequestedEdition);
    let activeEdition;
    let workspace;
    let workspaceLoaded = false;

    function applyEdition(card) {
      const meta = (name, content) => {
        let tag = document.head.querySelector(`meta[name="${name}"]`);
        if (!tag) {
          tag = document.createElement('meta');
          tag.name = name;
          document.head.append(tag);
        }
        tag.content = content;
      };
      const link = (rel, href) => {
        let tag = document.head.querySelector(`link[rel="${rel}"]`);
        if (!tag) {
          tag = document.createElement('link');
          tag.rel = rel;
          document.head.append(tag);
        }
        tag.href = href;
      };
      meta('apple-mobile-web-app-capable', 'yes');
      meta('mobile-web-app-capable', 'yes');
      meta('apple-mobile-web-app-status-bar-style', 'default');
      meta('apple-mobile-web-app-title', card.display_name);
      meta('theme-color', card.accent_color);
      link('manifest', manifestPath(card.id));
      link('apple-touch-icon', '/assets/pocket-bot/app-icons/' + card.id + '.png');
      document.title = card.edition.window_title;
      document.documentElement.style.setProperty('--edition-accent', card.accent_color);
      element('licenseEditionTitle').textContent = document.title;
      window.pocketOffice.renderEditionStamp(card.id);
      element('licenseEmblem').src = 'figures/' + card.id + '-body.webp';
      element('licenseEmblem').parentElement.hidden = false;
    }

    return {
      async start(onReady) {
        clearStaleServiceWorkers(window);
        const {key: initialKey, cleanedUrl, hadKey} = extractInitialKey(initialUrl);
        if (rawRequestedEdition !== requestedEdition) cleanedUrl.searchParams.set('bot', requestedEdition);
        if (hadKey || rawRequestedEdition !== requestedEdition) {
          try { window.history?.replaceState?.(null, '', cleanedUrl.pathname + cleanedUrl.search + cleanedUrl.hash); } catch {}
        }
        element('pwaLicenseNote').hidden = false;
        element('pwaBrand').hidden = false;
        element('pwaEditionField').hidden = false;

        const gate = element('licenseGate'), select = element('pwaEdition'), input = element('licenseKey');
        input.disabled = false;
        input.readOnly = false;
        select.replaceChildren(...previewEditions.map(card => new Option(card.display_name, card.id)));
        const cardFor = id => previewEditions.find(card => card.id === id);
        let card = cardFor(requestedEdition) || previewEditions[0];
        applyEdition(card);
        select.value = card.id;
        gate.hidden = false;
        const showError = code => {
          licenseError = code;
          localizeLicenseGate();
        };
        const unlock = async selected => {
          const receipt = await unlockReceipt(store, selected.id);
          ({workspace, workspaceLoaded} = await workspaceForEdition(store, selected.id));
          activeEdition = selected.id;
          await onReady(selected, workspace, receipt?.copy_number);
          input.value = '';
          gate.hidden = true;
          document.documentElement.classList.remove('pocket-locked');
        };
        let busy = false;
        let interacted = false;
        const setBusy = value => { busy = select.disabled = value; };

        const runActivation = async key => {
          setBusy(true);
          showError('');
          try {
            const deviceId = await stableDeviceId(store, () => window.localStorage, () => window.crypto.randomUUID());
            const platform = activationPlatform(navigator);
            const error = await activate(store, window.fetch.bind(window), {key, edition: card.id, deviceId, platform});
            if (!error) {
              navigator.storage?.persist?.().catch(() => {});
              return await unlock(card);
            }
            showError(error);
            input.disabled = false;
            input.readOnly = false;
            input.focus?.();
          } catch {
            showError('storage');
            input.disabled = false;
            input.readOnly = false;
            input.focus?.();
          }
          finally { setBusy(false); }
        };

        select.onchange = async () => {
          interacted = true;
          card = cardFor(select.value);
          applyEdition(card);
          const url = new URL(window.location.href);
          url.searchParams.set('bot', card.id);
          window.history.replaceState(null, '', url);
          setBusy(true);
          showError('');
          try {
            if (await hasUnlock(store, card.id)) return await unlock(card);
          } catch { showError('storage'); }
          finally { setBusy(false); }
        };

        element('licenseForm').onsubmit = async event => {
          event.preventDefault();
          if (busy) return showError('busy');
          interacted = true;
          return runActivation(input.value);
        };

        element('licenseSubmit').disabled = false;
        showError('');
        let unlockedNow = false;
        try {
          const restored = initialKey
            ? (await hasUnlock(store, card.id) ? card.id : undefined)
            : await unlockedEdition(store, requestedEdition, card.id);
          if (restored && !interacted) {
            setBusy(true);
            card = cardFor(restored);
            select.value = card.id;
            applyEdition(card);
            await unlock(card);
            unlockedNow = true;
          }
        } catch { if (!interacted) showError('storage'); }
        finally { if (!interacted) setBusy(false); }

        if (!unlockedNow && initialKey && !interacted) {
          input.value = initialKey;
          await runActivation(initialKey);
        }
      },
      saveWorkspace: workspace => workspaceLoaded ? store.set('workspace:' + activeEdition, workspace) : Promise.resolve(),
      saveFiles: files => store.saveFiles(activeEdition, files),
    };
  }

  if (typeof module !== 'undefined') module.exports = {
    createStore, stableDeviceId, activate, hasUnlock, unlockedEdition, workspaceForEdition, editions, manifestPath, canonicalEdition,
    normalizePathname, isWebEntryPath, extractInitialKey, clearStaleServiceWorkers,
  };
  else if (isWebEntryPath(window.location.pathname)) {
    document.documentElement.classList.add('pocket-web-app', 'pocket-locked');
    window.pocketPwa = mount(window);
  }
})();
