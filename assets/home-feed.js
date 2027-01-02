(() => {
  const scope = '.lp-home > [data-lp-feed]';
  const states = new WeakMap();
  const tr = (label) => window.LP_I18N?.t(label) || label;
  const rtl = (node) => getComputedStyle(node).direction === 'rtl';
  const stop = (mount) => window.lpStopPreviewIn?.(mount);

  function element(tag, cls) {
    const el = document.createElement(tag);
    el.className = cls;
    return el;
  }

  function arrow(label, glyph, click) {
    const button = element('button', 'lp-feed-arrow');
    button.type = 'button';
    button.dataset.noI18n = '';
    button.setAttribute('aria-label', tr(label));
    button.textContent = glyph;
    button.addEventListener('click', click);
    return button;
  }

  function country(mount, select, header) {
    if (!select || !header || !select.options.length) return;
    const slot = element('div', 'lp-feed-country');
    const label = element('label', 'lp-feed-country-label');
    if (!select.id) select.id = `${mount.id}-country`;
    label.htmlFor = select.id;
    label.textContent = tr('Country');
    const picker = select.closest('.nw-wpick') || select;
    picker.before(slot);
    function step(dir) {
      const choices = [...select.options].filter((option) => !option.disabled && !option.hidden);
      if (choices.length < 2) return;
      const index = choices.findIndex((option) => option.value === select.value);
      select.value = choices[(index + dir + choices.length) % choices.length].value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const prev = arrow('Previous country', '‹', () => step(-1));
    const next = arrow('Next country', '›', () => step(1));
    slot.append(label, prev, picker, next);
    const sync = () => {
      const single = [...select.options].filter((option) => !option.disabled && !option.hidden).length < 2;
      prev.disabled = next.disabled = single;
      slot.hidden = picker.hidden || !select.options.length;
    };
    select.addEventListener('change', () => stop(mount), true);
    select.addEventListener('change', sync);
    document.addEventListener('lp:lang', () => {
      label.textContent = tr('Country');
      prev.setAttribute('aria-label', tr('Previous country'));
      next.setAttribute('aria-label', tr('Next country'));
    });
    new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden'] });
    sync();
    return { select, sync };
  }

  function deckNav(item, title) {
    let deck, index = 0, settled, observer, listeners, frame = 0;
    let active = false, scrolling = false;
    const state = (value) => { deck.dataset.lpDeckState = value; };
    const nav = element('div', 'lp-feed-pager');
    const count = element('span', 'lp-feed-position');
    count.setAttribute('role', 'status');
    count.setAttribute('aria-atomic', 'true');
    count.dataset.noI18n = '';
    nav.setAttribute('role', 'group');
    nav.setAttribute('aria-label', `${tr(item === 'story' ? 'Stories in' : 'Videos in')} ${tr(title)}`);
    const cards = () => deck ? [...deck.children] : [];
    const prevLabel = item === 'story' ? 'Previous story' : 'Previous video';
    const nextLabel = item === 'story' ? 'Next story' : 'Next video';
    const prev = arrow(prevLabel, '‹', () => go(index - 1));
    const next = arrow(nextLabel, '›', () => go(index + 1));
    nav.append(prev, count, next);
    function paint(at, length) {
      index = at;
      const label = `${length ? index + 1 : 0} / ${length}`;
      if (count.textContent !== label) count.textContent = label;
      const focused = document.activeElement;
      prev.disabled = !length || index === 0;
      next.disabled = index + 1 >= length;
      if (focused === prev && prev.disabled && !next.disabled) next.focus({ preventScroll: true });
      if (focused === next && next.disabled && !prev.disabled) prev.focus({ preventScroll: true });
    }
    function prewarm(list, at) {
      const cardWidth = list[at]?.getBoundingClientRect().width;
      const visible = cardWidth ? Math.max(1, Math.round(deck.clientWidth / cardWidth)) : 1;
      for (const card of list.slice(Math.max(0, at - 2), at + visible + 2)) {
        for (const img of card.querySelectorAll('img')) {
          img.loading = 'eager';
          img.decoding = 'async';
        }
      }
    }
    function distance(card) {
      const a = card.getBoundingClientRect(), b = deck.getBoundingClientRect();
      return rtl(deck) ? a.right - b.right : a.left - b.left;
    }
    function update(force = false) {
      if (!deck?.clientWidth) return;
      const list = cards();
      let best = 0, delta = Infinity;
      list.forEach((card, i) => {
        const d = Math.abs(distance(card));
        if (d < delta) { best = i; delta = d; }
      });
      if (force || best !== index) prewarm(list, best);
      paint(best, list.length);
    }
    function settle() {
      clearTimeout(settled);
      if (active || !scrolling) return;
      scrolling = false;
      update();
      state('IDLE');
      deck.dispatchEvent(new CustomEvent('lp:deck-settled', { bubbles: true, detail: { index } }));
    }
    function waitForEnd() {
      clearTimeout(settled);
      if (!active) settled = setTimeout(settle, 150);
    }
    function onScroll() {
      scrolling = true;
      state(active ? 'DRAGGING' : 'SETTLING');
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
      waitForEnd();
    }
    function startDrag(event) {
      if (event.pointerType === 'touch') return;
      active = true;
      state('DRAGGING');
      clearTimeout(settled);
    }
    function endDrag(event) {
      if (!active || event.pointerType === 'touch' || event.targetTouches?.length) return;
      active = false;
      state(scrolling ? 'SETTLING' : 'IDLE');
      if (scrolling) waitForEnd();
    }
    function scrollTo(card, behavior) {
      const max = deck.scrollWidth - deck.clientWidth;
      const left = deck.scrollLeft + distance(card);
      deck.scrollTo({ left: rtl(deck) ? Math.min(0, Math.max(-max, left)) : Math.max(0, Math.min(max, left)), behavior });
    }
    function go(to) {
      const list = cards();
      if (to < 0 || to >= list.length || to === index) return;
      window.lpSuppressDeckPreview?.(deck);
      prewarm(list, to);
      paint(to, list.length);
      scrollTo(list[to], matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
    }
    nav.addEventListener('keydown', (event) => {
      if (event.target !== prev && event.target !== next) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const forward = rtl(nav) ? 'ArrowLeft' : 'ArrowRight';
      const backward = rtl(nav) ? 'ArrowRight' : 'ArrowLeft';
      let to;
      if (event.key === forward) to = index + 1;
      else if (event.key === backward) to = index - 1;
      else if (event.key === 'Home') to = 0;
      else if (event.key === 'End') to = cards().length - 1;
      if (to == null) return;
      event.preventDefault();
      go(to);
    });
    document.addEventListener('lp:lang', () => {
      nav.setAttribute('aria-label', `${tr(item === 'story' ? 'Stories in' : 'Videos in')} ${tr(title)}`);
      prev.setAttribute('aria-label', tr(prevLabel));
      next.setAttribute('aria-label', tr(nextLabel));
    });
    return {
      refresh(nextDeck, reset) {
        if (deck !== nextDeck) {
          clearTimeout(settled);
          if (frame) cancelAnimationFrame(frame);
          frame = 0;
          if (deck) state('IDLE');
          active = scrolling = false;
          listeners?.abort();
          observer?.disconnect();
          deck = nextDeck;
          if (deck) {
            listeners = new AbortController();
            const options = { signal: listeners.signal, passive: true };
            state('IDLE');
            deck.setAttribute('data-lp-deck', '');
            deck.addEventListener('scroll', onScroll, options);
            deck.addEventListener('scrollend', settle, options);
            deck.addEventListener('pointerdown', startDrag, options);
            deck.addEventListener('touchstart', startDrag, options);
            deck.addEventListener('touchend', endDrag, options);
            deck.addEventListener('touchcancel', endDrag, options);
            document.addEventListener('pointerup', endDrag, options);
            document.addEventListener('pointercancel', endDrag, options);
            observer = new ResizeObserver(() => update(true));
            observer.observe(deck);
          }
        }
        nav.hidden = !cards().length;
        if (deck && deck.nextElementSibling !== nav) deck.after(nav);
        if (reset) {
          deck?.scrollTo({ left: 0, behavior: 'instant' });
          const list = cards();
          prewarm(list, 0);
          paint(0, list.length);
        } else update(true);
      },
    };
  }

  window.lpHomeFeed = {
    deckState: (deck) => deck?.dataset?.lpDeckState || 'IDLE',
    enabled: (mount) => Boolean(mount?.matches?.(scope)),
    refresh(mount, { deck, header, select, title, item = 'video', reset = true }) {
      if (!mount.matches(scope)) return;
      let state = states.get(mount);
      if (!state) {
        state = { nav: deckNav(item, title) };
        states.set(mount, state);
      }
      header?.classList.add('lp-feed-header');
      if (state.country?.select !== select) state.country = country(mount, select, header);
      state.country?.sync();
      state.nav.refresh(deck, reset);
    },
  };
})();
