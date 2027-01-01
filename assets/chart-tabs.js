// Music Index / Trending Index tabs (Music opens first): below 1240px both charts share one spot (CSS in index.html).
(function () {
  'use strict';
  const tabs = document.getElementById('tm-tabs');
  const t = document.getElementById('yt-trending');
  const m = document.getElementById('yt-music');
  if (!tabs || !t || !m) return;
  const wrap = tabs.parentElement;
  const compact = matchMedia('(max-width: 1239px)');
  const buttons = [...tabs.querySelectorAll('button[data-tm]')];
  const panels = { trending: t, music: m };
  for (const b of buttons) {
    const panel = panels[b.dataset.tm];
    b.id = `${panel.id}-tab`;
    b.setAttribute('aria-controls', panel.id);
  }
  const pick = (name) => {
    const outgoing = wrap.dataset.tm || 'music';
    if (compact.matches && outgoing !== name) window.lpStopPreviewIn?.(panels[outgoing]);
    if (name === 'trending') wrap.dataset.tm = 'trending'; else delete wrap.dataset.tm;
    buttons.forEach((b) => {
      const selected = b.dataset.tm === name;
      b.setAttribute('aria-selected', String(selected));
      b.tabIndex = selected ? 0 : -1;
    });
  };
  // A chart that hides itself (no data) leaves the other one on its own, without tabs.
  const sync = () => {
    tabs.hidden = t.hidden || m.hidden;
    if (m.hidden && !t.hidden) pick('trending');
    else if (t.hidden) pick('music');
    else pick(wrap.dataset.tm || 'music');
    for (const b of buttons) {
      const panel = panels[b.dataset.tm];
      if (compact.matches && !tabs.hidden) {
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', b.id);
      } else {
        panel.removeAttribute('role');
        panel.removeAttribute('aria-labelledby');
      }
    }
    if (compact.matches) window.lpStopPreviewIn?.(panels[wrap.dataset.tm === 'trending' ? 'music' : 'trending']);
  };
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tm]');
    if (b && compact.matches) pick(b.dataset.tm);
  });
  tabs.addEventListener('keydown', (e) => {
    const at = buttons.indexOf(e.target);
    if (!compact.matches || at < 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const right = getComputedStyle(tabs).direction === 'rtl' ? -1 : 1;
    const next = { __proto__: null, ArrowLeft: at - right, ArrowRight: at + right, Home: 0, End: buttons.length - 1 }[e.key];
    if (next == null) return;
    e.preventDefault();
    const b = buttons[(next + buttons.length) % buttons.length];
    pick(b.dataset.tm);
    b.focus({ preventScroll: true });
  });
  compact.addEventListener('change', sync);
  const watch = new MutationObserver(sync);
  watch.observe(t, { attributes: true, attributeFilter: ['hidden'] });
  watch.observe(m, { attributes: true, attributeFilter: ['hidden'] });
  sync();
})();
