const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const asset = (name) => fs.readFileSync(path.join(__dirname, '../assets', name), 'utf8');

test('caption mode fits the player to the frame without the crop used for silent previews', () => {
  const style = {};
  vm.runInNewContext(asset('video-thumbs.js'), {
    window: {},
    addEventListener() {},
    document: { createElement: () => style, body: {}, head: { appendChild() {} }, addEventListener() {} },
    MutationObserver: class { observe() {} },
    matchMedia: (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
  });
  const rules = style.textContent.match(/\.lp-prev\.cc\s*\{([^}]+)\}/)[1];
  const scale = Number(rules.match(/transform:\s*scale\(([^)]+)\)/)[1]);
  for (const [offset, size] of [['left', 'width'], ['top', 'height']]) {
    assert.equal(parseFloat(rules.match(new RegExp(`\\b${offset}:\\s*([^;]+)`))[1]), 0);
    assert.equal(parseFloat(rules.match(new RegExp(`\\b${size}:\\s*([^;]+)%`))[1]) * scale, 100);
  }
  for (const name of ['swipe.css', 'trending-widget.css', 'education-widget.css']) {
    for (const match of asset(name).matchAll(/([^{}]+)\{[^{}]+\}/g)) {
      for (const selector of match[1].split(',').filter((s) => s.includes('.lp-prev'))) {
        assert.match(selector, /\.lp-prev:not\(\.cc\)/, name);
      }
    }
  }
});

test('preview captions normalize font size and retry without forcing a language track', () => {
  const source = asset('video-thumbs.js').replace('  function start(', '  window.previewCaptions = previewCaptions;\n  function start(');
  const window = {};
  const pending = new Set();
  const messages = [];
  vm.runInNewContext(source, {
    window, addEventListener() {},
    document: { createElement: () => ({}), body: {}, head: { appendChild() {} }, addEventListener() {} },
    MutationObserver: class { observe() {} },
    matchMedia: (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
    setTimeout: (callback) => (pending.add(callback), callback),
    clearTimeout: (callback) => pending.delete(callback),
  });
  let bounds = { width: 300, height: 533 };
  const f = {
    classList: { toggle() {} },
    getBoundingClientRect: () => bounds,
    contentWindow: { postMessage: (msg) => messages.push(JSON.parse(msg)) },
  };
  const caption = window.previewCaptions(f, { setAttribute() {} });
  const font = () => messages.filter((m) => m.args[1] === 'fontSize').at(-1).args[2];
  caption.toggle(true);
  assert.equal(messages[0].func, 'loadModule');
  assert.ok(font() > 0, 'small landscape content needs a larger font');
  caption.update({ videoContentRect: { width: 300, height: 533 } });
  assert.ok(font() < 4, 'portrait content uses a larger default');
  bounds = { width: 686, height: 386 };
  caption.size();
  assert.ok(font() < 0, 'large desktop cards need a smaller font');
  assert.ok(pending.size > 0);
  [...pending][0]();
  assert.equal(messages.filter((m) => m.func === 'loadModule').length, 2);
  assert.ok(!messages.some((m) => m.args[1] === 'track'));
  caption.toggle(false);
  assert.equal(messages.at(-1).func, 'unloadModule');
  assert.equal(pending.size, 0);
});

function thumbnailPreview(mouse) {
  function node() {
    const attrs = new Map(), classes = new Set(), listeners = new Map();
    return {
      dataset: {},
      isConnected: true,
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle() {} },
      getAttribute: (name) => attrs.get(name),
      setAttribute: (name, value) => attrs.set(name, value),
      addEventListener: (event, listener) => listeners.set(event, listener),
      dispatch: (event, data) => listeners.get(event)(data),
      remove() { this.isConnected = false; },
    };
  }
  const messages = [], timers = [], frames = [];
  const events = new Map(), documentEvents = new Map();
  const [iframe, veil, controls, sound, cc, bar, img, mute] = Array.from({ length: 8 }, node);
  controls.children = [sound, cc];
  bar.querySelector = (selector) => selector === 'img' ? img : mute;
  iframe.contentWindow = { postMessage: (message) => messages.push(JSON.parse(message).func) };
  const box = {
    isConnected: true,
    closest: () => null,
    getBoundingClientRect: () => ({ left: 20, right: 220, top: 100, bottom: 300, width: 200, height: 200 }),
    getClientRects: () => [1],
    querySelector(selector) {
      if (selector === 'img') return { src: 'https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg', after() {} };
      if (selector === '.lp-prev' && iframe.isConnected) return iframe;
      if (selector === '.lp-snd[aria-pressed="true"]' && sound.getAttribute('aria-pressed') === 'true') return sound;
      return null;
    },
    querySelectorAll: () => [iframe, veil, controls],
  };
  let intersection;
  class IntersectionObserver {
    constructor(callback) { intersection = callback; }
    observe() {}
    disconnect() {}
  }
  const elements = { iframe: [iframe], span: [veil, controls], div: [bar] };
  const document = {
    hidden: false,
    body: { appendChild() {} },
    head: { appendChild() {} },
    createElement: (tag) => elements[tag]?.shift() || node(),
    querySelectorAll: () => [],
    addEventListener: (event, listener) => documentEvents.set(event, listener),
  };
  const window = { IntersectionObserver };
  const source = asset('video-thumbs.js').replace('  let watch = () => {};', '  let watch = () => {};\n  window.startPreview = (el) => { start(el); watch(el); };');
  vm.runInNewContext(source, {
    window, document, IntersectionObserver, navigator: {}, location: { origin: 'https://example.com' }, innerWidth: 390, innerHeight: 844,
    MutationObserver: class { observe() {} },
    matchMedia: (query) => ({ matches: mouse && query.includes('hover: hover') }),
    addEventListener: (event, listener) => events.set(event, listener),
    removeEventListener: (event) => events.delete(event),
    setTimeout: (callback) => timers.push(callback), clearTimeout() {},
    setInterval() {}, clearInterval() {},
    requestAnimationFrame: (callback) => frames.push(callback),
  });
  const notify = (info) => events.get('message')({ source: iframe.contentWindow, data: JSON.stringify({ info }) });
  return {
    iframe, messages, notify,
    start(audible) {
      window.startPreview(box);
      timers.shift()();
      notify({ playerState: 1, muted: true });
      if (audible) {
        controls.dispatch('click', { preventDefault() {}, stopPropagation() {}, target: { closest: () => sound } });
        notify({ playerState: 1, muted: false });
      }
      messages.length = 0;
    },
    blur() { events.get('blur')(); },
    hide() { document.hidden = true; },
    show() { document.hidden = false; },
    visibilitychange() { documentEvents.get('visibilitychange')(); },
    pick() { events.get('scroll')(); frames.shift()(); },
    outOfView() { intersection([{ target: box, isIntersecting: false }]); },
  };
}

