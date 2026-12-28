window.pocketOffice = (() => {
  let cueTimer;
  const thinking = new Set();
  const editionNames = ['lucas', 'walt', 'arnold', 'alan', 'carlos'];
  let counts = {files: 0, vault: 0, checks: 0};

  function renderEditionStamp(edition, copyNumber) {
    const index = editionNames.indexOf(edition);
    if (index === -1) return;
    const badge = `${edition.toUpperCase()} · ${String(index + 1).padStart(2, '0')}/05`;
    const serial = Number.isInteger(copyNumber) && copyNumber > 0
      ? ` · #${String(copyNumber).padStart(4, '0')}` : '';
    document.getElementById('licenseEditionStamp').textContent = badge;
    document.getElementById('roomEditionStamp').textContent = badge + serial;
  }

  function mount(edition) {
    const scene = document.getElementById('officeScene');
    const hardware = Object.hasOwn(roomHardware, edition) && roomHardware[edition];
    if (!scene || !hardware) return;
    renderEditionStamp(edition);
    const {frame: [x, y, w, h], wall: [top, bottom, left, right]} = hardware;
    const [upperSeam, lowerSeam] = hardware.seams;
    for (const [key, value] of Object.entries({
      '--room-ratio': w / h,
      '--upper-band': (upperSeam - y) / w,
      '--lower-band': (y + h - lowerSeam) / w,
      '--wall-top': (upperSeam - top) / w,
      '--wall-bottom': (bottom - lowerSeam) / w,
      '--wall-left': (left - x) / w,
      '--wall-right': (x + w - right) / w
    })) scene.parentElement.style.setProperty(key, value);
    const [upper, lower] = instruments(edition, hardware);
    const band = (name, start, end, aspect, contents = '') =>
      `<svg class="office-band office-${name}-band" viewBox="${x} ${start} ${w} ${end - start}" preserveAspectRatio="${aspect}">
        <use href="#office-plate"/>
        ${contents}
      </svg>`;
    scene.innerHTML = `<svg width="0" height="0" aria-hidden="true"><defs>
      <image id="office-plate" href="rooms/${edition}-room-plate.webp" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"/>
      <image id="office-atlas" href="rooms/${edition}-hardware.webp" x="${x}" y="${y}" width="${w}" height="${2 * h}"/>
      </defs></svg>
      ${band('upper', y, upperSeam, 'xMidYMin slice', '<use href="#office-atlas"/>' + upper)}
      ${band('wall', upperSeam, lowerSeam, 'none')}
      ${edition === 'lucas' ? '<div class="office-film-edge"></div>' : ''}
      ${band('lower', lowerSeam, y + h, 'xMidYMax slice', '<use href="#office-atlas"/>' + lower)}`;
    renderCounts();
    setClockPhase();
  }

  function instruments(edition, r) {
    const h = r.frame[3];
    const rect = ([x,y,w,h]) => `x="${x}" y="${y}" width="${w}" height="${h}"`;
    const anchored = ([x,y], contents) => `<g transform="translate(${x} ${y})">${contents}</g>`;
    const sprite = (box, name, cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2) => {
      const [x,y,w,h0] = box;
      return anchored([cx,cy], `<g class="${name}"><svg ${rect([x-cx,y-cy,w,h0])} viewBox="${x} ${y} ${w} ${h0}">
        <use href="#office-atlas" y="-${h}"/>
      </svg></g>`);
    };
    const gradient = (id, color) => `<radialGradient id="${id}"><stop stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
    const glow = ([x,y,rx,ry], name, id) => `<ellipse class="${name}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="url(#${id})"/>`;
    const needle = ([x,y,length], name) => anchored([x,y], `<path class="office-needle ${name}" d="M0 0V-${length}"/>`);
    const flaps = ([x,y,w,height], labels, countKeys = []) => {
      const width = w / labels.length;
      const middle = height / 2;
      const countWidth = 39;
      return anchored([x,y], `<g class="office-flaps">
        <rect width="${w}" height="${height}" rx="3" fill="#171715"/>
        ${labels.map((label,i) => {
          const key = countKeys[i];
          const labelX = (width - (key ? countWidth : 0)) / 2;
          return anchored([i * width, 0], `<g class="office-flap">
            <rect width="${width - 1}" height="${middle}" rx="2" fill="#292826"/>
            <rect y="${middle}" width="${width - 1}" height="${middle}" rx="2" fill="#1d1c1a"/>
            <path d="M0 ${middle}h${width - 1}" stroke="#090909" stroke-width="2"/>
            <text x="${labelX}" y="${middle}">${label}</text>
            ${key ? `<path d="M${width - countWidth} 0v${height}" stroke="#050504"/>
              <text x="${width - countWidth / 2}" y="${middle}" data-office-count="${key}">0</text>` : ''}
          </g>`);
        }).join('')}
        ${countKeys.length ? '' : labels.slice(1).map((_,i) =>
          `<text class="office-flap-separator" x="${(i + 1) * width}" y="${middle}">·</text>`).join('')}
      </g>`);
    };

    switch (edition) {
      case 'lucas':
        return [`<defs>${gradient('office-red','#ff5538')}<linearGradient id="office-film-sheen" x2=".9" y2="1">
          <stop offset=".24" stop-color="#ffe9bd" stop-opacity="0"/><stop offset=".48" stop-color="#ffe9bd"/>
          <stop offset=".66" stop-color="#ffe9bd" stop-opacity="0"/></linearGradient></defs>
          <svg ${rect(r.film)}><rect class="office-film" width="100%" height="100%" fill="url(#office-film-sheen)"/></svg>
          ${glow(r.tally, 'office-tally', 'office-red')}
          ${sprite(r.dial, 'office-aperture')}`,
          anchored(r.steam, '<g class="office-steam"><path d="M0 0C10-24-19-35-11-55S8-76-4-101"/><path d="M7-2C-8-21 12-37 1-54S-11-78 3-98"/><path d="M-6 0C-12-16 8-28-2-44S-20-61-10-78"/></g>')];
      case 'walt':
        const [lx, ly] = r.lamp;
        return [`<defs>${gradient('office-amber','#ffd58a')}</defs>
          ${glow([lx, ly + 76, 177, 129], 'office-lamp', 'office-amber')}
          ${needle(r.clock, 'office-clock')}`,
          r.focusStops.map(cx => `<path class="office-focus" d="M${cx-18} 728h36"/>`).join('')];
      case 'arnold':
        return [flaps(r.flaps, ['FILES','VAULT','CHECK'], ['files','vault','checks']),
          `${needle(r.balance, 'office-balance')}
          <path class="office-receipt" d="M765 569q75 11 110 2l51 165q-56-7-116 10z"/>
          ${sprite(r.stamp, 'office-stamp', 1370, 612)}`];
      case 'alan':
        return [`${r.reels.map(([x,y,w,h,cx,cy]) => sprite([x,y,w,h], 'office-reel', cx,cy)).join('')}
          ${r.meters.map(args => needle(args, 'office-vu')).join('')}`,
          `${r.faders.map(box => sprite(box, 'office-fader')).join('')}
          <svg class="office-scope" ${rect(r.scope)} viewBox="0 0 459 84">
            <defs><pattern id="office-scope-grid" width="23" height="21" patternUnits="userSpaceOnUse"><path d="M23 0H0V21" stroke="#8acbb5" stroke-opacity=".15" fill="none"/></pattern></defs>
            <rect width="459" height="84" fill="#222b29"/>
            <rect width="459" height="84" fill="url(#office-scope-grid)"/>
            <path class="office-wave" d="M-230 45Q-219 22-207 45T-184 45Q-172 68-161 45T-138 45Q-126 16-115 45T-92 45Q-80 57-69 45T-46 45Q-34 17-23 45T0 45Q11 22 23 45T46 45Q58 68 69 45T92 45Q104 16 115 45T138 45Q150 57 161 45T184 45Q196 17 207 45T230 45Q241 22 253 45T276 45Q288 68 299 45T322 45Q334 16 345 45T368 45Q380 57 391 45T414 45Q426 17 437 45T460 45Q472 22 483 45T506 45"/>
          </svg>`];
      case 'carlos': {
        const [x,y,w,h] = r.leds;
        return [flaps(r.flaps, ['HOOK','ANGLE','SHIP']),
          `<defs>${gradient('office-violet','#bb7cff')}</defs>
          ${Array.from({length: 22}, (_,i) => `<rect class="office-led" style="--led:${i}" ${rect([x+i*w/22,y,6,h])} rx="2"/>`).join('')}
          ${glow(r.tally,'office-tally','office-violet')}
          ${sprite(r.arm.slice(0,4), 'office-arm', ...r.arm.slice(4))}
          ${r.verdicts.map((box,i) => `<rect class="office-verdict" data-verdict="${['ship','tweak','rethink'][i]}" ${rect(box)} rx="7"/>`).join('')}`];
      }
    }
  }

  function setClockPhase() {
    const now = new Date();
    document.getElementById('chatCard')?.style.setProperty('--office-clock-phase', `-${now.getSeconds() + now.getMilliseconds() / 1000}s`);
  }
  function pulse(kind, text = '') {
    const card = document.getElementById('chatCard');
    if (!card || card.hidden) return;
    clearTimeout(cueTimer);
    card.removeAttribute('data-office-cue');
    void card.offsetWidth;
    card.dataset.officeCue = kind;
    if (kind === 'drop' || kind === 'reply') card.dataset.officeFocus = kind;
    if (kind === 'reply') {
      const verdict = text.match(/(?:^|\n)\s*(?:verdict:\s*)?(ship it|tweak hook|rethink)[.!]?\s*$/i)?.[1].toLowerCase();
      if (verdict) card.dataset.officeVerdict = verdict.split(' ')[0];
      else delete card.dataset.officeVerdict;
    }
    cueTimer = setTimeout(() => card.removeAttribute('data-office-cue'), 700);
  }

  function updateCounts(drafts, activeBook, isPersonal) {
    const active = drafts[activeBook];
    counts = {
      files: active?.items.filter(item => item.kind === 'file' && item.signature && !item.sample).length ?? 0,
      vault: Object.entries(drafts).filter(([goal, draft]) => isPersonal(goal) && draft.built).length,
      checks: active?.thread?.filter(message => message.role === 'bot').length ?? 0
    };
    renderCounts();
  }

  function renderCounts() {
    for (const cell of document.querySelectorAll('[data-office-count]')) {
      const next = String(counts[cell.dataset.officeCount]);
      if (cell.textContent !== next) {
        cell.textContent = next;
        cell.style.setProperty('--count-length', next.length);
      }
    }
  }

  function reset() {
    const card = document.getElementById('chatCard');
    clearTimeout(cueTimer);
    for (const state of ['cue', 'focus', 'verdict']) card.removeAttribute('data-office-' + state);
    setClockPhase();
  }

  function setThinking(source, active) {
    if (active) thinking.add(source);
    else thinking.delete(source);
    document.getElementById('chatCard')?.toggleAttribute('data-office-thinking', thinking.size > 0);
  }

  return {mount, renderEditionStamp, pulse, updateCounts, reset, setThinking};
})();

window.pocketChat = (() => {
  const motion = () => matchMedia('(prefers-reduced-motion: reduce)');
  const pausedReplies = new Set();
  let pendingReply;

  function markThinking(stream, before = null) {
    const bubble = document.createElement('div');
    bubble.className = 'msg bot thread-text';
    bubble.dataset.chatTyping = '';
    bubble.setAttribute('aria-hidden', 'true');
    bubble.append(...Array.from({length: 3}, () => document.createElement('span')));
    stream.insertBefore(bubble, before);
    window.pocketOffice.setThinking('chat', true);
    const active = () => bubble.isConnected;
    const finish = () => {
      const connected = bubble.isConnected;
      bubble.remove();
      window.pocketOffice.setThinking('chat', Boolean(stream.querySelector('[data-chat-typing]')));
      return connected;
    };
    return {active, finish};
  }

  function thinking(stream, before) {
    return markThinking(stream, before).finish;
  }

  function afterPending(send) {
    const pending = pendingReply;
    return pending?.active() ? pending.done.then(current => current ? afterPending(send) : undefined) : send();
  }

  async function reply(produce, show) {
    const card = document.getElementById('chatCard');
    const stream = document.getElementById('chatStream');
    card.dataset.view = 'chat';
    const {active, finish} = markThinking(stream);
    stream.scrollTo({top: stream.scrollHeight, behavior: 'instant'});
    const started = performance.now();
    let pending, connected;
    try {
      const result = produce();
      if (typeof result !== 'string') {
        let release;
        const done = new Promise(resolve => { release = resolve; });
        pendingReply = pending = {active, done, release};
      }
      const text = typeof result === 'string' ? result : await result;
      const pause = Math.max(0, 420 - (performance.now() - started));
      const deliver = () => {
        connected = finish();
        if (connected) show(text);
      };
      if (motion().matches || !pause) return deliver();
      await new Promise((resolve, reject) => {
        const complete = () => {
          if (!pausedReplies.delete(complete)) return;
          clearTimeout(timer);
          try {
            deliver();
            resolve();
          } catch (error) { reject(error); }
        };
        const timer = setTimeout(complete, pause);
        pausedReplies.add(complete);
      });
    } catch (error) {
      connected = finish() || connected;
      throw error;
    } finally {
      if (pending) {
        if (pendingReply === pending) pendingReply = undefined;
        pending.release(connected);
      }
    }
  }

  function flushReplies() {
    for (const complete of pausedReplies) complete();
  }

  function reveal(message, text) {
    if (motion().matches) return;
    const segments = text.match(/\S+\s*|\s+/gu) || [];
    if (segments.length < 2) return;
    const size = Math.ceil(segments.length / 12);
    const chunks = [];
    let delay = 0;
    for (let i = 0; i < segments.length; i += size) {
      const chunk = document.createElement('span');
      chunk.className = 'chat-reveal';
      chunk.textContent = segments.slice(i, i + size).join('');
      chunk.style.setProperty('--chat-reveal-delay', delay + 'ms');
      chunks.push(chunk);
      delay += /[.!?…][”"']?\s*$/u.test(chunk.textContent) ? 102 : 66;
    }
    message.replaceChildren(...chunks);
  }

  return {thinking, reply, reveal, flushReplies, afterPending};
})();

// Fades what runs past an edge of the chat scroller. Each bubble is masked rather than
// the scroller, which would stop their backdrop-filter from seeing the room.
window.pocketStreamEdges = (() => {
  function update(stream) {
    const box = stream.getBoundingClientRect();
    const above = stream.scrollTop > 1;
    const below = stream.scrollHeight - stream.clientHeight - stream.scrollTop > 1;
    for (const item of stream.querySelectorAll(':scope > :not([data-history]), :scope > [data-history] > *')) {
      const {top, height} = item.getBoundingClientRect();
      const start = box.top - top;
      const end = box.bottom - top;
      const stops = [];
      if (above && height && start + 40 > 0) stops.push(`transparent ${start + 2}px`, `#000 ${start + 40}px`);
      if (below && height && end - 18 < height) stops.push(`#000 ${end - 18}px`, `transparent ${end}px`);
      const mask = stops.length ? `linear-gradient(to bottom, ${stops.join(', ')})` : '';
      item.style.webkitMaskImage = mask;
      item.style.maskImage = mask;
    }
  }

  function watch(stream) {
    const refresh = () => update(stream);
    for (const type of ['scroll', 'toggle', 'animationend']) stream.addEventListener(type, refresh, true);
    new ResizeObserver(refresh).observe(stream);
    new MutationObserver(refresh).observe(stream, {childList: true, subtree: true, attributeFilter: ['class', 'hidden', 'open']});
  }

  return {update, watch};
})();

globalThis.document?.addEventListener?.('DOMContentLoaded', () => {
  const stream = document.getElementById('chatStream');
  if (stream) window.pocketStreamEdges.watch(stream);
});
