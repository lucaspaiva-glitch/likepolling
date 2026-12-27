function createPocketUpdater({bridge, online, render, beforeInstall, previewVersion}) {
  let phase = 'idle';
  let version;
  let directApk = false;
  const normalizedVersion = value =>
    typeof value === 'string' && /^v?\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(value)
      ? value.replace(/^v/, '') : null;

  function showReady(value, apkUrl) {
    version = normalizedVersion(value);
    directApk = typeof apkUrl === 'string';
    phase = version ? 'ready' : 'idle';
    if (version) render({phase, version, directApk});
  }

  return {
    async check() {
      if (phase !== 'idle') return;
      if (!bridge.available) {
        showReady(previewVersion);
        return;
      }
      if (!online()) return;
      phase = 'checking';
      let update;
      try {
        update = await bridge.updater_check();
      } catch {}
      if (online()) showReady(update?.version, update?.apk_url);
      else phase = 'idle';
    },
    offline() {
      if (phase !== 'ready') return;
      phase = 'idle';
      render({phase});
    },
    dismiss() {
      if (phase !== 'ready') return;
      phase = 'dismissed';
      render({phase});
    },
    async install() {
      if (phase !== 'ready' || !bridge.available || !online()) return;
      if (directApk) {
        phase = 'opening';
        render({phase});
        try {
          await bridge.updater_install();
          phase = 'dismissed';
        } catch {
          phase = 'idle';
        }
        render({phase});
        return;
      }
      phase = 'downloading';
      render({phase});
      let unlisten;
      try {
        unlisten = await bridge.onUpdateProgress(({percent}) => {
          if (phase !== 'downloading') return;
          render({phase, percent: Number.isInteger(percent) && percent >= 0 && percent <= 100 ? percent : null});
        });
      } catch {}
      try {
        await beforeInstall();
        await bridge.updater_install();
        phase = 'restarting';
      } catch {
        phase = 'dismissed';
      } finally {
        unlisten?.();
        render({phase});
      }
    }
  };
}

function startPocketUpdater() {
  const banner = document.getElementById('updateBanner');
  const status = document.getElementById('updateStatus');
  const actions = document.getElementById('updateActions');
  const install = document.getElementById('updateInstall');
  const later = document.getElementById('updateLater');
  const progress = document.getElementById('updateProgress');
  const updater = createPocketUpdater({
    bridge: pocketBridge,
    online: () => navigator.onLine !== false,
    beforeInstall: () => nativeSave,
    previewVersion: new URLSearchParams(window.location.search).get('previewUpdate'),
    render({phase, version, percent, directApk}) {
      const ready = phase === 'ready';
      const downloading = phase === 'downloading';
      banner.hidden = !(ready || downloading || phase === 'restarting');
      actions.hidden = install.disabled = later.disabled = !ready;
      if (ready) install.textContent = directApk ? 'Download APK' : 'Update & restart';
      progress.hidden = !downloading;
      if (downloading && percent != null) progress.value = percent;
      else progress.removeAttribute('value');
      status.textContent = ready ? 'Update ready · v' + version
        : downloading ? 'Downloading…' + (percent == null ? '' : ' ' + percent + '%')
          : phase === 'restarting' ? 'Restarting…' : '';
    }
  });
  install.addEventListener('click', updater.install);
  later.addEventListener('click', updater.dismiss);
  if (pocketBridge.available) {
    window.addEventListener('online', updater.check);
    window.addEventListener('offline', updater.offline);
  }
  void updater.check();
}