test('touch tab hiding stops muted previews and keeps audible previews', () => {
  for (const audible of [false, true]) {
    const player = thumbnailPreview(false);
    player.start(audible);
    player.hide();
    player.visibilitychange();
    assert.equal(player.iframe.isConnected, audible);
  }
});

test('touch viewport selection keeps an audible preview while hidden', () => {
  const player = thumbnailPreview(false);
  player.start(true);
  player.hide();
  player.pick();
  assert.equal(player.iframe.isConnected, true);
});

test('touch tab return resumes an audible preview paused while hidden, but not a muted preview', () => {
  for (const audible of [false, true]) {
    const player = thumbnailPreview(false);
    player.start(audible);
    player.hide();
    player.visibilitychange();
    if (audible) player.notify({ playerState: 2 });
    assert.deepEqual(player.messages, []);
    player.show();
    player.visibilitychange();
    assert.deepEqual(player.messages, audible ? ['playVideo'] : []);
  }
});

test('desktop blur and tab hiding stop muted previews and keep audible previews', () => {
  for (const event of ['blur', 'visibilitychange']) {
    for (const audible of [false, true]) {
      const player = thumbnailPreview(true);
      player.start(audible);
      if (event === 'visibilitychange') player.hide();
      player[event]();
      assert.equal(player.iframe.isConnected, audible, event);
    }
  }
});

test('a hidden YouTube pause neither mutes nor removes the preview', () => {
  for (const outOfView of [false, true]) {
    const player = thumbnailPreview(true);
    player.start(true);
    if (outOfView) player.outOfView();
    player.hide();
    player.notify({ playerState: 2 });
    assert.equal(player.iframe.isConnected, true);
    assert.deepEqual(player.messages, []);
  }
});

