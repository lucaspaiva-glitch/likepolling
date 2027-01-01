(() => {
  const editions = ['carlos', 'arnold', 'alan'];
  const legacyEditions = {lucas: 'carlos', walt: 'arnold'};
  const canonicalEdition = edition => legacyEditions[edition] || edition;
  const webEntryPaths = new Set(['/pocket-bot/app', '/pocket-bot/ios', '/pocket-bot/go']);
  const deviceKey = 'pocket-bot-pwa-device';
  const installWorker = '/pocket-bot/sw.js';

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
          .then(regs => Promise.all(regs.filter(reg => {
            const workers = [reg.active, reg.waiting, reg.installing];
            return workers.some(worker => worker?.scriptURL.endsWith('/pocket-bot-sw.js'))
              || (reg.scope.includes('/pocket-bot') && !workers.some(Boolean));
          }).map(reg => reg.unregister().catch(() => false))))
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
      async rememberEdition(edition) {
        try { await update([['last-edition', edition]]); } catch {}
        try { local().setItem(fallbackKey('last-edition'), JSON.stringify(edition)); } catch {}
      },
      async saveUnlock(edition, copyNumber, licenseKey) {
        const receipt = {edition};
        if (validCopyNumber(copyNumber)) receipt.copy_number = copyNumber;
        const entries = [['unlock:' + edition, receipt], ['last-edition', edition]];
        let saved;
        try {
          await update(licenseKey ? [...entries, ['license:' + edition, licenseKey]] : entries);
          saved = true;
        } catch {}
        try {
          for (const [key, value] of entries) local().setItem(fallbackKey(key), JSON.stringify(value));
        } catch (error) { if (!saved) throw error; }
      },
      async revokeUnlock(edition) {
        const keys = ['unlock:' + edition, 'license:' + edition,
          ...Object.keys(legacyEditions).filter(id => legacyEditions[id] === edition).map(id => 'unlock:' + id)];
        await update(keys.map(key => [key, null]));
        for (const key of keys) {
          if (receiptSetting(key)) try { local().removeItem(fallbackKey(key)); } catch {}
        }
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

  async function pasteUnlockCode(input, clipboard) {
    try {
      const value = (await clipboard.readText()).trim();
      if (value) {
        input.value = value.slice(0, input.maxLength > 0 ? input.maxLength : 128);
        input.focus();
        return true;
      }
    } catch {}
    input.focus();
    return false;
  }

  function installControl(window) {
    const {document, navigator} = window;
    const button = document.getElementById('pwaInstallButton');
    const dialog = document.getElementById('pwaInstallGuide');
    const installNow = document.getElementById('pwaInstallNow');
    const menu = document.getElementById('pwaMenu');
    const display = window.matchMedia?.('(display-mode: standalone)');
    let deferred;
    const isStandalone = () => Boolean(display?.matches || navigator.standalone);
    const sync = () => {
      const standalone = isStandalone();
      if (button) button.hidden = standalone;
      if (installNow) installNow.hidden = standalone || !deferred;
    };
    sync();
    display?.addEventListener?.('change', sync);
    window.addEventListener?.('beforeinstallprompt', event => {
      event.preventDefault();
      deferred = event;
      sync();
    });
    window.addEventListener?.('appinstalled', () => {
      deferred = undefined;
      sync();
      if (dialog?.open) dialog.close?.();
    });
    const triggerNativeInstall = async () => {
      if (!deferred) return false;
      const install = deferred;
      deferred = undefined;
      sync();
      try {
        await install.prompt();
        const choice = await install.userChoice;
        if (choice?.outcome === 'accepted') {
          if (button) button.hidden = true;
          if (dialog?.open) dialog.close?.();
        }
        return true;
      } catch { return false; }
    };
    const openGuide = () => {
      if (menu) menu.open = false;
      const platform = activationPlatform(navigator);
      const list = document.getElementById('pwaInstallDevices');
      if (list?.querySelectorAll) {
        for (const item of list.querySelectorAll('[data-device]')) {
          const current = item.dataset.device === platform;
          item.toggleAttribute?.('data-current', current);
          const badge = item.querySelector?.('.pwa-device-badge');
          if (badge) badge.hidden = !current;
        }
      }
      sync();
      if (dialog && !dialog.open) dialog.showModal?.();
    };
    if (installNow) installNow.onclick = () => triggerNativeInstall();
    if (button) {
      button.onclick = () => {
        if (menu) menu.open = false;
        openGuide();
      };
    }
    const api = {openGuide, isStandalone, triggerNativeInstall};
    window.pocketInstall = api;
    return api;
  }

  async function activate(store, fetchImpl, {key, edition, deviceId, platform = 'ios_pwa', verifyOnly = false}) {
    const license_key = key.trim();
    if (!license_key || !editions.includes(edition) || !validDevice(deviceId)) return 'invalid';
    let response, result;
    try {
      response = await fetchImpl('/api/v1/pocket-bot/activate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({license_key, edition, platform, device_id: deviceId, ...(verifyOnly && {verify_only: true})}),
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      });
      result = await response.json();
    } catch { return 'offline'; }
    if (verifyOnly) {
      if (response.status === 400 && result?.error === 'invalid') return 'invalid';
      if (response.status === 403 && result?.error === 'refunded') return 'refunded';
      return null;
    }
    if (!response.ok || result?.ok !== true || result.edition !== edition || result.platform !== platform) {
      if ((response.status === 403 && result?.error === 'wrong_edition' ||
           response.status === 409 && result?.error === 'device_limit') && typeof result.message === 'string') {
        return {code: result.error, message: result.message};
      }
      if (response.status === 403 && result?.error === 'edition_unverified') return 'edition_unverified';
      const errors = {400: 'invalid', 403: 'refunded', 409: 'device_limit', 503: 'not_configured'};
      return errors[response.status] ?? 'offline';
    }
    if (result.copy_number != null && !validCopyNumber(result.copy_number)) return 'offline';
    try { await store.saveUnlock(edition, result.copy_number, license_key); } catch { return 'storage'; }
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
    if (editions.includes(requestedEdition)) return await hasUnlock(store, requestedEdition) ? requestedEdition : undefined;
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
    const rawRequestedEdition = initialUrl.searchParams.get('edition') || initialUrl.searchParams.get('bot');
    const requestedEdition = canonicalEdition(rawRequestedEdition);
    const addingKey = initialUrl.searchParams.get('key-entry') === '1';
    const isPurchase = normalizePathname(initialUrl.pathname) === '/pocket-bot/go' && !addingKey;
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
      meta('theme-color', '#f5f2eb');
      link('manifest', manifestPath(card.id));
      link('apple-touch-icon', '/assets/pocket-bot/app-icons/' + card.id + '.png');
      document.title = card.edition.window_title;
      document.documentElement.style.setProperty('--edition-accent', card.accent_color);
      element('licenseEditionTitle').textContent = document.title;
      const role = element('pwaEditionRole');
      role.dataset.edition = card.id;
      if (typeof localizeEditionRole === 'function') localizeEditionRole();
      for (const id of editions) {
        const button = element('pwaBot-' + id);
        button.toggleAttribute?.('data-current', id === card.id);
        button.setAttribute?.('aria-pressed', String(id === card.id));
      }
      window.pocketOffice.renderEditionStamp(card.id);
      const windowsDownload = '/releases/pocket-bot/' + card.id + '/windows';
      element('pwaPurchaseWindowsDownload').href = windowsDownload;
      element('pwaGuideWindowsDownload').href = windowsDownload;
      element('licenseEmblem').src = 'figures/' + card.id + '-body.webp';
      element('licenseEmblem').parentElement.hidden = false;
    }

    return {
      async start(onReady) {
        const hadController = Boolean(navigator.serviceWorker?.controller);
        clearStaleServiceWorkers(window).then(() =>
          navigator.serviceWorker?.register?.(installWorker, {scope: '/pocket-bot/', updateViaCache: 'none'}))
          .then(registration => {
            if (!registration) return;
            registration.update?.().catch(() => {});
            document.addEventListener?.('visibilitychange', () => {
              if (!document.hidden) registration.update?.().catch(() => {});
            });
          }).catch(() => {});
        let reloading = false;
        let updateWaiting = false;
        let firstClaimPending = !hadController;
        const reloadForUpdate = () => {
          if (reloading) return;
          // The first takeover is the initial install claiming a fresh page: already up to date, never reload.
          // Later takeovers are real updates and fall through to the reload.
          if (firstClaimPending) { firstClaimPending = false; return; }
          const typing = [...document.querySelectorAll('textarea, input[type="text"]')].some(field => !field.hidden && field.value);
          if (busy || typing) { updateWaiting = true; return; }
          reloading = true;
          window.location.reload();
        };
        navigator.serviceWorker?.addEventListener?.('controllerchange', reloadForUpdate);
        document.addEventListener?.('visibilitychange', () => {
          if (updateWaiting && !document.hidden) reloadForUpdate();
        });
        const {key: initialKey, cleanedUrl, hadKey} = extractInitialKey(initialUrl);
        const usesEditionAlias = cleanedUrl.searchParams.has('edition');
        cleanedUrl.searchParams.delete('edition');
        if (usesEditionAlias || rawRequestedEdition !== requestedEdition) cleanedUrl.searchParams.set('bot', requestedEdition);
        if (hadKey || usesEditionAlias || rawRequestedEdition !== requestedEdition) {
          try { window.history?.replaceState?.(null, '', cleanedUrl.pathname + cleanedUrl.search + cleanedUrl.hash); } catch {}
        }
        element('pwaToolbar').hidden = false;

        const gate = element('licenseGate'), select = element('pwaEdition'), input = element('licenseKey');
        input.disabled = false;
        input.readOnly = false;
        select.replaceChildren(...previewEditions.map(card => new Option(card.display_name, card.id)));
        const cardFor = id => previewEditions.find(card => card.id === id);
        let card = cardFor(requestedEdition) || previewEditions[0];
        const keyButton = element('pwaKeyButton');
        if (addingKey) keyButton.dataset.cancel = '';
        if (typeof localizeKeyButton === 'function') localizeKeyButton();
        applyEdition(card);
        select.value = card.id;
        const platform = activationPlatform(navigator);
        const install = element('purchaseInstall');
        const paste = element('purchasePaste');
        if (isPurchase) {
          gate.dataset.purchase = platform;
          gate.dataset.bot = card.display_name || card.edition.window_title;
          element('purchaseGreeting').hidden = element('purchaseRecovery').hidden = paste.hidden = false;
          element('purchaseWindowsNote').hidden =
            platform !== 'windows' || !(/\bWindows\b/i.test(navigator.userAgent) || /^Win/i.test(navigator.platform));
          install.hidden = platform === 'windows' || Boolean(window.pocketInstall?.isStandalone());
          install.onclick = async () => {
            const pendingKey = input.value.trim();
            if (pendingKey && !busy && !gate.hidden) {
              interacted = true;
              if (typeof prepareUnlockSound === 'function') prepareUnlockSound();
              // Not awaited: the native install prompt must fire inside this same user gesture.
              runActivation(pendingKey);
            }
            if (platform === 'android' && await window.pocketInstall?.triggerNativeInstall()) return;
            window.pocketInstall?.openGuide();
          };
          paste.onclick = async () => {
            await pasteUnlockCode(input, navigator.clipboard);
          };
          window.addEventListener?.('appinstalled', () => {
            install.hidden = true;
            const done = element('purchaseInstallDone');
            if (done) {
              done.hidden = false;
              localizeLicenseGate();
            }
          });
        }
        gate.hidden = false;
        const showError = error => {
          licenseError = error?.code || error;
          if (typeof licenseErrorMessage !== 'undefined') licenseErrorMessage = error?.message || '';
          localizeLicenseGate();
        };
        const navigate = (edition, enterKey = false) => {
          const url = new URL(window.location.href);
          url.searchParams.delete('edition');
          url.searchParams.set('bot', edition);
          if (enterKey) url.searchParams.set('key-entry', '1');
          else url.searchParams.delete('key-entry');
          window.location.assign(url.href);
        };
        for (const id of editions) {
          element('pwaBot-' + id).onclick = () => {
            if (!busy && (id !== card.id || addingKey)) navigate(id);
          };
        }
        element('pwaKeyButton').onclick = () => {
          const menu = element('pwaMenu');
          if (menu) menu.open = false;
          if (busy) return;
          if (gate.hidden) navigate(card.id, true);
          else if (addingKey) navigate(card.id);
          else input.focus();
        };
        const unlock = async selected => {
          const receipt = await unlockReceipt(store, selected.id);
          ({workspace, workspaceLoaded} = await workspaceForEdition(store, selected.id));
          activeEdition = selected.id;
          element('pwaToolbar').hidden = false;
          await onReady(selected, workspace, receipt?.copy_number);
          const chatNotice = element('pwaChatNotice');
          if (chatNotice) chatNotice.hidden = false;
          if (addingKey) {
            const url = new URL(window.location.href);
            url.searchParams.delete('key-entry');
            window.history.replaceState(null, '', url);
            delete keyButton.dataset.cancel;
            if (typeof localizeKeyButton === 'function') localizeKeyButton();
          }
          input.value = '';
          gate.hidden = true;
          document.documentElement.classList.remove('pocket-locked');
          if (typeof renderPwaNudge === 'function') renderPwaNudge(selected.id);
        };
        let busy = false;
        let interacted = false;
        const setBusy = value => { busy = select.disabled = value; };

        const submit = element('licenseSubmit');
        const setUnlocking = value => {
          submit.disabled = value;
          submit.toggleAttribute('data-unlocking', value);
          if (value && typeof unlockingLabel === 'function') submit.textContent = unlockingLabel();
          if (!value) localizeLicenseGate();
        };

        const runActivation = async key => {
          setBusy(true);
          setUnlocking(true);
          showError('');
          try {
            const deviceId = await stableDeviceId(store, () => window.localStorage, () => window.crypto.randomUUID());
            const error = await activate(store, window.fetch.bind(window), {key, edition: card.id, deviceId, platform});
            if (!error) {
              navigator.storage?.persist?.().catch(() => {});
              await unlock(card);
              if (typeof celebrateUnlock === 'function') celebrateUnlock();
              return;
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
          finally { setBusy(false); setUnlocking(false); }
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
            if (await hasUnlock(store, card.id)) {
              await store.rememberEdition(card.id);
              return await unlock(card);
            }
          } catch { showError('storage'); }
          finally { setBusy(false); }
        };

        element('licenseForm').onsubmit = async event => {
          event.preventDefault();
          if (busy) return showError('busy');
          interacted = true;
          if (typeof prepareUnlockSound === 'function') prepareUnlockSound();
          return runActivation(input.value);
        };

        element('licenseSubmit').disabled = false;
        showError('');
        let unlockedNow = false;
        try {
          const restored = initialKey || addingKey ? undefined : await unlockedEdition(store, requestedEdition, card.id);
          if (restored && !interacted) {
            setBusy(true);
            card = cardFor(restored);
            select.value = card.id;
            applyEdition(card);
            if (editions.includes(requestedEdition) &&
                restored !== canonicalEdition(await store.get('last-edition'))) await store.rememberEdition(restored);
            await unlock(card);
            unlockedNow = true;
            if (navigator.onLine !== false) {
              const edition = card.id;
              Promise.resolve().then(async () => {
                const key = await store.get('license:' + edition);
                if (!key) return;
                const deviceId = await stableDeviceId(store, () => window.localStorage, () => window.crypto.randomUUID());
                const error = await activate(store, window.fetch.bind(window),
                  {key, edition, deviceId, platform: activationPlatform(navigator), verifyOnly: true});
                if (!['invalid', 'refunded'].includes(error) || await store.get('license:' + edition) !== key) return;
                await store.revokeUnlock(edition);
                if (activeEdition === edition) navigate(edition);
              }).catch(() => {});
            }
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
      async chatCredentials() {
        const edition = activeEdition;
        if (!edition) return;
        const license_key = await store.get('license:' + edition).catch(() => undefined);
        if (typeof license_key !== 'string' || !license_key) return;
        const device_id = await stableDeviceId(store, () => window.localStorage, () => window.crypto.randomUUID());
        return {edition, license_key, device_id};
      },
    };
  }

  if (typeof module !== 'undefined') module.exports = {
    createStore, stableDeviceId, activate, hasUnlock, unlockedEdition, workspaceForEdition, editions, manifestPath, canonicalEdition,
    normalizePathname, isWebEntryPath, extractInitialKey, clearStaleServiceWorkers, installControl, pasteUnlockCode,
  };
  else if (isWebEntryPath(window.location.pathname)) {
    document.documentElement.classList.add('pocket-web-app', 'pocket-locked');
    window.pocketPwa = mount(window);
    if (window.addEventListener) {
      window.addEventListener('DOMContentLoaded', () => installControl(window), {once: true});
    }
  }
})();
