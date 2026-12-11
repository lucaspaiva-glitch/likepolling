(function () {
  'use strict';
  const root = document.getElementById('share-bars');
  if (!root) return;
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const outputs = ['music', 'video'].map((kind) => document.getElementById(`${kind}-share-result`));
  const element = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };

  function render(output, shares, note) {
    const track = element('div', 'share-bars-track');
    track.setAttribute('aria-hidden', 'true');
    output.replaceChildren(track);
    if (!shares.length) {
      output.append(element('p', '', note || 'No YouTube chart data for this country'));
      return;
    }
    const total = shares.reduce((sum, row) => sum + row.count, 0);
    const format = new Intl.NumberFormat(window.LP_I18N?.locale() || 'en', { style: 'percent', maximumFractionDigits: 1 });
    const legend = element('ul', 'share-bars-legend');
    shares.forEach(({ label, count }, index) => {
      const ink = `${index === 0 ? 100 : 75 - ((index - 1) % 5) * 13}%`;
      const segment = element('span', 'share-bars-segment');
      segment.style.setProperty('--ink', ink);
      segment.style.flex = `${count} 1 0px`;
      const percentage = format.format(count / total);
      segment.title = `${label}: ${percentage}`;
      track.append(segment);
      const item = element('li');
      const swatch = element('span', 'share-bars-swatch');
      swatch.style.setProperty('--ink', ink);
      swatch.setAttribute('aria-hidden', 'true');
      item.append(swatch, element('span', '', label), element('b', '', percentage));
      legend.append(item);
    });
    output.append(legend, element('p', '', `Share of ${total} chart entries`));
  }

  let current;
  async function load() {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    const country = window.LP_I18N?.country || 'US';
    root.querySelector('.share-bars-country').textContent = names.of(country);
    outputs.forEach((output) => render(output, [], 'Loading chart data…'));
    try {
      const response = await fetch(`/api/share-bars?country=${country}`, { signal: controller.signal });
      if (!response.ok) throw new Error('Chart request failed');
      const { music, video } = await response.json();
      if (current !== controller) return;
      render(outputs[0], music);
      render(outputs[1], video);
    } catch {
      if (current !== controller) return;
      outputs.forEach((output) => render(output, [], 'YouTube chart data is unavailable right now'));
    }
  }

  document.addEventListener('lp:lang', load);
  load();
})();