function multiTrackRig(mouse, horizontal = false, width = mouse ? 1350 : 390, { reducedMotion = false, saveData = false, homeFeed = false } = {}) {
  function makeNode(tag = 'div') {
    const attrs = new Map(), classes = new Set(), listeners = new Map(), children = [];
    const el = {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: {},
      textContent: '',
      innerHTML: '',
      isConnected: true,
      parentElement: null,
      parentNode: null,
      children,
      get firstChild() { return children[0] || null; },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
        toggle: (c, force) => {
          const on = force == null ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c); else classes.delete(c);
          return on;
        },
      },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      getAttribute: (name) => attrs.get(name),
      setAttribute: (name, value) => attrs.set(name, String(value)),
      addEventListener: (event, listener) => listeners.set(event, listener),
      dispatch: (event, data) => listeners.get(event)?.(data),
      append(...nodes) { for (const n of nodes) { children.push(n); n.parentNode = n.parentElement = el; } },
      appendChild(n) { children.push(n); n.parentNode = n.parentElement = el; return n; },
      moveBefore(n) {
        const siblings = n.parentNode.children;
        siblings.splice(siblings.indexOf(n), 1);
        el.appendChild(n);
      },
      contains(n) { return n === el || children.includes(n); },
      remove() { this.isConnected = false; },
      scrollIntoView() {},
      getBoundingClientRect: () => ({ left: 10, top: 100, right: 210, bottom: 220, width: 200, height: 120 }),
      getClientRects: () => [1],
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null,
    };
    return el;
  }

  const commands = [], timers = new Map(), frames = [], iframes = [];
  let timerId = 0, intersection, mutation;
  const observed = new Set();
  const winEvents = new Map(), docEvents = new Map();
  const body = makeNode('body');
  const head = makeNode('head');
  const section = makeNode('section');
  section.tagName = 'SECTION';
  const row = makeNode();
  row.scrollWidth = 960;
  row.clientWidth = 320;
  row.scrollLeft = 0;
  row.getBoundingClientRect = () => ({ left: 35, right: 355, top: 100, bottom: 650, width: 320, height: 550 });
  row.scrollBy = ({ left }) => { row.scrollLeft += left; };
  row.scrollTo = ({ left }) => { row.scrollLeft = left; };

  function makeTrack(id, title, rank, inViewport = true) {
    const card = makeNode('a');
    const titleEl = makeNode('span');
    titleEl.className = 'ymu-ctt';
    titleEl.textContent = title;
    const thumb = makeNode('span');
    thumb.className = 'ymu-cth';
    thumb.parentElement = card;
    const img = { src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, loading: 'lazy', after(...nodes) {
      for (const n of nodes) {
        if (n.parentNode) n.parentNode.children.splice(n.parentNode.children.indexOf(n), 1);
        thumb.children.push(n);
        n.parentNode = thumb;
      }
    } };
    card.querySelector = (sel) => sel.includes('ymu-ctt') ? titleEl : null;
    thumb.closest = (sel) => sel === '.mpe-vid' ? null : sel === '.lp-home > [data-lp-feed]' ? (homeFeed ? section : null) : sel === 'section' ? section : sel.startsWith('a,') ? card : horizontal ? row : null;
    thumb.getBoundingClientRect = () => {
      const left = horizontal ? 35 + (rank - 1) * 320 - row.scrollLeft : 10;
      const top = typeof inViewport === 'number' ? inViewport : inViewport ? 100 : -400;
      return { left, top, right: left + 300, bottom: top + 200, width: 300, height: 200 };
    };
    thumb.setInView = (v) => { inViewport = v; };
    thumb.querySelector = (sel) => {
      if (sel === 'img') return img;
      if (sel === '.lp-prev') return thumb.children.find((c) => c.tagName === 'IFRAME' && c.isConnected) || null;
      if (sel === '.lp-snd[aria-pressed="true"]') {
        const pvc = thumb.children.find((c) => c.classList.contains('lp-pvc') && c.isConnected);
        const snd = pvc?.children?.[0];
        return snd?.getAttribute('aria-pressed') === 'true' ? snd : null;
      }
      return null;
    };
    thumb.querySelectorAll = () => thumb.children.filter((c) => c.isConnected);
    return thumb;
  }

  const tracks = [
    makeTrack('track000001', 'First Song Title', 1),
    makeTrack('track000002', 'Second Song Title', 2),
    makeTrack('track000003', 'Third Song Title', 3),
  ];
  section.querySelectorAll = () => tracks;
  row.querySelectorAll = () => tracks;
  row.contains = (el) => tracks.includes(el);

  let npNode = null;

  const document = {
    hidden: false,
    body,
    head,
    createElement(tag) {
      const n = makeNode(tag);
      if (tag === 'iframe') {
        n.contentWindow = {
          postMessage(raw) {
            const msg = JSON.parse(raw);
            if (msg.func) commands.push({ iframe: n, func: msg.func, args: msg.args || [] });
          },
        };
        iframes.push(n);
      }
      if (tag === 'span') {
        const prevSet = Object.getOwnPropertyDescriptor(n, 'innerHTML');
        Object.defineProperty(n, 'innerHTML', {
          get() { return prevSet?.get ? prevSet.get.call(this) : this._html || ''; },
          set(v) {
            this._html = v;
            if (String(v).includes('lp-snd')) {
              const snd = makeNode('button'); snd.className = 'lp-snd';
              const cc = makeNode('button'); cc.className = 'lp-cc';
              n.children.length = 0; n.children.push(snd, cc);
              if (String(v).includes('lp-play')) {
                const play = makeNode('button'); play.className = 'lp-play';
                n.children.push(play);
              }
            }
          },
        });
      }
      if (tag === 'div') {
        const slot = makeNode('span'); slot.className = 'lp-np-slot';
        slot.getBoundingClientRect = () => ({ left: 10, top: 790, right: 66, bottom: 822, width: 56, height: 32 });
        const slotImg = makeNode('img');
        const titleEl = makeNode('span'); titleEl.className = 'lp-np-title';
        const prevBtn = makeNode('button'); prevBtn.className = 'lp-np-prev';
        const playBtn = makeNode('button'); playBtn.className = 'lp-np-play';
        const nextBtn = makeNode('button'); nextBtn.className = 'lp-np-next';
        const sndBtn = makeNode('button'); sndBtn.className = 'lp-np-snd';
        n.querySelector = (sel) => {
          if (sel === '.lp-np-slot') return slot;
          if (sel === '.lp-np-slot img' || sel === 'img') return slotImg;
          if (sel === '.lp-np-title') return titleEl;
          if (sel === '.lp-np-prev') return prevBtn;
          if (sel === '.lp-np-play') return playBtn;
          if (sel === '.lp-np-next') return nextBtn;
          if (sel === '.lp-np-snd') return sndBtn;
          return null;
        };
        n._parts = { slot, slotImg, titleEl, prevBtn, playBtn, nextBtn, sndBtn };
        npNode = n;
      }
      return n;
    },
    querySelectorAll: () => [],
    addEventListener: (event, listener) => docEvents.set(event, listener),
  };

  class IntersectionObserver {
    constructor(callback) { intersection = callback; }
    observe(el) { observed.add(el); }
    unobserve(el) { observed.delete(el); }
    disconnect() {}
  }
  const window = { IntersectionObserver };
  let deckState = 'IDLE';
  if (homeFeed) window.lpHomeFeed = { deckState: (deck) => deck === row ? deckState : 'IDLE' };
  vm.runInNewContext(asset('video-thumbs.js'), {
    window, document, IntersectionObserver,
    innerWidth: width,
    innerHeight: mouse ? 900 : 844,
    navigator: { connection: { saveData } },
    location: { origin: 'https://www.likepolling.com' },
    getComputedStyle: () => ({ left: '0px', top: '0px', width: '100%', height: '100%', borderRadius: '8px', overflowX: 'visible' }),
    MutationObserver: class {
      constructor(callback) { mutation = callback; }
      observe() {}
    },
    matchMedia: (q) => ({ matches: q.includes('hover: hover') ? mouse : q.includes('prefers-reduced-motion') && reducedMotion }),
    addEventListener: (e, fn) => winEvents.set(e, fn),
    removeEventListener: (e) => winEvents.delete(e),
    setTimeout: (fn) => (timers.set(++timerId, fn), timerId),
    clearTimeout: (id) => timers.delete(id),
    setInterval() { return 1; },
    clearInterval() {},
    requestAnimationFrame: (fn) => (frames.push(fn), frames.length),
  });

  const playerMessage = (iframe, data) => winEvents.get('message')({ source: iframe.contentWindow, data: JSON.stringify(data) });
  const notify = (iframe, info) => playerMessage(iframe, { info });
  const clickBar = (btn) => npNode.dispatch('click', {
    preventDefault() {},
    stopPropagation() {},
    target: { closest: (sel) => sel === 'button' ? btn : null },
  });

  return {
    window, document, body, section, row, tracks, iframes, commands, observed,
    get np() { return npNode; },
    setDeckState(value) {
      deckState = value;
      if (value === 'IDLE') { docEvents.get('lp:deck-settled')(); this.paint(); }
    },
    notify, playerMessage, clickBar,
    hover(target) { docEvents.get('mouseover')?.({ target: { closest: () => target } }); },
    tap(target) {
      let prevented = false;
      docEvents.get('click')?.({ target: { closest: () => target }, detail: 1, preventDefault() { prevented = true; } });
      return prevented;
    },
    touch(target) { winEvents.get('touchstart')?.({ target }); },
    gesture(target, dx, dy, cancel = false) {
      const start = { identifier: 1, clientX: 180, clientY: 180 };
      winEvents.get('touchstart')({ target, touches: [start] });
      if (cancel) winEvents.get('touchcancel')();
      let prevented = false;
      winEvents.get('touchend')({
        touches: [], changedTouches: [{ ...start, clientX: start.clientX + dx, clientY: start.clientY + dy }],
        preventDefault() { prevented = true; },
      });
      this.scroll(row);
      return prevented;
    },
    scroll(target = document) { winEvents.get('scroll')?.({ target }); this.paint(); },
    mutate(addedNodes, removedNodes) { mutation([{ addedNodes, removedNodes }]); this.paint(); },
    see(tracksInView) {
      intersection(tracks.map((target) => ({ target, isIntersecting: tracksInView.includes(target) })));
      this.paint();
    },
    paint() { while (frames.length) frames.shift()(); },
    tick() {
      for (const [id, fn] of [...timers]) if (timers.delete(id)) fn();
    },
  };
}

