(function () {
  'use strict';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const index = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
  const { round } = Math;

  window.LP_COVERAGE_CHART = ({ history, forecast, unit }, label, lang) => {
    if (!forecast.length || !history.length) return '';
    const first = index(history[0].date), last = index(history.at(-1).date), end = index(forecast.at(-1).date);
    const x = (d) => round(37 + (index(d) - first) * 253 / (end - first));
    const high = Math.max(...history.map((p) => p.value), ...forecast.map((p) => p.high), 0.00001);
    const y = (v) => round(111 - v * 94 / high);
    const pt = (p, k = 'value') => x(p.date) + ',' + y(p[k]);
    const line = (pts) => pts.map((p, i) => (i && index(p.date) - index(pts[i - 1].date) === 1 ? 'L' : 'M') + pt(p)).join(' ');
    const anchor = history.at(-1), split = x(anchor.date);
    const date = (d) => new Intl.DateTimeFormat(lang, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(d));
    const num = new Intl.NumberFormat(lang, { maximumSignificantDigits: 2, ...(unit === 'articles' ? { notation: 'compact' } : {}) });
    return '<svg viewBox="0 0 298 138" role="img" aria-label="' + esc(label) + '">' +
      '<rect class="svc-forecast-area" x="' + split + '" y="12" width="' + (290 - split) + '" height="99"/>' +
      [0, high / 2, high].map((v) => '<path class="svc-gridline" d="M37,' + y(v) + 'H290"/><text x="32" y="' + (y(v) + 3) + '" text-anchor="end">' + num.format(v) + (unit === 'articles' ? '' : '%') + '</text>').join('') +
      '<polygon class="svc-forecast-band" points="' + [pt(anchor), ...forecast.map((p) => pt(p, 'high')), ...forecast.slice().reverse().map((p) => pt(p, 'low'))].join(' ') + '"/>' +
      '<path class="svc-history-line" d="' + line(history) + '"/><path class="svc-forecast-line" d="' + line([anchor, ...forecast]) + '"/>' +
      '<text x="37" y="129">' + date(history[0].date) + '</text><text x="' + (split - 12) + '" y="129" text-anchor="end">' + date(anchor.date) +
      '</text><text x="290" y="129" text-anchor="end">' + date(forecast.at(-1).date) + '</text></svg>';
  };
})();
