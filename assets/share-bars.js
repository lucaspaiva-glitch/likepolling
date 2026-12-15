(function () {
  'use strict';
  const root = document.getElementById('share-bars');
  if (!root) return;
  const output = document.getElementById('video-share-result');
  const panel = document.getElementById('video-share-panel');
  const top = document.getElementById('video-share-top');
  const hover = document.getElementById('video-share-hover');
  const sizeEl = document.getElementById('video-share-size');
  const sourceEl = document.getElementById('video-share-source');
  const locale = () => window.LP_I18N?.locale() || 'en';
  const tr = (text, ...args) => (window.LP_I18N?.t(text) || text).replace(/\$(\d)/g, (_, n) => args[n - 1]);
  const motion = document.getElementById('share-bars-motion');
  let paused = false;
  function updateMotion() {
    const label = tr(paused ? 'Play motion' : 'Pause motion');
    motion.textContent = paused ? '▶' : 'Ⅱ';
    motion.setAttribute('aria-label', label);
    motion.title = label;
  }
  motion.addEventListener('click', () => {
    paused = !paused;
    root.toggleAttribute('data-paused', paused);
    updateMotion();
  });
  const strings = new Map(['video-share-source', 'video-share-tag'].map((id) => {
    const el = document.getElementById(id);
    return [el, el.textContent];
  }));
  const element = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };

  let selected, hovered, hoveredTick;
  function dismissTick() {
    if (hoveredTick) hoveredTick.hidden = true;
    hoveredTick = null;
  }
  function dismiss() {
    selected?.hide();
    selected = null;
  }
  document.addEventListener('pointerdown', (event) => {
    if (selected && !selected.contains(event.target)) dismiss();
    if (panel.open && !panel.contains(event.target)) panel.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const hadDetail = selected || hovered || hoveredTick;
      dismiss();
      dismissTick();
      hovered?.hide();
      hovered = null;
      if (!hadDetail && panel.open) {
        panel.open = false;
        panel.querySelector('summary').focus({ preventScroll: true });
      }
    }
  });

  function render(shares, note, detailFor) {
    if (selected && output.contains(selected.button)) dismiss();
    if (hovered && output.contains(hovered.button)) hovered = null;
    const track = element('div', 'share-bars-track');
    track.setAttribute('aria-hidden', 'true');
    if (hoveredTick === hover) dismissTick();
    hover.hidden = true;
    top.replaceChildren();
    output.replaceChildren(track);
    if (!shares.length) {
      const message = tr(note || 'No YouTube chart data for this country');
      top.textContent = message;
      output.append(element('p', '', message));
      return;
    }
    const total = shares.reduce((sum, row) => sum + row.count, 0);
    const format = new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 1 });
    const legend = element('ul', 'share-bars-legend');
    const ticks = [];
    shares.forEach(({ label, count }, index) => {
      const ink = `${index === 0 ? 100 : 75 - ((index - 1) % 5) * 13}%`;
      const segment = element('span', 'share-bars-segment');
      segment.style.setProperty('--ink', ink);
      segment.style.flex = `${count} 1 0px`;
      const percentage = format.format(count / total);
      const translated = tr(label);
      track.append(segment);
      const item = element('li');
      const button = element('button', 'share-bars-entry');
      button.type = 'button';
      const swatch = element('span', 'share-bars-swatch');
      swatch.style.setProperty('--ink', ink);
      swatch.setAttribute('aria-hidden', 'true');
      button.append(swatch, element('span', '', translated), element('b', '', percentage));
      const amount = detailFor(count, total);
      const detail = element('span', 'share-bars-detail', amount);
      detail.id = `${output.id}-detail-${index}`;
      detail.hidden = true;
      button.setAttribute('aria-describedby', detail.id);
      item.append(button, detail);
      const entry = {
        button,
        contains: (target) => button.contains(target) || segment.contains(target),
        hide: () => { detail.hidden = true; },
      };
      ticks.push({ label, count, make: () => {
        const tick = element('span', 'share-bars-tick');
        tick.append(element('span', '', translated), ' ', element('b', '', percentage));
        tick.addEventListener('pointerenter', (event) => {
          if (event.pointerType !== 'mouse') return;
          dismissTick();
          hover.textContent = `${translated}: ${amount} · ${sourceEl.textContent}`;
          hover.hidden = false;
          hoveredTick = hover;
        });
        tick.addEventListener('pointerleave', () => {
          if (hoveredTick === hover) dismissTick();
        });
        tick.addEventListener('click', (event) => {
          event.preventDefault();
          dismissTick();
          panel.open = true;
          toggle();
        });
        return tick;
      } });
      const toggle = () => {
        const open = selected !== entry;
        dismiss();
        if (open) {
          selected = entry;
          detail.hidden = false;
        }
      };
      for (const trigger of [button, segment]) {
        trigger.addEventListener('click', toggle);
        trigger.addEventListener('pointerenter', (event) => {
          if (event.pointerType !== 'mouse') return;
          if (selected !== entry) dismiss();
          hovered = entry;
          detail.hidden = false;
        });
        trigger.addEventListener('pointerleave', () => {
          if (hovered !== entry) return;
          if (selected !== entry) detail.hidden = true;
          hovered = null;
        });
      }
      legend.append(item);
    });
    output.append(legend);
    const bucket = (label) => label === 'Unknown' || label === 'Other';
    ticks.sort((a, b) => Number(bucket(a.label)) - Number(bucket(b.label)) || b.count - a.count);
    if (bucket(ticks[0].label)) {
      top.textContent = '—';
      return;
    }
    const run = element('span', 'share-bars-run');
    run.style.setProperty('--duration', `${Math.max(24, ticks.length * 3)}s`);
    for (let i = 0; i < 2; i++) {
      const copy = element('span', 'share-bars-copy');
      if (i) copy.setAttribute('aria-hidden', 'true');
      copy.append(...ticks.map(({ make }) => make()));
      run.append(copy);
    }
    top.append(run);
  }

  function showChart(charts, note) {
    const shares = charts?.video || [];
    const total = shares.reduce((sum, row) => sum + row.count, 0);
    sizeEl.textContent = total ? ` · ${tr('$1 chart entries', total)}` : '';
    const format = new Intl.NumberFormat(locale());
    render(shares, note, (count, size) => tr('$1 of $2 videos', format.format(count), format.format(size)));
  }

  let current;
  async function load() {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    const country = window.LP_I18N?.country || 'US';
    for (const [el, en] of strings) el.textContent = tr(en);
    updateMotion();
    const names = new Intl.DisplayNames([locale()], { type: 'region' });
    root.querySelector('.share-bars-country').textContent = names.of(country);
    showChart(null, 'Loading chart data…');
    try {
      const response = await fetch(`/api/share-bars?country=${country}`, { signal: controller.signal });
      if (!response.ok) throw new Error('Chart request failed');
      const charts = await response.json();
      if (current !== controller) return;
      showChart(charts);
    } catch {
      if (current !== controller) return;
      showChart(null, 'YouTube chart data is unavailable right now');
    }
  }

  document.addEventListener('lp:lang', load);
  load();
})();