test('desktop hover lock ignores stray thumbnail hovers while unmuted and supports bar controls', () => {
  const rig = multiTrackRig(true);
  assert.equal(rig.window.lpPlaySection(rig.section), true);
  assert.equal(rig.iframes.length, 1);
  assert.equal(rig.np, null);
  rig.tracks.forEach((track) => track.setInView(false));
  rig.scroll();
  assert.equal(rig.np.classList.contains('on'), true);
  assert.equal(rig.np._parts.titleEl.textContent, 'First Song Title');

  // Hovering another thumbnail while unmuted must NOT hijack playback.
  rig.hover(rig.tracks[1]);
  assert.equal(rig.iframes.length, 1);
  assert.equal(rig.np._parts.titleEl.textContent, 'First Song Title');

  // Pause / Resume buttons send pauseVideo / playVideo and keep the player alive on state 2.
  rig.commands.length = 0;
  rig.clickBar(rig.np._parts.playBtn);
  assert.equal(rig.np.classList.contains('paused'), true);
  assert.equal(rig.commands.at(-1).func, 'pauseVideo');
  rig.notify(rig.iframes[0], { playerState: 2 });
  assert.equal(rig.iframes[0].isConnected, true);

  rig.clickBar(rig.np._parts.playBtn);
  assert.equal(rig.np.classList.contains('paused'), false);
  assert.equal(rig.commands.at(-1).func, 'playVideo');

  // Next / Prev buttons intentionally advance and go back in ranking order.
  rig.clickBar(rig.np._parts.nextBtn);
  rig.notify(rig.iframes.at(-1), { playerState: 1, muted: false, currentTime: .3 });
  assert.equal(rig.np._parts.titleEl.textContent, 'Second Song Title');
  rig.clickBar(rig.np._parts.prevBtn);
  rig.notify(rig.iframes.at(-1), { playerState: 1, muted: false, currentTime: .3 });
  assert.equal(rig.np._parts.titleEl.textContent, 'First Song Title');
});

test('a desktop docked track swap retries muted before its first frame', () => {
  const rig = multiTrackRig(true, false, 1366, { homeFeed: true });
  rig.window.lpPlaySection(rig.section);
  const [first] = rig.iframes;
  rig.notify(first, { playerState: 1, muted: false, currentTime: .3 });
  rig.tracks.forEach((track) => track.setInView(false));
  rig.scroll();
  rig.clickBar(rig.np._parts.nextBtn);
  const replacement = rig.iframes.at(-1);
  assert.notEqual(first, replacement);
  assert.equal(replacement.classList.contains('on'), false);
  assert.equal(rig.np.classList.contains('on'), true);
  rig.notify(replacement, { playerState: 1, muted: false, currentTime: 0 });
  rig.commands.length = 0;
  rig.notify(replacement, { playerState: 2, currentTime: 0 });
  assert.deepEqual(rig.commands.map(({ func }) => func), ['mute', 'playVideo']);
  assert.equal(replacement.isConnected, true);
  assert.equal(rig.np.classList.contains('on'), true);
  rig.notify(replacement, { playerState: 1, muted: true, currentTime: .3 });
  assert.equal(rig.np.classList.contains('on'), true);
  assert.equal(rig.np._parts.titleEl.textContent, 'Second Song Title');
});

test('desktop hover kicks muted autoplay on ready and reuses the parked player', () => {
  const rig = multiTrackRig(true);
  const [first, second] = rig.tracks;
  rig.hover(first);
  rig.tick();
  const [f] = rig.iframes;
  rig.playerMessage(f, { event: 'onReady' });
  assert.deepEqual(rig.commands.slice(-2).map((cmd) => cmd.func), ['mute', 'playVideo']);
  rig.notify(f, { playerState: 1, currentTime: .3, muted: true });
  assert.equal(f.classList.contains('on'), true);

  rig.hover(null);
  assert.equal(f.parentNode, rig.body);
  assert.equal(f.classList.contains('lp-parked'), true);
  assert.deepEqual(rig.commands.slice(-2).map((cmd) => cmd.func), ['mute', 'pauseVideo']);
  rig.hover(second);
  rig.tick();
  assert.equal(f.parentNode, second);
  assert.equal(rig.iframes.length, 1);
  assert.equal(rig.commands.at(-1).func, 'loadVideoById');
  assert.equal(rig.commands.at(-1).args[0], 'track000002');
  rig.notify(f, { playerState: 1, currentTime: .5, videoData: { video_id: 'track000001' } });
  assert.equal(f.classList.contains('on'), false);
  rig.notify(f, { playerState: 1, currentTime: .5, muted: true, videoData: { video_id: 'track000002' } });
  assert.equal(f.classList.contains('on'), true);
});

test('desktop abandons an unready iframe and ignores a hover that leaves before mount', () => {
  const rig = multiTrackRig(true);
  const [first, second] = rig.tracks;
  rig.hover(first);
  rig.hover(null);
  rig.tick();
  assert.equal(rig.iframes.length, 0);
  rig.hover(first);
  rig.tick();
  rig.hover(second);
  rig.tick();
  assert.equal(rig.iframes.length, 2);
  assert.equal(rig.iframes[0].isConnected, false);
  assert.equal(rig.iframes[1].parentNode, second);
});

test('a stalled hover shows the YouTube link hint until playback starts', () => {
  const rig = multiTrackRig(true);
  const [first] = rig.tracks;
  rig.hover(first);
  rig.tick();
  const [f] = rig.iframes;
  rig.tick();
  const hint = first.children.find((el) => el.classList.contains('lp-preview-fallback'));
  assert.equal(hint.textContent, 'Open on YouTube');
  assert.equal(f.classList.contains('on'), false);
  rig.notify(f, { playerState: 1, currentTime: .3, muted: true });
  assert.equal(hint.isConnected, false);
  assert.equal(f.classList.contains('on'), true);
});

