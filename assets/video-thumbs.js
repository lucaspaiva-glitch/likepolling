// Shared by every video section: the views/hour badge and the hover preview.
// Hovering a thumbnail with a mouse plays the video muted inside it (YouTube's own
// player); on touch screens the thumbnail on the middle line of the screen plays while
// scrolling, and a tap opens the video. Only one preview plays at a time.
(function () {
  const SEL = '.ytt-cth, .ymu-cth, .ysh-cth, .ci-th, .lp-rth, .gaming-thumb';
  const TITLE_SEL = '.ymu-ctt, .ymu-vt, .ytt-ctt, .ytt-vt, .ysh-ctt, .ysh-vt, .gaming-title, .ci-vt';

  window.lpVph = (views, publishedAt, asOf) => {
    const h = (Date.parse(asOf || Date.now()) - Date.parse(publishedAt)) / 3600000;
    return views == null || !(h > 0) ? null : Math.max(0, Math.round(Number(views) / Math.max(h, 1)));
  };

  // Card thumbnails: the browser picks a 640px or 1280px WebP for the card's size instead of always
  // loading the 1280px JPEG (up to 400 KB each). Phones crop the wide picture into a tall 9:16
  // frame, so they still get the 1280px one. Falls back to JPEG, then to the 480px picture.
  const yt = (id, k, webp) => webp ? `https://i.ytimg.com/vi_webp/${id}/${k}.webp` : `https://i.ytimg.com/vi/${id}/${k}.jpg`;
  const thumbSet = (id, webp) => `${yt(id, 'sddefault', webp)} 640w, ${yt(id, 'maxresdefault', webp)} 1280w`;
  window.lpThumb = (videoId) => {
    const id = encodeURIComponent(videoId);
    return `src="${yt(id, 'hqdefault')}" srcset="${thumbSet(id, true)}" sizes="(max-width: 560px) 960px, 400px" data-v="${id}" onerror="lpThumbRetry(this)" onload="if(this.naturalWidth<=120)lpThumbRetry(this)"`;
  };
  window.lpThumbRetry = (img) => {
    const n = Number(img.dataset.f || 0);
    img.dataset.f = n + 1;
    if (n === 0) img.srcset = thumbSet(img.dataset.v, false);
    else if (n === 1) { img.removeAttribute('srcset'); img.src = yt(img.dataset.v, 'hqdefault'); }
    else img.parentElement.classList.add('lp-nothumb');
  };

  // Talks to a YouTube embed (enablejsapi=1): onInfo gets each state update.
  const ytSend = (f, func, args = []) =>
    f.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  const ytWatch = (f, onInfo, onReady) => {
    let poll = 0, heard = false;
    const onMsg = (e) => {
      if (e.source !== f.contentWindow) return;
      if (!f.isConnected) return stop();
      let d; try { d = JSON.parse(e.data); } catch { return; }
      if (d?.event === 'onReady') onReady?.();
      if (d && d.info) { heard = true; onInfo(d.info, stop); }
    };
    const stop = () => { clearInterval(poll); removeEventListener('message', onMsg); };
    addEventListener('message', onMsg);
    f.addEventListener('load', () => {
      let n = 0;
      const hello = () => {
        if (!f.isConnected || ++n > 60) return stop();
        if (heard && n > 4) return clearInterval(poll);
        f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
      };
      hello(); poll = setInterval(hello, 250);
    }, { once: true });
    return stop;
  };

  // YouTube draws its own play/pause controls for the first ~3.5s of playback.
  const CONTROLS_GONE = 3.7;
  const PREVIEW_START = .15;
  // Returns a function that stops listening (call it when the preview is removed early).
  window.lpWhenPlaying = (f, cb, at = CONTROLS_GONE) =>
    ytWatch(f, (info, stop) => { if (info.currentTime >= at) { stop(); cb(); } });

  const css = document.createElement('style');
  css.textContent = `
.lp-vph { position: absolute; right: 6px; top: 6px; z-index: 2; padding: 3px 5px; border: 1px solid rgba(255,42,60,.6); border-radius: 3px; background: #7f000a; color: #fff; font: 700 10px/1 ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace; font-style: normal; letter-spacing: .04em; pointer-events: none; }
.lp-vph-t { display: block; margin-top: 4px; color: var(--red, #b0000e); font: 650 11px/1 ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
/* Rendered 4x larger and scaled down, so YouTube's own buttons shrink; 10% overscan hides its title bar and logo. */
.lp-prev { position: absolute; left: -10%; top: -10%; z-index: 1; width: 480%; height: 480%; transform: scale(.25); transform-origin: 0 0; border: 0; background: #000; pointer-events: none; opacity: 0; transition: opacity .25s; }
.lp-prev.on { opacity: 1; }
.lp-prev.lp-parked { position: fixed; left: 0; top: 0; width: 1px; height: 1px; visibility: hidden; }
.lp-preview-fallback { position: absolute; inset: auto 0 0; z-index: 3; padding: 5px; background: #171717; color: #fff; text-align: center; font: 600 12px/1.2 system-ui, sans-serif; pointer-events: none; }
.lp-hold.sponsor { position: absolute; inset: 0; z-index: 1; overflow: hidden; pointer-events: none; }
.lp-prev:is(.lp-paused, .lp-inline-hidden), .lp-prev:is(.lp-paused, .lp-inline-hidden) + .lp-veil { opacity: 0; transition: none; }
.lp-prev.lp-inline-hidden ~ .lp-pvc { visibility: hidden; }
/* Keep a hit target in the card above Safari's separately composited video. */
:is(${SEL}):has(> .lp-pvc-touch)::after { content: ''; position: absolute; inset: 0; z-index: 2; }
/* Give YouTube the card's aspect ratio so its captions wrap within the visible player. */
.lp-prev.cc { left: 0; top: 0; width: 200%; height: 200%; transform: scale(.5); }
:has(> .lp-pvc .lp-cc[aria-pressed="true"]) > :is(.ytt-cvw, .ymu-cvw, .ysh-cvw) { top: 28px; bottom: auto; }
/* Soft blur over the centre while YouTube's small start-up controls fade out. */
.lp-veil { position: absolute; left: 32%; top: 28%; z-index: 1; width: 36%; height: 44%; border-radius: 50%; backdrop-filter: blur(7px); -webkit-backdrop-filter: blur(7px); -webkit-mask-image: radial-gradient(closest-side, #000 55%, transparent); mask-image: radial-gradient(closest-side, #000 55%, transparent); pointer-events: none; opacity: 0; transition: opacity .4s; }
.lp-veil.on { opacity: 1; }
.lp-pvc { position: absolute; left: 0; top: 30px; z-index: 3; display: flex; flex-direction: column; gap: 8px; padding: 6px; opacity: 0; visibility: hidden; transition: opacity .2s; }
.lp-pvc.on { opacity: 1; visibility: visible; }
.lp-pvc button { display: grid; place-items: center; width: 38px; height: 38px; padding: 0; border: 1px solid rgba(255,255,255,.25); border-radius: 50%; background: rgba(0,0,0,.6); color: #fff; cursor: pointer; font: 800 12px/1 ui-monospace, 'SF Mono', Menlo, Consolas, monospace; letter-spacing: .02em; }
.lp-pvc button:hover { background: rgba(0,0,0,.85); }
.lp-pvc button[aria-pressed="true"] { border-color: rgba(255,42,60,.8); background: #b0000e; }
.lp-pvc:not(.lp-pvc-touch) .lp-play:not([aria-pressed="true"]) { display: none; }
.lp-home > [data-lp-feed] .lp-pvc.on .lp-play { display: grid; }
.lp-pvc svg { width: 18px; height: 18px; }
${SEL.split(', ').map((s) => `${s} > b, ${s} > i:not(.lp-vph)`).join(', ')} { z-index: 2; }
.ci-th { position: relative; overflow: hidden; border-radius: 8px; }
/* Lower-ranked rows: a smaller screen with the same preview. Rank badge shows only where the rank column is hidden. */
.lp-rth { position: relative; flex: none; display: block; width: 144px; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 7px; background: #f2f2f2; }
.lp-rth img { display: block; width: 100%; height: 100%; object-fit: cover; transition: transform .2s; }
a:hover > .lp-rth img { transform: scale(1.04); }
.lp-rth > b { display: none; position: absolute; left: 5px; top: 5px; padding: 3px 4px; border: 1px solid rgba(255,42,60,.6); border-radius: 3px; background: #7f000a; color: #fff; font: 700 10px/1 ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace; }
.lp-rth-s { width: 63px; aspect-ratio: 9 / 16; background: #111; }
.lp-rth .lp-pvc { left: 0; top: auto; bottom: 0; flex-direction: row; gap: 6px; padding: 4px; }
.lp-rth .lp-pvc button { width: 30px; height: 30px; font-size: 10px; }
@media (max-width: 560px) { .lp-rth-s { width: 50px; } }
/* Offscreen playback controls on desktop and touch. */
.lp-np { position: fixed; left: 44px; bottom: 16px; z-index: 58; display: none; align-items: center; gap: 10px; max-width: min(460px, calc(100vw - 88px)); padding: 6px 10px 6px 6px; box-sizing: border-box; border: 1px solid rgba(255,42,60,.45); border-radius: 10px; background: rgba(20,0,4,.94); color: #fff; box-shadow: 0 8px 24px -8px rgba(60,0,6,.5); }
.lp-np.on { display: flex; }
.lp-np-slot { position: relative; flex: none; display: block; width: 64px; height: 36px; overflow: hidden; border-radius: 5px; background: #000; cursor: pointer; }
.lp-np-slot img { display: block; width: 100%; height: 100%; object-fit: cover; }
.lp-np-meta { flex: 1; min-width: 0; max-width: 210px; display: flex; align-items: center; gap: 7px; cursor: pointer; }
.lp-np-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 600 12.5px/1.25 system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #fff; }
.lp-np i { flex: none; display: flex; align-items: flex-end; gap: 2px; height: 12px; }
.lp-np i b { width: 3px; height: 100%; border-radius: 1px; background: #ff2a3c; transform-origin: bottom; animation: lp-eq .9s ease-in-out infinite alternate; }
.lp-np i b:nth-child(2) { animation-delay: -.3s; } .lp-np i b:nth-child(3) { animation-delay: -.6s; }
.lp-np.paused i b { animation-play-state: paused; opacity: .45; }
@keyframes lp-eq { from { transform: scaleY(.3); } to { transform: scaleY(1); } }
@media (prefers-reduced-motion: reduce) { .lp-np i b { animation: none; } }
.lp-np-ctl { flex: none; display: flex; align-items: center; gap: 5px; }
.lp-np button { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 1px solid rgba(255,255,255,.22); border-radius: 50%; background: rgba(255,255,255,.12); color: #fff; cursor: pointer; }
.lp-np button:hover { background: rgba(255,255,255,.24); }
.lp-np button.lp-np-slot { width: 64px; height: 36px; border: 0; border-radius: 5px; background: #000; }
.lp-np.lp-np-touch button.lp-np-slot { width: 56px; height: 32px; }
.lp-np button:disabled { opacity: .35; cursor: default; }
.lp-np button.lp-np-snd[aria-pressed="true"] { border-color: rgba(255,42,60,.8); background: #b0000e; }
.lp-np button.lp-np-snd[aria-pressed="true"]:hover { background: #7f000a; }
.lp-np svg { width: 14px; height: 14px; }
.lp-np.lp-np-touch { left: 0; right: 0; bottom: 0; max-width: none; gap: 8px; padding: 8px 10px calc(8px + env(safe-area-inset-bottom, 0px)); border-radius: 0; border-left: 0; border-right: 0; border-bottom: 0; background: rgba(20,0,4,.96); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
.lp-np.lp-np-touch .lp-np-slot { width: 56px; height: 32px; }
.lp-np.lp-np-touch .lp-np-meta { max-width: none; gap: 6px; }
.lp-np.lp-np-touch .lp-np-title { font-size: 13px; }
.lp-np.lp-np-touch .lp-np-ctl { gap: 6px; }
.lp-np.lp-np-touch button { width: 32px; height: 32px; }
body.lp-np-pad { padding-bottom: calc(64px + env(safe-area-inset-bottom, 0px)); }`;
  document.head.appendChild(css);

  const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
  // Long enough that sweeping the mouse across thumbnails doesn't load a YouTube player for each one.
  const DELAY = 250;
  const HOVER_DELAY = 100;
  const FALLBACK_DELAY = 6000;
  const ICON_MUTED = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 4V5L7 9H3z"/><path d="M16 9l5 6m0-6l-5 6" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>';
  const ICON_SOUND = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 4V5L7 9H3z"/><path d="M15.5 8.5a5 5 0 010 7M18 6a8.5 8.5 0 010 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>';
  const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
  const ICON_PREV = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>';
  const ICON_NEXT = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>';
  // Remembered while the page is open, so the next preview starts the same way.
  const pref = { sound: false, cc: false };
  const playerState = { cardId: null, mode: 'stopped' };
  let box = null, timer = 0, warmed = false, unwatch = null, dog = 0, activated = false;
  let pendingMount = null, pendingAdvance = null;
  let desktopPlayer = null, parked = null, fallback = null, fallbackTimer = 0;
  let captions = null, paused = false, activeFrame = null, activeSnd = null, activePlay = null;
  let trackDur = 0, trackLastT = -1, trackEnded = false;
  let candidate = null, flipTimer = 0;
  let checkTouch = () => {};
  let onPreviewScroll = () => {};
  const revealedRows = new WeakSet();
  const readyFrames = new WeakSet();
  const VIDEO_ROWS = '.ytt-cards, .ymu-cards, .nw-shorts .nw-feed.ysh, .gaming-videos';
  const ROWS = `${VIDEO_ROWS}, .nw-front.nw-ranked .nw-feed-wrap, .lp-home > [data-lp-feed] [data-lp-deck]`;
  const isHomeFeed = (el) => Boolean(el?.closest?.('.lp-home > [data-lp-feed]'));
  const suppressedDecks = new WeakSet();
  const deckOf = (el) => el?.closest?.('.lp-home > [data-lp-feed] [data-lp-deck]');
  const deckBusy = (deck) => (window.lpHomeFeed?.deckState?.(deck) ?? 'IDLE') !== 'IDLE';
  window.lpSuppressDeckPreview = (deck) => {
    suppressedDecks.add(deck);
    if (deckOf(box) === deck && !activated && !loud()) stop();
  };
  for (const event of ['pointerdown', 'pointermove', 'touchstart', 'wheel']) {
    addEventListener(event, (e) => {
      const deck = deckOf(e.target);
      if (deck) suppressedDecks.delete(deck);
    }, { capture: true, passive: true });
  }
  let lastScrollY = window.scrollY;
  const idOf = (el) => {
    const img = el?.querySelector?.('img');
    const id = img?.dataset?.v;
    return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : img?.src?.match(/\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\//)?.[1];
  };
  const titleOf = (el) => {
    const card = el?.closest?.('a, li, tr, article') || el?.parentElement;
    const node = card?.querySelector?.(TITLE_SEL);
    return (node?.textContent || card?.getAttribute?.('title') || card?.getAttribute?.('aria-label') || el?.querySelector?.('img')?.alt || '').trim();
  };
  function visibleRatio(el) {
    if (!el?.isConnected || !el.getBoundingClientRect) return 0;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return 0;
    const row = el.closest?.(ROWS)?.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
    const width = Math.min(r.right, row?.right ?? Infinity, left + (viewport?.width ?? innerWidth)) - Math.max(r.left, row?.left ?? -Infinity, left);
    const height = Math.min(r.bottom, row?.bottom ?? Infinity, top + (viewport?.height ?? innerHeight)) - Math.max(r.top, row?.top ?? -Infinity, top);
    return Math.max(0, width) * Math.max(0, height) / (r.width * r.height);
  }
  const inView = (el) => visibleRatio(el) > 0;
  function warm() {
    if (warmed) return;
    warmed = true;
    for (const h of ['https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://i.ytimg.com']) {
      if (document.head.querySelector?.(`link[rel="preconnect"][href="${h}"]`)) continue;
      const l = document.createElement('link');
      l.rel = 'preconnect'; l.href = h; l.crossOrigin = '';
      document.head.appendChild(l);
    }
  }
  let sponsorHold = null;
  function clearFallback() {
    clearTimeout(fallbackTimer);
    fallbackTimer = 0;
    fallback?.remove();
    fallback = null;
  }
  function waitForPreview(el, f) {
    clearFallback();
    fallbackTimer = setTimeout(() => {
      fallbackTimer = 0;
      if (box !== el || f !== activeFrame || !el.isConnected) return;
      fallback = document.createElement('span');
      fallback.className = 'lp-preview-fallback';
      const message = 'Open on YouTube';
      fallback.textContent = window.LP_I18N?.t(message) || message;
      el.querySelector('img')?.after(fallback);
      checkTouch();
    }, FALLBACK_DELAY);
  }
  function stop(keepDesktop = false, keepDock = false) {
    clearTimeout(timer);
    pendingMount = pendingAdvance = null;
    clearTimeout(flipTimer);
    flipTimer = 0;
    candidate = null;
    clearInterval(dog);
    clearFallback();
    if (keepDesktop && !isHomeFeed(box) && desktopPlayer && readyFrames.has(activeFrame) && activeFrame.isConnected && document.body.moveBefore) {
      ytSend(activeFrame, 'mute');
      ytSend(activeFrame, 'pauseVideo');
      activeFrame.classList.remove('on');
      activeFrame.classList.add('lp-parked');
      document.body.moveBefore(activeFrame, null);
      parked = desktopPlayer;
    } else if (unwatch) unwatch();
    unwatch = null;
    desktopPlayer = null;
    if (!keepDesktop && parked) { parked.dispose(); parked = null; }
    if (captions) { captions.stop(); captions = null; }
    if (box) box.querySelectorAll('.lp-prev, .lp-veil, .lp-pvc').forEach((n) => n.remove());
    if (sponsorHold) { sponsorHold.remove(); sponsorHold = null; }
    box = null;
    activated = false;
    paused = false;
    activeFrame = null;
    activeSnd = null;
    activePlay = null;
    trackDur = 0;
    trackLastT = -1;
    trackEnded = false;
    if (!keepDock) {
      playerState.cardId = null;
      playerState.mode = 'stopped';
      hideBar();
    }
  }
  let np = null;
  window.lpStopPreviewIn = (container) => {
    if (box && container.contains(box)) stop();
  };
  function bar() {
    if (np) return np;
    np = document.createElement('div');
    np.className = mouse ? 'lp-np' : 'lp-np lp-np-touch';
    np.setAttribute('role', 'region');
    np.setAttribute('aria-label', 'Now playing');
    np.innerHTML = `<button type="button" class="lp-np-slot" aria-label="Back to the video" title="Back to the video"><img alt=""></button><span class="lp-np-meta" title="Back to the video"><i aria-hidden="true"><b></b><b></b><b></b></i><span class="lp-np-title" data-no-i18n></span></span><span class="lp-np-ctl"><button type="button" class="lp-np-prev" aria-label="Previous video" title="Previous video">${ICON_PREV}</button><button type="button" class="lp-np-play" aria-label="Pause" title="Pause">${ICON_PAUSE}</button><button type="button" class="lp-np-next" aria-label="Next video" title="Next video">${ICON_NEXT}</button><button type="button" class="lp-np-snd" aria-pressed="true" aria-label="Mute" title="Mute">${ICON_SOUND}</button></span>`;
    np.addEventListener('click', (e) => {
      if (!box) return;
      const b = e.target.closest('button');
      if (b && !b.classList.contains('lp-np-slot')) {
        e.preventDefault(); e.stopPropagation();
        if (b.classList.contains('lp-np-prev')) stepTrack(-1);
        else if (b.classList.contains('lp-np-next')) stepTrack(1);
        else if (b.classList.contains('lp-np-play')) togglePause();
        else if (b.classList.contains('lp-np-snd') && activeFrame) {
          if (sponsorHold) {
            pref.sound = false;
            ytSend(activeFrame, 'mute');
            stop();
            return;
          }
          pref.sound = !loud();
          applySound(activeFrame, activeSnd);
        }
        return;
      }
      box.scrollIntoView?.({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        block: 'center', inline: 'center',
      });
    });
    document.body.appendChild(np);
    return np;
  }
  function hideBar() {
    if (np) {
      np.dataset.lpPlayerMode = playerState.mode;
      np.classList.remove('on', 'paused');
    }
    document.body?.classList?.remove('lp-np-pad');
  }
  function syncBar() {
    paintPlay(activePlay);
    if (!box) return;
    const ready = activeFrame?.classList.contains('on');
    if (sponsorHold) playerState.mode = loud() ? 'docked' : 'inline';
    else if (!activated) playerState.mode = 'inline';
    else if (ready) {
      const ratio = visibleRatio(box);
      if (playerState.mode === 'inline' && ratio < .25) playerState.mode = 'docked';
      else if (playerState.mode === 'docked' && ratio > .60) playerState.mode = 'inline';
    }
    activeFrame?.classList.toggle('lp-inline-hidden', playerState.mode === 'docked' && !sponsorHold);
    if (playerState.mode !== 'docked') return hideBar();
    const b = bar();
    b.dataset.lpPlayerMode = playerState.mode;
    const img = b.querySelector('.lp-np-slot img') || b.querySelector('img');
    const poster = box.querySelector('img');
    const src = poster?.currentSrc || poster?.src || '';
    if (img && img.getAttribute('src') !== src) img.setAttribute('src', src);
    const titleEl = b.querySelector('.lp-np-title');
    const title = titleOf(box) || 'Playing';
    if (titleEl && titleEl.textContent !== title) titleEl.textContent = title;
    const playBtn = b.querySelector('.lp-np-play');
    paintPlay(playBtn);
    paintSound(b.querySelector('.lp-np-snd'), loud());
    const hasSiblings = Boolean(stepOf(box, 1));
    const prevBtn = b.querySelector('.lp-np-prev');
    const nextBtn = b.querySelector('.lp-np-next');
    if (prevBtn) prevBtn.disabled = !hasSiblings;
    if (nextBtn) nextBtn.disabled = !hasSiblings;
    b.classList.toggle('paused', paused);
    b.classList.add('on');
    document.body?.classList?.toggle('lp-np-pad', Boolean(sponsorHold));
  }
  function paintPlay(b) {
    if (!b || b.getAttribute('aria-pressed') === String(paused)) return;
    b.innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
    b.title = b.ariaLabel = paused ? 'Resume' : 'Pause';
    b.setAttribute('aria-pressed', String(paused));
  }
  function togglePause() {
    const f = activeFrame;
    if (!f || !box) return;
    paused = !paused;
    if (!paused) activated = true;
    if (!sponsorHold) f.classList.toggle('lp-paused', paused);
    ytSend(f, paused ? 'pauseVideo' : 'playVideo');
    syncBar();
  }
  function paintSound(b, on) {
    if (!b) return;
    if (b.getAttribute('aria-pressed') === String(on)) return;
    b.innerHTML = on ? ICON_SOUND : ICON_MUTED;
    b.setAttribute('aria-pressed', String(on));
    b.title = b.ariaLabel = on ? 'Mute' : 'Sound on';
  }
  function applySound(f, b) {
    if (pref.sound) { ytSend(f, 'unMute'); ytSend(f, 'setVolume', [100]); } else ytSend(f, 'mute');
    paintSound(b, pref.sound);
    syncBar();
  }
  function previewCaptions(f, button) {
    let enabled = false, portrait = false, retries = [], fontSize;
    const stop = () => { retries.forEach(clearTimeout); retries = []; };
    const size = (force) => {
      if (!enabled) return;
      const { width, height } = f.getBoundingClientRect();
      if (!width || !height) return;
      // YouTube bases caption size on the player width, with larger type for portrait video in a tall player.
      const atDefault = Math.min(width, height * 16 / 9) / (height > width && portrait ? 30 : 40);
      const target = Math.min(16, Math.max(14.5, 18 - width / 200));
      const option = Math.max(-3.5, Math.min(8, (target / atDefault - 1) * 4));
      if (force || option !== fontSize) ytSend(f, 'setOption', ['captions', 'fontSize', option]);
      fontSize = option;
    };
    const refresh = () => {
      stop();
      if (!enabled) return;
      ytSend(f, 'loadModule', ['captions']);
      size(true);
      // The module and its track can arrive after playback starts. Let YouTube pick the
      // available track (including auto-generated), then reapply the size as it loads.
      retries = [250, 750, 1750, 3500].map((delay) => setTimeout(() => {
        if (delay === 250) ytSend(f, 'loadModule', ['captions']);
        size(true);
      }, delay));
    };
    return {
      stop, refresh, size,
      update(info) {
        const rect = info.videoContentRect;
        if (!rect?.width || !rect.height) return;
        const next = rect.height > rect.width;
        if (next !== portrait) { portrait = next; size(); }
      },
      toggle(on) {
        enabled = on;
        f.classList.toggle('cc', on);
        button.setAttribute('aria-pressed', String(on));
        button.title = button.ariaLabel = on ? 'Subtitles off' : 'Subtitles on';
        if (on) refresh();
        else { stop(); ytSend(f, 'unloadModule', ['captions']); }
      },
    };
  }
  function start(el, wait = DELAY, immediate = false, startUnmuted = immediate && pref.sound) {
    const id = idOf(el);
    if (!id) return;
    box = el;
    playerState.cardId = id;
    if (playerState.mode === 'stopped') playerState.mode = 'inline';
    warm();
    const mount = () => {
      if (box !== el) return;
      if (parked && !isHomeFeed(el) && el.moveBefore) {
        const player = parked;
        parked = null;
        player.resume(el, id, startUnmuted);
        return;
      }
      if (parked) { parked.dispose(); parked = null; }
      const f = document.createElement('iframe');
      f.className = 'lp-prev';
      f.tabIndex = -1;
      f.setAttribute('aria-hidden', 'true');
      f.allow = 'autoplay; encrypted-media';
      const loopParam = mouse ? `&loop=1&playlist=${id}` : '';
      f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=${startUnmuted ? 0 : 1}&controls=0&playsinline=1${loopParam}&rel=0&iv_load_policy=3&disablekb=1&cc_load_policy=${pref.cc ? 1 : 0}&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
      activeFrame = f;
      const veil = document.createElement('span');
      veil.className = 'lp-veil';
      const ctl = document.createElement('span');
      ctl.className = mouse ? 'lp-pvc' : 'lp-pvc lp-pvc-touch';
      ctl.innerHTML = '<button type="button" class="lp-snd"></button><button type="button" class="lp-cc">CC</button><button type="button" class="lp-play"></button>';
      const [snd, cc, play] = ctl.children;
      activeSnd = snd;
      activePlay = play;
      paintPlay(play);
      const caption = captions = previewCaptions(f, cc);
      ctl.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        const b = e.target.closest('button');
        if (b === snd) {
          activated = true;
          pref.sound = snd.getAttribute('aria-pressed') !== 'true';
          applySound(f, snd);
        }
        if (b === cc) { pref.cc = !pref.cc; caption.toggle(pref.cc); }
        if (play && b === play) togglePause();
      });
      // With sound on, the preview stays hidden until the unmuted video is really playing. A browser
      // that refuses sound without a tap (phones, mostly) pauses the video instead: it then restarts
      // muted, and the sound button shows off until the visitor taps it.
      let shown = false, tried = 0, blocked = false, ps = -1, muted = !startUnmuted, lastAt = Date.now(), kicks = 0;
      let pendingId = null, pendingState = -1, pendingMuted, matched = false;
      trackDur = 0; trackLastT = -1; trackEnded = false;
      const show = () => { clearFallback(); shown = true; f.classList.add('on'); veil.classList.add('on'); ctl.classList.add('on'); syncBar(); };
      const resumeMuted = () => {
        ytSend(f, 'mute');
        ytSend(f, 'playVideo');
        paintSound(snd, false);
        syncBar();
      };
      // A preview that stops moving (YouTube paused it, often when refusing the sound) is
      // restarted, then restarted muted; if it's still stuck it's removed so no frozen frame stays up.
      const startWatchdog = () => setInterval(() => {
        if (!f.isConnected || !box?.getClientRects().length) { if (box) stop(); return; } // removed, or hidden (sponsor card closed)
        if (document.hidden || paused || !shown || Date.now() - lastAt < 2500) { if (document.hidden || paused) lastAt = Date.now(); return; }
        lastAt = Date.now();
        if (++kicks === 1) ytSend(f, 'playVideo');
        else if (kicks === 2 && np?.classList.contains('on')) stop();
        else if (kicks === 2) { ytSend(f, 'mute'); ytSend(f, 'playVideo'); paintSound(snd, false); }
        else if (box) stop();
      }, 1000);
      if (mouse || isHomeFeed(el)) dog = startWatchdog();
      const detach = ytWatch(f, (info) => {
        const wasReady = readyFrames.has(f);
        readyFrames.add(f);
        if (f !== activeFrame) return;
        if (!wasReady) checkTouch();
        let reportedMuted = info.muted;
        if (f.dataset.pass) {
          if (pendingId !== f.dataset.pass) {
            pendingId = f.dataset.pass;
            pendingState = -1;
            pendingMuted = undefined;
            matched = false;
          }
          if (info.videoData?.video_id && info.videoData.video_id !== pendingId) return;
          if (info.videoData?.video_id === pendingId) matched = true;
          if (typeof info.playerState === 'number') pendingState = info.playerState;
          if (typeof reportedMuted === 'boolean') pendingMuted = reportedMuted;
          if (info.playerState === 2 && !document.hidden && !paused) {
            if (loud()) ytSend(f, 'playVideo');
            else resumeMuted();
          }
          if (!matched || pendingState !== 1 || !(info.currentTime > PREVIEW_START)) return;
          clearFallback();
          delete f.dataset.pass;
          pendingId = null;
          ps = pendingState;
          reportedMuted = pendingMuted;
          if (pref.sound && loud() && (reportedMuted ?? muted)) applySound(f, snd);
          caption.refresh();
        }
        caption.update(info);
        if (typeof info.duration === 'number' && info.duration > 0) trackDur = info.duration;
        // Sound on (desktop and touch): when the video ends the next one in the section plays in ranking order.
        if (!trackEnded && !paused && box && pref.sound && muted === false && shown &&
            (info.playerState === 0 || (trackDur && trackLastT > trackDur - 1.5 && info.currentTime < 1))) {
          const nx = stepOf(box, 1);
          if (nx) {
            trackEnded = true;
            if (deckBusy(deckOf(box)) || deckBusy(deckOf(nx))) {
              pendingAdvance = nx;
              return;
            }
            return changeTrack(nx, true, true);
          }
        }
        if (typeof info.currentTime === 'number' && info.currentTime !== trackLastT) { trackLastT = info.currentTime; lastAt = Date.now(); kicks = 0; }
        // YouTube sends only what changed, so the latest state and mute are kept here.
        if (typeof info.playerState === 'number') ps = info.playerState;
        if (typeof reportedMuted === 'boolean') {
          muted = reportedMuted;
          paintSound(snd, !muted);
          if (activated) syncBar();
        }
        if (!tried && (ps === 1 || info.currentTime > 0)) {
          tried = Date.now();
          caption.toggle(pref.cc);
          if (startUnmuted || (pref.sound && !isHomeFeed(box))) applySound(f, snd); else {
            paintSound(snd, false);
            if (mouse && !isHomeFeed(box)) show();
          }
        }
        if (!document.hidden && !paused && tried && info.playerState === 2 && !blocked && box && np?.classList.contains('on') && mouse) return stop(); // refused sound while out of view
        if (!document.hidden && !paused && tried && info.playerState === 2 && !blocked) {
          blocked = true;
          resumeMuted();
        }
        if (!shown && ps === 1 && (mouse && !isHomeFeed(box)
          ? tried && (blocked || muted === false || Date.now() - tried > 900) : info.currentTime > PREVIEW_START)) show();
        if (info.playerState === 0 && !mouse) { ytSend(f, 'seekTo', [0, true]); ytSend(f, 'playVideo'); }
        if (shown && info.currentTime >= CONTROLS_GONE) veil.classList.remove('on');
      }, () => {
        readyFrames.add(f);
        if (f === activeFrame && !paused) {
          if (!startUnmuted && !loud()) ytSend(f, 'mute');
          ytSend(f, 'playVideo');
        }
        checkTouch();
      });
      unwatch = detach;
      if (mouse) desktopPlayer = {
        dispose() { detach(); f.remove(); },
        resume(target, video, unmuted) {
          desktopPlayer = this;
          activeFrame = f;
          activeSnd = snd;
          activePlay = play;
          captions = caption;
          unwatch = detach;
          shown = blocked = false;
          tried = kicks = 0;
          ps = -1;
          muted = !unmuted;
          lastAt = Date.now();
          veil.classList.remove('on');
          ctl.classList.remove('on');
          f.classList.remove('lp-parked');
          target.moveBefore(f, null);
          target.querySelector('img')?.after(veil, ctl);
          paintPlay(play);
          paintSound(snd, unmuted);
          f.dataset.pass = video;
          pendingId = null;
          ytSend(f, unmuted ? 'unMute' : 'mute');
          ytSend(f, 'loadVideoById', [video]);
          dog = startWatchdog();
          waitForPreview(target, f);
        },
      };
      if (!mouse && el.closest?.('.mpe-vid')) {
        sponsorHold = document.createElement('span');
        sponsorHold.className = 'lp-hold sponsor';
        sponsorHold.append(f);
        el.appendChild(sponsorHold);
        el.querySelector('img')?.after(veil, ctl);
      } else el.querySelector('img')?.after(f, veil, ctl);
      if (startUnmuted) paintSound(snd, true);
      if (mouse && startUnmuted && !isHomeFeed(el)) show();
      else waitForPreview(el, f);
      if (sponsorHold) syncBar();
    };
    if (immediate) mount();
    else timer = setTimeout(() => {
      if (deckBusy(deckOf(el))) pendingMount = mount;
      else mount();
    }, wait);
  }
  function sectionList(el) {
    const sec = el?.closest?.('section') || (el?.tagName === 'SECTION' ? el : null);
    if (!sec) return [];
    return [...sec.querySelectorAll(SEL)].filter((x) => x.getClientRects().length && idOf(x));
  }
  // The thumbnail after/before el in its section (wrapping around), skipping hidden ones.
  function stepOf(el, dir = 1) {
    const list = sectionList(el);
    const i = list.indexOf(el);
    return i >= 0 && list.length > 1 ? list[(i + dir + list.length) % list.length] : null;
  }
  function revealTrack(el, fromSwipe = false) {
    const row = el.closest?.(ROWS);
    if (!row || row.scrollWidth <= row.clientWidth) return;
    const r = el.getBoundingClientRect(), rr = row.getBoundingClientRect();
    const center = row.scrollLeft + (r.left + r.right - rr.left - rr.right) / 2;
    const left = isHomeFeed(el) ? center : Math.max(0, Math.min(row.scrollWidth - row.clientWidth, center));
    if (fromSwipe) {
      row.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    } else {
      revealedRows.add(row);
      row.scrollLeft = left;
    }
  }
  function preloadTracks(el) {
    for (const card of [el, stepOf(el, -1), stepOf(el)]) {
      const img = card?.querySelector('img');
      if (img) img.loading = 'eager';
    }
  }
  function centeredTrack(row, list) {
    const rr = row.getBoundingClientRect();
    let best = null, distance = Infinity;
    for (const el of list) {
      const r = el.getBoundingClientRect();
      if (!idOf(el) || r.width < 40 || r.right <= rr.left || r.left >= rr.right) continue;
      const d = Math.abs(r.left + r.right - rr.left - rr.right);
      if (d < distance) { best = el; distance = d; }
    }
    return best;
  }
  function changeTrack(nx, reveal = false, explicit = activated, sound = explicit && pref.sound && loud()) {
    const keepDock = explicit && playerState.mode === 'docked';
    preloadTracks(nx);
    if (reveal) revealTrack(nx);
    stop(false, keepDock);
    activated = explicit;
    start(nx, 0, true, sound);
    if (keepDock) syncBar();
    watch(nx);
  }
  function stepTrack(dir) {
    if (!box) return;
    const nx = stepOf(box, dir);
    if (!nx) return;
    changeTrack(nx, true);
  }
  let watch = () => {};
  const loud = () => Boolean(box?.isConnected && activeSnd?.getAttribute('aria-pressed') === 'true');
  // Public entry point for section Play buttons (e.g. Music Index): starts track #1 with sound.
  window.lpPlaySection = (sectionEl) => {
    const list = sectionList(sectionEl);
    if (!list.length) return false;
    const row = !mouse && !isHomeFeed(list[0]) && list[0].closest?.(ROWS);
    const track = row && row.scrollWidth > row.clientWidth ? centeredTrack(row, list) || list[0] : list[0];
    pref.sound = true;
    if (box === track && activeFrame?.isConnected) {
      activated = true;
      if (paused) togglePause();
      applySound(activeFrame, activeSnd);
      ytSend(activeFrame, 'playVideo');
    } else {
      changeTrack(track, true, true, true);
    }
    return true;
  };
  let swipe = null;
  addEventListener('touchstart', (e) => {
    const row = !isHomeFeed(e.target) && e.target.closest?.(VIDEO_ROWS);
    if (row) revealedRows.delete(row);
    const p = e.touches?.[0];
    swipe = row && innerWidth <= 560 && row.scrollWidth > row.clientWidth && e.touches?.length === 1
      ? { row, x: p.clientX, y: p.clientY, id: p.identifier }
      : null;
  }, { passive: true, capture: true });
  addEventListener('touchcancel', () => { swipe = null; }, { passive: true, capture: true });
  addEventListener('touchend', (e) => {
    const start = swipe;
    swipe = null;
    if (!start?.row.isConnected || e.touches.length) return;
    const p = e.changedTouches[0];
    if (p?.identifier !== start.id) return;
    const dx = p.clientX - start.x, dy = p.clientY - start.y;
    if (Math.abs(dx) < 35 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    e.preventDefault();
    const list = [...start.row.querySelectorAll(SEL)].filter((el) => el.getClientRects().length && idOf(el));
    const at = list.indexOf(centeredTrack(start.row, list));
    const to = list[at + (dx < 0 ? 1 : -1)];
    if (at < 0 || !to) return;
    revealTrack(to, true);
    if (start.row.contains(box) && box !== to && (mouse ? loud() : activeFrame && readyFrames.has(activeFrame))) {
      changeTrack(to);
    }
  }, { passive: false, capture: true });
  let dockRaf = 0;
  function checkDock() {
    if (dockRaf || !box) return;
    dockRaf = requestAnimationFrame(() => {
      dockRaf = 0;
      if (box && (!box.isConnected || !box.getClientRects().length)) stop();
      else syncBar();
    });
  }
  addEventListener('scroll', (e) => {
    if (window.scrollY !== lastScrollY) {
      lastScrollY = window.scrollY;
      document.querySelectorAll('.lp-home > [data-lp-feed] [data-lp-deck]').forEach((deck) => suppressedDecks.delete(deck));
    }
    onPreviewScroll(e);
    checkDock();
  }, { passive: true, capture: true });
  window.visualViewport?.addEventListener('scroll', checkDock, { passive: true });
  window.visualViewport?.addEventListener('resize', checkDock, { passive: true });
  addEventListener('resize', () => {
    captions?.size();
    checkDock();
  }, { passive: true });
  new MutationObserver(() => {
    if (box && !box.isConnected) stop();
  }).observe(document.body, { childList: true, subtree: true });
  function resumePendingMount() {
    if (!pendingMount || deckBusy(deckOf(box))) return;
    const mount = pendingMount;
    pendingMount = null;
    mount();
  }
  function resumeDeckPlayback() {
    if (pendingAdvance && !deckBusy(deckOf(box)) && !deckBusy(deckOf(pendingAdvance))) {
      const next = pendingAdvance;
      pendingAdvance = null;
      if (next.isConnected && !paused && pref.sound) changeTrack(next, true, true);
    }
    if (mouse) resumePendingMount();
    else checkTouch();
  }
  document.addEventListener('lp:deck-settled', resumeDeckPlayback);
  for (const event of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) {
    document.addEventListener(event, (e) => {
      if (pendingMount || pendingAdvance || deckOf(e?.target)) requestAnimationFrame(resumeDeckPlayback);
    }, { passive: true, capture: true });
  }
  if (mouse) {
    // Explicit playback stays with its card instead of following stray hover events.
    const hover = (e) => {
      if (activated || loud()) return;
      const el = e.target.closest?.(SEL);
      if (suppressedDecks.has(deckOf(el))) return;
      if (el === box) return;
      stop(true);
      if (el) { start(el, HOVER_DELAY); watch(el); }
    };
    document.addEventListener('mouseover', hover);
    // Some desktop browsers drop a bubble-phase mouseover when the target is inside a
    // composited thumbnail; pointerover in the capture phase makes the iframe mount reliable.
    document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') hover(e); }, true);
    document.addEventListener('mouseout', (e) => {
      if (!box || box.contains(e.relatedTarget)) return;
      if (!activated && !loud()) stop(true);
    });
    const seenIo = new IntersectionObserver((es) => {
      for (const e of es) {
        if (e.target !== box) continue;
        if (!box.getClientRects().length || (!e.isIntersecting && !activated && !loud())) { stop(true); continue; }
        syncBar();
      }
    });
    watch = (el) => { seenIo.disconnect(); seenIo.observe(el); };
    // ‹ › arrows on each sideways row (swipe.css). One click moves one card; a video playing
    // with sound hands it to the card next to it, the same way a swipe does on phones.
    const CARD = '.ytt-card, .ymu-card, .ysh-card, .ysh-list li, .nw-lead, .nw-row';
    const ARROW = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
    const rows = new Map();
    function paint(row, nav) {
      const [p, x] = nav.children;
      const max = row.scrollWidth - row.clientWidth;
      nav.style.setProperty('--h', `${row.offsetHeight}px`);
      nav.style.width = `${row.offsetWidth}px`;
      p.hidden = max < 4 || row.scrollLeft < 4;
      x.hidden = max < 4 || row.scrollLeft > max - 4;
    }
    function move(row, dir) {
      const c = [...row.querySelectorAll(CARD)].find((n) => n.getClientRects().length);
      const gap = parseFloat(getComputedStyle(row).columnGap) || 12;
      row.scrollBy({ left: dir * (c ? c.getBoundingClientRect().width + gap : row.clientWidth * .8), behavior: 'smooth' });
      if (!loud() || !row.contains(box)) return;
      const list = [...row.querySelectorAll(SEL)].filter((n) => n.getClientRects().length && idOf(n));
      const to = list[list.indexOf(box) + dir];
      if (to) changeTrack(to);
    }
    function bind() {
      for (const [row, nav] of rows) if (!row.isConnected || isHomeFeed(row)) { nav.remove(); rows.delete(row); }
      document.querySelectorAll(ROWS).forEach((row) => {
        if (isHomeFeed(row)) return;
        let nav = rows.get(row);
        if (!nav) {
          nav = document.createElement('div');
          nav.className = 'lp-swn';
          nav.innerHTML = `<button type="button" class="lp-swp" aria-label="Previous" hidden>${ARROW('M15 5l-7 7 7 7')}</button><button type="button" class="lp-swx" aria-label="Next" hidden>${ARROW('M9 5l7 7-7 7')}</button>`;
          nav.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) move(row, b.classList.contains('lp-swp') ? -1 : 1); });
          row.addEventListener('scroll', () => paint(row, nav), { passive: true });
          new ResizeObserver(() => paint(row, nav)).observe(row);
          rows.set(row, nav);
        }
        if (nav.nextElementSibling !== row) row.before(nav);
        paint(row, nav);
      });
    }
    let bindT = 0;
    new MutationObserver(() => { clearTimeout(bindT); bindT = setTimeout(bind, 150); }).observe(document.body, { childList: true, subtree: true });
    bind();
  }
  if (mouse) addEventListener('blur', () => { if (!loud()) stop(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (!loud()) stop();
    } else {
      if (loud() && !paused && activeFrame) ytSend(activeFrame, 'playVideo');
      checkTouch();
    }
  });
  if (mouse) return;
  // Touch screens preview the card nearest the middle of the viewport.
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('.ytt-cth, .ymu-cth, .mpe-vid .lp-rth, .gaming-thumb');
    if (!el || !idOf(el) || !e.detail || e.defaultPrevented || (el === box && fallback) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const f = activeFrame;
    if (el === box && f?.classList.contains('on')) return;
    if (f && !readyFrames.has(f) && el !== box) return;
    e.preventDefault();
    pref.sound = true;
    if (!f || el !== box) changeTrack(el, false, true, true);
    else {
      activated = true;
      applySound(f, activeSnd);
      ytSend(f, 'playVideo');
    }
  });
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData || !('IntersectionObserver' in window)) return;
  const seen = new Set();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target);
    check();
  });
  const known = new WeakSet();
  const observe = (el) => {
    if (known.has(el)) return;
    known.add(el);
    io.observe(el);
  };
  let scrolledRow = null;
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (node.isConnected) continue;
        for (const el of [node, ...(node.querySelectorAll?.(SEL) || [])]) {
          if (!known.delete(el)) continue;
          seen.delete(el);
          io.unobserve(el);
        }
      }
      for (const node of record.addedNodes) {
        if (!node.isConnected) continue;
        if (node.matches?.(SEL)) observe(node);
        node.querySelectorAll?.(SEL).forEach(observe);
      }
    }
    if (box && !box.isConnected) check();
  }).observe(document.body, { childList: true, subtree: true });
  document.querySelectorAll(SEL).forEach(observe);
  function pick(row) {
    if (deckBusy(row) || deckBusy(deckOf(box))) return;
    if (document.hidden) { if (!loud()) stop(); return; }
    if (box && !box.isConnected) stop();
    if (paused && !activated && !loud() && isHomeFeed(box) && !inView(box)) stop();
    if ((activated || paused || loud()) && box?.isConnected) {
      const activeRow = box.closest?.(ROWS);
      if (!isHomeFeed(box) && row && row === activeRow && inView(row) && !revealedRows.has(row)) {
        const best = centeredTrack(row, row.querySelectorAll(SEL));
        if (best && best !== box && activeFrame) {
          changeTrack(best);
          return;
        }
      }
      syncBar();
      return;
    }
    const mid = innerHeight / 2;
    let best = null, bestD = Infinity;
    for (const el of seen) {
      if (!el.isConnected) { seen.delete(el); continue; }
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 40 || !inView(el)) continue;
      if (suppressedDecks.has(deckOf(el)) || !idOf(el) || el.querySelector('iframe:not(.lp-prev)')) continue;
      // In a sideways row, the card nearest the middle of the screen across.
      const d = (r.top > mid ? r.top - mid : r.bottom < mid ? mid - r.bottom : 0) + Math.abs((r.left + r.right - innerWidth) / 2) / 1000;
      if (d < bestD) { best = el; bestD = d; }
    }
    if (deckBusy(deckOf(best))) return;
    if (flipTimer && best !== candidate) { clearTimeout(flipTimer); flipTimer = 0; candidate = null; }
    if (best === box) { resumePendingMount(); return; }
    if (activeFrame) {
      if (fallbackTimer && box?.isConnected && !readyFrames.has(activeFrame)) return;
      if (!flipTimer) {
        candidate = best;
        flipTimer = setTimeout(() => {
          flipTimer = 0;
          candidate = null;
          if (document.hidden || activated || paused || loud() || deckBusy(deckOf(box)) || deckBusy(deckOf(best))) return;
          if (best?.isConnected) changeTrack(best);
          else stop();
        }, DELAY);
      }
      return;
    }
    stop();
    if (best) start(best); // starts after DELAY, so videos flicked past quickly never load
  }
  let raf = 0;
  function check() {
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      const row = scrolledRow;
      scrolledRow = null;
      pick(row);
    });
  }
  checkTouch = check;
  onPreviewScroll = (e) => {
    const row = box?.closest?.(ROWS);
    if (e?.target?.matches?.('[data-lp-deck]') || (row && e?.target === row)) scrolledRow = e.target;
    check();
  };
  for (const event of ['wheel', 'keydown']) {
    addEventListener(event, (e) => {
      const row = e.target.closest?.(ROWS);
      if (row) revealedRows.delete(row);
    }, { passive: true, capture: true });
  }
  addEventListener('resize', check, { passive: true });
})();
