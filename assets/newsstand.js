(function () {
  'use strict';
  const T = (s) => window.LP_I18N?.t(s) || s;
  const cta = document.getElementById('ns-cta');
  const buyUrl = window.LP_POCKET_BOT_URL;
  if (buyUrl) {
    document.querySelectorAll('[data-pb-buy]').forEach((link) => {
      link.href = `${buyUrl}${buyUrl.includes('?') ? '&' : '?'}utm_source=lp_${link.dataset.pbBuy}`;
    });
  }

  const ticker = document.getElementById('ns-ticker');
  const source = document.getElementById('ns-source');
  const run = document.getElementById('ns-run');
  const motion = document.getElementById('ns-motion');
  const sound = document.getElementById('ns-sound');
  const head = document.getElementById('ns-head');
  const tap = document.getElementById('ns-tap');
  const figures = [...document.querySelectorAll('#ns-tap .featured')];
  const picks = document.querySelectorAll('[data-figure-pick]');
  const thinkingTimers = new WeakMap();
  const pills = [...document.querySelectorAll('[data-persona]')];
  const flows = [...document.querySelectorAll('[data-flow]')];
  const CUE_GAIN = { absorb: 0.35, done: 0.5 };
  const buffers = {};
  let intro;
  let audio;
  let master;
  let soundOn = false;
  let absorbedAt = 0;
  let paused = false;
  let request = 0;

  function stopThinking(figure) {
    clearTimeout(thinkingTimers.get(figure));
    thinkingTimers.delete(figure);
    figure.classList.remove('thinking');
  }

  function think(figure) {
    stopThinking(figure);
    figure.classList.add('thinking');
    thinkingTimers.set(figure, setTimeout(() => stopThinking(figure), 2400));
  }

  function stopIntro() {
    if (!intro) return;
    const { clip, figure } = intro;
    intro = null;
    clip.pause();
    clip.currentTime = 0;
    stopThinking(figure);
    tap.setAttribute('aria-pressed', 'false');
  }

  function playIntro(figure) {
    const clip = new Audio();
    clip.playsInline = true;
    clip.setAttribute('playsinline', '');
    clip.preload = 'auto';
    const finish = () => { if (intro?.clip === clip) stopIntro(); };
    clip.addEventListener('ended', finish);
    clip.addEventListener('error', finish);
    clip.src = `/assets/audio/intro_${figure.dataset.figure}.mp3`;
    intro = { clip, figure };
    stopThinking(figure);
    figure.classList.add('thinking');
    tap.setAttribute('aria-pressed', 'true');
    try {
      clip.play().catch(finish);
    } catch { finish(); }
  }

  function label() {
    motion.textContent = T(paused ? 'Play' : 'Pause');
    motion.setAttribute('aria-label', T(paused ? 'Play motion' : 'Pause motion'));
    motion.setAttribute('aria-pressed', String(paused));
  }

  try { soundOn = localStorage.getItem('lp:sound') === '1'; } catch { /* private mode */ }

  function buffer(name) {
    buffers[name] ||= fetch(`/assets/audio/bubble_${name}.mp3`)
      .then((response) => response.arrayBuffer())
      .then((data) => audio.decodeAudioData(data));
    return buffers[name];
  }

  // Only call from a click: browsers unlock audio on a user gesture.
  async function playCue(name) {
    try {
      if (!audio) {
        const Context = window.AudioContext || window.webkitAudioContext;
        audio = new Context();
        master = audio.createGain();
        master.gain.value = 0.55;
        master.connect(audio.destination);
      }
      const resumed = audio.resume();
      const data = await buffer(name);
      await resumed;
      const source = audio.createBufferSource();
      const gain = audio.createGain();
      gain.gain.value = CUE_GAIN[name];
      source.buffer = data;
      source.connect(gain);
      gain.connect(master);
      source.start();
    } catch { delete buffers[name]; }
  }

  function showTicker(hasTicker) {
    ticker.hidden = !hasTicker;
    (hasTicker ? motion.parentNode : head).append(sound);
  }

  function copy(rows, total, hidden) {
    const list = document.createElement('ul');
    list.className = 'ns-copy';
    if (hidden) list.setAttribute('aria-hidden', 'true');
    const percent = new Intl.NumberFormat(window.LP_I18N?.locale() || 'en-US', { style: 'percent', maximumFractionDigits: 1 });
    list.append(...rows.map((row) => {
      const item = document.createElement('li');
      const share = document.createElement('b');
      share.textContent = percent.format(row.count / total);
      item.append(`${T(row.label)} `, share);
      return item;
    }));
    return list;
  }

  async function load() {
    const current = ++request;
    const country = window.LP_I18N?.country || 'US';
    showTicker(false);
    label();
    let rows = [];
    try {
      const response = await fetch(`/api/share-bars?country=${encodeURIComponent(country)}`);
      if (response.ok) rows = (await response.json()).video || [];
    } catch { /* the ticker stays hidden */ }
    const total = rows.reduce((sum, row) => sum + row.count, 0);
    if (current !== request || !total) return;
    const place = new Intl.DisplayNames([window.LP_I18N?.locale() || 'en-US'], { type: 'region' }).of(country);
    source.textContent = `${T('Video share by category')} · ${place} · ${T("According to YouTube's trending chart")}`;
    run.replaceChildren(copy(rows, total), copy(rows, total, true));
    run.style.setProperty('--duration', `${Math.max(24, rows.length * 4)}s`);
    showTicker(true);
  }

  motion.addEventListener('click', () => {
    paused = !paused;
    ticker.classList.toggle('paused', paused);
    label();
  });
  sound.setAttribute('aria-pressed', String(soundOn));
  sound.addEventListener('click', () => {
    soundOn = !soundOn;
    sound.setAttribute('aria-pressed', String(soundOn));
    try { localStorage.setItem('lp:sound', soundOn ? '1' : '0'); } catch { /* private mode */ }
  });
  tap.addEventListener('click', () => {
    const figure = figures.find((item) => !item.hidden);
    const wasPlaying = intro?.figure === figure;
    stopIntro();
    if (figure && !wasPlaying) playIntro(figure);
  });
  picks.forEach((pick) => pick.addEventListener('click', () => {
    const selected = figures.find((figure) => figure.dataset.figure === pick.dataset.figurePick);
    if (!selected) return;
    if (intro && intro.figure !== selected) stopIntro();
    figures.forEach((figure) => { figure.hidden = figure !== selected; });
    picks.forEach((button) => button.setAttribute('aria-pressed', String(button === pick)));
    if (!intro) think(selected);
  }));
  document.querySelectorAll('.search-zone .peek').forEach((peek) => {
    peek.addEventListener('click', () => think(peek));
  });
  pills.forEach((pill) => pill.addEventListener('click', () => {
    pills.forEach((other) => other.setAttribute('aria-pressed', String(other === pill)));
    flows.forEach((flow) => { flow.hidden = flow.dataset.flow !== pill.dataset.persona; });
    if (soundOn && Date.now() - absorbedAt >= 200) {
      absorbedAt = Date.now();
      playCue('absorb');
    }
  }));
  cta.addEventListener('click', () => { if (soundOn) playCue('done'); });
  document.addEventListener('lp:lang', () => {
    load();
  });
  load();
})();