test('touch mini player controls the same inline iframe offscreen and auto-advances', () => {
  const rig = multiTrackRig(false);
  assert.equal(rig.window.lpPlaySection(rig.section), true);
  assert.equal(rig.iframes.length, 1);
  const firstIframe = rig.iframes[0];
  assert.equal(firstIframe.parentNode, rig.tracks[0]);
  rig.notify(firstIframe, { playerState: 1, muted: false, currentTime: .3 });
  assert.equal(rig.np, null);
  rig.tracks.forEach((t) => t.setInView(false));
  rig.scroll();
  assert.equal(rig.np.classList.contains('lp-np-touch'), true);
  assert.equal(rig.np.classList.contains('on'), true);
  assert.equal(rig.body.classList.contains('lp-np-pad'), false);
  assert.equal(rig.np._parts.titleEl.textContent, 'First Song Title');

  assert.equal(firstIframe.parentNode, rig.tracks[0]);
  assert.equal(rig.np._parts.slotImg.getAttribute('src'), rig.tracks[0].querySelector('img').src);
  rig.tracks[0].setInView(true);
  rig.scroll();
  assert.equal(rig.np.classList.contains('on'), false);
  assert.equal(rig.iframes.length, 1);
  assert.equal(firstIframe.isConnected, true);
  rig.tracks[0].setInView(false);
  rig.scroll();

  rig.notify(firstIframe, { playerState: 0 });
  const secondIframe = rig.iframes.at(-1);
  assert.equal(rig.np.classList.contains('on'), true, 'the dock stays pinned while the next track loads');
  assert.equal(firstIframe.isConnected, false);
  assert.equal(secondIframe.parentNode, rig.tracks[1]);
  assert.match(secondIframe.src, /\/track000002\?autoplay=1&mute=0/);
  rig.notify(secondIframe, { playerState: 1, muted: false, currentTime: .3 });
  assert.equal(rig.np._parts.titleEl.textContent, 'Second Song Title');

  rig.clickBar(rig.np._parts.nextBtn);
  const thirdIframe = rig.iframes.at(-1);
  assert.equal(secondIframe.isConnected, false);
  assert.match(thirdIframe.src, /\/track000003\?autoplay=1&mute=0/);
  rig.notify(thirdIframe, { playerState: 1, muted: false, currentTime: .3 });
  assert.equal(rig.np._parts.titleEl.textContent, 'Third Song Title');

  rig.clickBar(rig.np._parts.sndBtn);
  assert.equal(rig.commands.at(-1).func, 'mute');
  assert.equal(thirdIframe.isConnected, true);
  assert.equal(rig.iframes.filter((f) => f.isConnected).length, 1);
});

test('docking keeps its mode inside the hysteresis band and reverses above 60%', () => {
  const rig = multiTrackRig(false);
  const [track] = rig.tracks;
  rig.window.lpPlaySection(rig.section);
  const [iframe] = rig.iframes;
  rig.notify(iframe, { playerState: 1, muted: false, currentTime: .3 });
  track.setInView(-150);
  rig.scroll();
  assert.equal(rig.np, null, 'exactly 25% does not dock');
  track.setInView(-151);
  rig.scroll();
  assert.equal(rig.np.dataset.lpPlayerMode, 'docked');
  for (const top of [-145, -155, -80, -85, -80]) {
    track.setInView(top);
    rig.scroll();
    assert.equal(rig.np.classList.contains('on'), true);
  }
  track.setInView(-79);
  rig.scroll();
  assert.equal(rig.np.dataset.lpPlayerMode, 'inline');
  assert.equal(rig.np.classList.contains('on'), false);
  assert.equal(iframe.isConnected, true);
});

test('touch autoplay freezes mounted owners and delayed starts until the deck settles', () => {
  const rig = multiTrackRig(false, true, 390, { homeFeed: true });
  const [first, second] = rig.tracks;
  rig.see([first]);
  rig.setDeckState('DRAGGING');
  rig.tick();
  assert.equal(rig.iframes.length, 0);
  rig.setDeckState('IDLE');
  const [initial] = rig.iframes;
  assert.ok(initial);
  rig.playerMessage(initial, { event: 'onReady' });
  rig.notify(initial, { playerState: 1, muted: true, currentTime: .3 });
  rig.setDeckState('DRAGGING');
  rig.row.scrollLeft = 320;
  rig.see([second]);
  rig.tick();
  rig.setDeckState('SETTLING');
  rig.scroll(rig.row);
  rig.tick();
  assert.equal(rig.iframes.length, 1);
  assert.equal(initial.isConnected, true);
  rig.setDeckState('IDLE');
  rig.tick();
  assert.equal(initial.isConnected, false);
  assert.equal(rig.iframes.at(-1).parentNode, second);
});

test('automatic track advance waits for an active homepage gesture to settle', () => {
  const rig = multiTrackRig(false, true, 390, { homeFeed: true });
  rig.window.lpPlaySection(rig.section);
  const [iframe] = rig.iframes;
  rig.notify(iframe, { playerState: 1, muted: false, currentTime: .3 });
  rig.setDeckState('DRAGGING');
  rig.notify(iframe, { playerState: 0 });
  assert.equal(iframe.isConnected, true);
  rig.setDeckState('IDLE');
  assert.equal(iframe.isConnected, false);
  assert.equal(rig.iframes.at(-1).parentNode, rig.tracks[1]);
});

test('touch muted previews hand off to the new owner after horizontal and vertical scroll', () => {
  for (const horizontal of [true, false]) {
    const rig = multiTrackRig(false, horizontal);
    rig.see([rig.tracks[0]]);
    rig.tick();
    const [iframe] = rig.iframes;
    rig.notify(iframe, { playerState: 1, muted: true, currentTime: .3 });

    if (horizontal) rig.row.scrollLeft = 320;
    else rig.tracks[0].setInView(false);
    rig.see([]);
    assert.equal(iframe.isConnected, true, 'keep the player across an empty observer update during snap');
    rig.see([rig.tracks[1]]);
    assert.equal(rig.iframes.length, 1, 'wait for scrolling to settle');
    rig.tick();
    const destination = rig.iframes.at(-1);
    assert.equal(iframe.isConnected, false);
    assert.equal(destination.parentNode, rig.tracks[1]);
    assert.match(destination.src, /\/track000002\?autoplay=1&mute=1/);
    assert.equal(rig.np, null, 'muted preview does not show the mini player');
    rig.notify(destination, { playerState: 1, muted: true, currentTime: 0 });
    assert.equal(destination.classList.contains('on'), false, 'starting at zero keeps the destination thumbnail visible');
    rig.notify(destination, { currentTime: .3 });
    assert.equal(destination.classList.contains('on'), true);

    rig.see([]);
    rig.tick();
    assert.equal(destination.isConnected, false);
  }
});

test('a touch swipe before YouTube is ready starts the destination preview', () => {
  const rig = multiTrackRig(false, true);
  rig.see([rig.tracks[0]]);
  rig.tick();
  const [initial] = rig.iframes;
  rig.row.scrollLeft = 320;
  rig.see([rig.tracks[1]]);
  rig.tick();
  assert.equal(rig.iframes.length, 1, 'wait for readiness or a timeout instead of restarting during the swipe');
  rig.paint();
  rig.tick();

  assert.equal(initial.isConnected, false);
  const destination = rig.iframes.at(-1);
  assert.notEqual(destination, initial);
  assert.match(destination.src, /\/track000002\?/);
  assert.equal(rig.commands.some((c) => c.func === 'loadVideoById'), false);
  rig.notify(destination, { playerState: 1, currentTime: .3, muted: true });
  assert.equal(destination.classList.contains('on'), true);
});

test('touch autoplay observes asynchronously inserted cards and releases removed cards', () => {
  const rig = multiTrackRig(false, true);
  const [track] = rig.tracks;
  track.matches = () => true;
  const image = track.querySelector('img');
  image.src = 'https://i.ytimg.com/vi_webp/track000001/maxresdefault.webp';
  image.dataset = { v: 'track000001' };
  rig.mutate([track], []);
  assert.equal(rig.observed.has(track), true);
  rig.see([track]);
  rig.tick();
  const [iframe] = rig.iframes;
  assert.match(iframe.src, /\/track000001\?/);
  rig.playerMessage(iframe, { event: 'onReady' });
  assert.deepEqual(rig.commands.map((command) => command.func).slice(-2), ['mute', 'playVideo']);
  track.isConnected = false;
  rig.mutate([], [track]);
  rig.tick();
  assert.equal(rig.observed.has(track), false);
  assert.equal(iframe.isConnected, false);
});

test('touch chart taps start inline playback and keep the link available after a stall', () => {
  const rig = multiTrackRig(false, true);
  const [track, second] = rig.tracks;
  assert.equal(rig.tap(null), false);
  assert.equal(rig.tap(track), true);
  assert.match(rig.iframes[0].src, /\/track000001\?autoplay=1&mute=0/);
  assert.equal(rig.iframes.length, 1);
  assert.equal(rig.tap(second), false, 'do not replace a player that is still connecting');
  rig.tick();
  assert.equal(rig.tap(track), false, 'the stalled preview can open on YouTube');
});

test('closing the sponsor popup stops its tapped preview even when autoplay is disabled', () => {
  for (const options of [{ reducedMotion: true }, { saveData: true }]) {
    const rig = multiTrackRig(false, false, 390, options);
    const [track, other] = rig.tracks;
    const closest = track.closest;
    track.closest = (selector) => selector === '.mpe-vid' ? track : closest(selector);
    assert.equal(rig.tap(track), true);
    const holder = rig.iframes[0].parentNode;
    rig.window.lpStopPreviewIn({ contains: (el) => el === other });
    assert.equal(holder.isConnected, true);
    rig.window.lpStopPreviewIn({ contains: (el) => el === track });
    assert.equal(holder.isConnected, false);
    assert.equal(rig.np.classList.contains('on'), false);
  }
});

test('the touch sponsor iframe and its playback controls share the thumbnail stacking context', () => {
  const rig = multiTrackRig(false);
  const [track, other] = rig.tracks;
  const closest = track.closest;
  track.closest = (selector) => selector === '.mpe-vid' ? track : closest(selector);
  assert.equal(rig.tap(track), true);
  const [iframe] = rig.iframes;
  const holder = iframe.parentNode;
  rig.notify(iframe, { playerState: 1, muted: false, currentTime: .3 });
  const controls = track.children.find((el) => el.classList.contains('lp-pvc-touch'));
  assert.equal(holder.parentNode, track);
  assert.ok(holder.classList.contains('sponsor'));
  assert.ok(controls.classList.contains('on'));
  const css = rig.document.head.children[0].textContent;
  assert.match(css, /\.lp-hold\.sponsor \{ position: absolute; inset: 0; z-index: 1;/);
  assert.match(css, /\.lp-pvc \{[^}]*z-index: 3;/);
  assert.equal(rig.tap(other), true);
  assert.equal(holder.isConnected, false);
  assert.equal(rig.iframes.at(-1).parentNode, other);
});

test('Music Play requests sound on a new owner before its preview starts', () => {
  const rig = multiTrackRig(false, true);
  rig.see([rig.tracks[0]]);
  rig.tick();
  const [iframe] = rig.iframes;
  rig.notify(iframe, { playerState: 1, currentTime: .3, muted: true });
  rig.row.scrollLeft = 320;
  rig.window.lpPlaySection(rig.section);
  const destination = rig.iframes.at(-1);
  assert.equal(iframe.isConnected, false);
  assert.equal(destination.parentNode, rig.tracks[1]);
  assert.match(destination.src, /\/track000002\?autoplay=1&mute=0/);
  rig.notify(destination, { playerState: 1, currentTime: 0, muted: false });
  assert.equal(destination.classList.contains('on'), false);
  rig.notify(destination, { currentTime: .3 });
  rig.notify(destination, { playerState: 0 });
  assert.match(rig.iframes.at(-1).src, /\/track000003\?autoplay=1&mute=0/);
});

test('a touch swipe stays muted and resumes the next preview after sound was refused', () => {
  const rig = multiTrackRig(false, true);
  rig.window.lpPlaySection(rig.section);
  const [iframe] = rig.iframes;
  rig.notify(iframe, { playerState: 1, muted: true });
  rig.notify(iframe, { playerState: 2, muted: true });
  assert.deepEqual(rig.commands.slice(-2).map((c) => c.func), ['mute', 'playVideo']);
  rig.notify(iframe, { playerState: 1, muted: true });
  assert.equal(rig.np, null);
  rig.commands.length = 0;

  rig.touch(rig.tracks[0]);
  rig.row.scrollLeft = 320;
  rig.see([rig.tracks[1]]);
  rig.scroll(rig.row);
  rig.tick();
  const destination = rig.iframes.at(-1);
  assert.equal(iframe.isConnected, false);
  assert.match(destination.src, /\/track000002\?autoplay=1&mute=1/);
  assert.equal(destination.classList.contains('on'), false);
  rig.notify(destination, { playerState: 1, muted: true, currentTime: .3 });
  assert.equal(destination.classList.contains('on'), true);
  assert.equal(rig.np, null);
});

test('touch Next, Previous and autoplay bring the playing rank into view without a vertical scroll changing it', () => {
  const rig = multiTrackRig(false, true);
  rig.window.lpPlaySection(rig.section);
  const [iframe] = rig.iframes;
  rig.notify(iframe, { playerState: 1, muted: false, currentTime: .3 });
  rig.tracks.forEach((track) => track.setInView(false));
  rig.scroll();
  rig.clickBar(rig.np._parts.nextBtn);
  assert.equal(rig.row.scrollLeft, 310, 'center rank 02');
  const second = rig.iframes.at(-1);
  assert.equal(second.parentNode, rig.tracks[1]);
  rig.scroll();
  assert.equal(iframe.isConnected, false);
  rig.notify(second, { playerState: 1, muted: false, currentTime: .3 });
  rig.notify(second, { playerState: 0 });
  assert.equal(rig.row.scrollLeft, 630, 'center rank 03 after autoplay');
  rig.notify(rig.iframes.at(-1), { playerState: 1, muted: false, currentTime: .3 });
  rig.clickBar(rig.np._parts.prevBtn);
  assert.equal(rig.row.scrollLeft, 310, 're-center rank 02 on Previous');
  assert.equal(rig.iframes.filter((f) => f.isConnected).length, 1);

  const previous = rig.iframes.at(-1);
  rig.row.scrollLeft = 0;
  rig.scroll();
  assert.equal(previous.parentNode, rig.tracks[1]);
  rig.scroll(rig.row);
  assert.equal(rig.iframes.at(-1), previous, 'ignore scroll events from a programmatic reveal');
  rig.tracks.forEach((track) => track.setInView(true));
  rig.touch(rig.tracks[1]);
  rig.scroll(rig.row);
  assert.equal(rig.iframes.at(-1).parentNode, rig.tracks[0], 'a horizontal swipe does switch legacy playback');
});

test('touch Play uses the centered card after returning to the Music tab', () => {
  const rig = multiTrackRig(false, true);
  assert.equal(rig.window.lpPlaySection({ tagName: 'SECTION', querySelectorAll: () => [] }), false);
  rig.row.scrollLeft = 640;
  assert.equal(rig.window.lpPlaySection(rig.section), true);
  assert.equal(rig.row.scrollLeft, 630);
  assert.equal(rig.iframes[0].parentNode, rig.tracks[2]);
  assert.match(rig.iframes[0].src, /\/track000003\?/);
  assert.equal(rig.tracks[1].querySelector('img').loading, 'eager', 'prepare the preceding destination');
  assert.equal(rig.tracks[0].querySelector('img').loading, 'eager', 'prepare the wrapped destination');
});

test('a playing card flips one rank per touch gesture in both directions while taps and vertical drags pass through', () => {
  const rig = multiTrackRig(false, true);
  rig.window.lpPlaySection(rig.section);
  const [iframe] = rig.iframes;
  rig.notify(iframe, { playerState: 1, muted: false, currentTime: .3 });
  assert.equal(rig.gesture(rig.tracks[0], -120, 8), true);
  assert.equal(rig.row.scrollLeft, 310);
  const second = rig.iframes.at(-1);
  assert.equal(second.parentNode, rig.tracks[1]);
  rig.notify(second, { playerState: 1, muted: false, currentTime: .3 });
  assert.equal(rig.gesture(rig.tracks[1], -120, 8, true), false);
  assert.equal(rig.gesture(rig.tracks[1], -30, 125), false);
  assert.equal(rig.gesture(rig.tracks[1], 2, 2), false);
  assert.equal(rig.row.scrollLeft, 310);
  assert.equal(rig.gesture(rig.tracks[1], 120, 6), true);
  assert.equal(rig.row.scrollLeft, 0);
  assert.equal(rig.iframes.at(-1).parentNode, rig.tracks[0]);
  assert.equal(iframe.isConnected, false);
  assert.equal(second.isConnected, false);
});

test('the touch preview hands taps to the card and exposes site-owned play, captions and sound buttons', () => {
  const rig = multiTrackRig(false, true);
  rig.see([rig.tracks[0]]);
  rig.tick();
  rig.notify(rig.iframes[0], { playerState: 1, muted: true, currentTime: .3 });
  const css = rig.document.head.children[0].textContent;
  assert.match(css, /\.lp-prev\s*\{[^}]*pointer-events: none/);
  assert.match(css, /:has\(> \.lp-pvc-touch\)::after\s*\{[^}]*inset: 0; z-index: 2/);
  const controls = rig.tracks[0].children.find((node) => node.classList.contains('lp-pvc-touch'));
  const [sound, captions, play] = controls.children;
  const click = (button) => controls.dispatch('click', {
    target: { closest: () => button },
    preventDefault() {},
    stopPropagation() {},
  });
  click(play);
  assert.equal(rig.commands.at(-1).func, 'pauseVideo');
  assert.equal(play.ariaLabel, 'Resume');
  assert.equal(rig.np, null);
  click(play);
  assert.equal(rig.commands.at(-1).func, 'playVideo');
  click(captions);
  assert.equal(captions.getAttribute('aria-pressed'), 'true');
  click(sound);
  assert.equal(sound.getAttribute('aria-pressed'), 'true');
  assert.equal(rig.np, null);
});

test('a finger swipe works in the phone layout even with a primary mouse', () => {
  const rig = multiTrackRig(true, true, 390);
  rig.window.lpPlaySection(rig.section);
  assert.equal(rig.gesture(rig.tracks[0], -120, 8), true);
  assert.equal(rig.row.scrollLeft, 310);
  assert.equal(rig.iframes.at(-1).parentNode, rig.tracks[1]);
  assert.match(rig.iframes.at(-1).src, /\/track000002\?/);
  assert.equal(rig.gesture(rig.tracks[1], 120, 8), true);
  assert.equal(rig.row.scrollLeft, 0);
  assert.equal(rig.iframes.at(-1).parentNode, rig.tracks[0]);
});

test('a paused automatic homepage preview keeps its poster until it leaves view', () => {
  const rig = multiTrackRig(false, true, 390, { homeFeed: true });
  rig.see([rig.tracks[0]]);
  rig.tick();
  const [iframe] = rig.iframes;
  rig.notify(iframe, { playerState: 1, muted: true, currentTime: .3 });
  const controls = rig.tracks[0].children.find((node) => node.classList.contains('lp-pvc-touch'));
  controls.dispatch('click', {
    target: { closest: () => controls.children[2] },
    preventDefault() {},
    stopPropagation() {},
  });
  rig.scroll();
  assert.equal(iframe.isConnected, true);
  assert.equal(iframe.classList.contains('lp-paused'), true);
  assert.equal(rig.np, null);

  rig.tracks[0].setInView(false);
  rig.row.scrollLeft = 320;
  rig.see([rig.tracks[1]]);
  assert.equal(iframe.isConnected, false);
  assert.equal(rig.np, null);
  rig.tick();
  assert.equal(rig.iframes.at(-1).parentNode, rig.tracks[1]);
});

test('turning on sound while a touch preview is paused leaves it ready to resume', () => {
  const rig = multiTrackRig(false, true);
  rig.see([rig.tracks[0]]);
  rig.tick();
  const [iframe] = rig.iframes;
  rig.notify(iframe, { playerState: 1, muted: true, currentTime: .3 });
  const controls = rig.tracks[0].children.find((node) => node.classList.contains('lp-pvc-touch'));
  const [sound, , play] = controls.children;
  const click = (button) => controls.dispatch('click', {
    target: { closest: () => button },
    preventDefault() {},
    stopPropagation() {},
  });
  click(play);
  rig.notify(iframe, { playerState: 2, muted: true });
  rig.commands.length = 0;
  click(sound);
  assert.deepEqual(rig.commands.map((command) => command.func), ['unMute', 'setVolume']);
  assert.equal(play.ariaLabel, 'Resume');
  assert.equal(rig.np, null);
  assert.equal(iframe.classList.contains('lp-paused'), true);
  click(play);
  assert.equal(rig.commands.at(-1).func, 'playVideo');
  assert.equal(iframe.classList.contains('lp-paused'), false);
});

test('muting a paused desktop preview leaves an on-card Resume button after the bar hides', () => {
  const rig = multiTrackRig(true);
  rig.window.lpPlaySection(rig.section);
  const [iframe] = rig.iframes;
  rig.notify(iframe, { playerState: 1, muted: false, currentTime: .3 });
  const controls = rig.tracks[0].children.find((node) => node.classList.contains('lp-pvc'));
  const [sound, , play] = controls.children;
  const click = (button) => controls.dispatch('click', {
    target: { closest: () => button },
    preventDefault() {},
    stopPropagation() {},
  });
  click(play);
  rig.notify(iframe, { playerState: 2, muted: false });
  click(sound);
  rig.notify(iframe, { playerState: 2, muted: true });
  assert.equal(rig.np, null);
  assert.equal(iframe.isConnected, true);
  assert.equal(play.ariaLabel, 'Resume');
  assert.equal(play.getAttribute('aria-pressed'), 'true');
  assert.match(rig.document.head.children[0].textContent, /\.lp-pvc:not\(\.lp-pvc-touch\) \.lp-play:not\(\[aria-pressed="true"\]\) \{ display: none; \}/);
  click(play);
  assert.deepEqual(rig.commands.slice(-2).map((command) => command.func), ['mute', 'playVideo']);
  assert.equal(play.getAttribute('aria-pressed'), 'false');
});

test('touch Play keeps the thumbnail visible until the player clock advances', () => {
  const rig = multiTrackRig(false, true);
  rig.window.lpPlaySection(rig.section);
  const [iframe] = rig.iframes;
  assert.equal(iframe.classList.contains('on'), false);
  rig.tracks[0].setInView(false);
  rig.scroll();
  assert.equal(rig.np, null);
  assert.equal(iframe.classList.contains('on'), false, 'docking does not reveal an unstarted player');
  rig.notify(iframe, { playerState: 1, currentTime: 0, muted: false });
  assert.equal(iframe.classList.contains('on'), false);
  rig.notify(iframe, { playerState: 3, currentTime: .3 });
  assert.equal(iframe.classList.contains('on'), false, 'buffering is not playback');
  rig.notify(iframe, { playerState: 1 });
  assert.equal(iframe.classList.contains('on'), false);
  rig.notify(iframe, { currentTime: .5 });
  assert.equal(iframe.classList.contains('on'), true);
  assert.equal(rig.np.classList.contains('on'), true);
});

test('opted-in decks own swipe; outgoing feeds stop their active player and dock', () => {
  for (const mouse of [false, true]) {
    const rig = multiTrackRig(mouse, true, 390, { homeFeed: true, reducedMotion: true });
    rig.window.lpPlaySection(rig.section);
    const [iframe] = rig.iframes;
    assert.equal(iframe.parentNode, rig.tracks[0]);
    rig.notify(iframe, { playerState: 1, muted: false, currentTime: .3 });
    assert.equal(rig.gesture(rig.tracks[0], -120, 8), false);
    assert.equal(iframe.parentNode, rig.tracks[0]);
    rig.row.scrollLeft = 320;
    rig.scroll(rig.row);
    assert.equal(rig.np.classList.contains('on'), true);
    assert.equal(rig.iframes.length, 1);
    rig.window.lpStopPreviewIn({ contains: (el) => el === rig.tracks[0] });
    assert.equal(iframe.isConnected, false);
    assert.equal(rig.np.classList.contains('on'), false);
  }
});

test('Music Index widget renders a localized Play button wired to lpPlaySection', () => {
  const widget = asset('music-chart-widget.js');
  const i18n = asset('i18n.js');
  assert.match(widget, /class="ymu-play"[^>]*>.*<span>Play<\/span><\/button>/);
  assert.match(widget, /window\.lpPlaySection\?\.\(mount\)/);
  assert.match(i18n, /"Play":\s*\[/);
  assert.match(i18n, /"Pause":\s*\[/);
  assert.match(i18n, /"Resume":\s*\[/);
});
