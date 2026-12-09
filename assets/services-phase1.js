(function () {
  'use strict';
  const plots = [...document.querySelectorAll('.svc-chart')];
  const T = (s) => window.LP_I18N?.t(s) || s;
  const locale = () => window.LP_I18N?.locale() || 'en';
  const mount = (id, html) => { document.querySelector(id + ' .svc-plot').innerHTML = html; };
  const empty = 'Chart temporarily unavailable.';
  let data;

  try {
    const ref = (new URLSearchParams(location.search).get('ref') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    if (ref && !localStorage.getItem('lp_ref')) localStorage.setItem('lp_ref', ref);
    const source = localStorage.getItem('lp_ref');
    if (source) document.querySelectorAll('#reports a[href*="gumroad.com/l/"]').forEach((a) => {
      const url = new URL(a.href);
      url.searchParams.set('utm_source', source);
      a.href = url.href;
    });
  } catch { /* private mode */ }

  function seasonal(points) {
    const max = Math.max(0, ...points.map((p) => p.value));
    if (!max) return '';
    const month = new Intl.DateTimeFormat(locale(), { month: 'narrow', timeZone: 'UTC' });
    return '<svg viewBox="0 0 360 120" role="img" aria-label="' + T('Seasonal news coverage') + '">' + points.map(({ month: m, value }, i) => {
      const x = 14 + i * 28, h = 83 * value / max;
      return (value == null ? '' : '<rect class="svc-season-bar" x="' + x + '" y="' + (94 - h) + '" width="18" height="' + h + '" rx="2"><title>' + value.toLocaleString(locale(), { maximumSignificantDigits: 3 }) + '%</title></rect>') +
        '<text text-anchor="middle" x="' + (x + 9) + '" y="112">' + month.format(new Date(Date.UTC(2000, m - 1, 1))) + '</text>';
    }).join('') + '</svg>';
  }

  function macro(series) {
    const points = Object.values(series).flat();
    if (points.length < 2) return '';
    const start = Math.min(...points.map((p) => Number(p.date))), end = Math.max(...points.map((p) => Number(p.date)));
    const lo = Math.min(0, ...points.map((p) => p.value)), hi = Math.max(0, ...points.map((p) => p.value));
    if (start === end || hi === lo) return '';
    const x = (year) => 36 + (year - start) * 310 / (end - start);
    const y = (v) => 97 - 84 * (v - lo) / (hi - lo);
    const rules = [lo, 0, hi].filter((v, i, all) => all.indexOf(v) === i).map((v) =>
      '<path class="svc-gridline" d="M36,' + y(v) + 'H346"/><text x="32" y="' + (y(v) + 3) + '" text-anchor="end">' + v.toLocaleString(locale(), { maximumFractionDigits: 1 }) + '%</text>').join('');
    const lines = Object.entries(series).map(([code, rows]) => '<polyline class="svc-macro-' + code + '" points="' + rows.map((p) => x(Number(p.date)) + ',' + y(p.value)).join(' ') + '"/>').join('');
    return '<svg viewBox="0 0 360 120" role="img" aria-label="' + T('Real GDP growth') + '">' + rules + lines +
      '<text x="36" y="113">' + start + '</text><text x="346" y="113" text-anchor="end">' + end + '</text></svg>' +
      '<p class="svc-legend"><span><i></i>' + T('Brazil') + '</span><span><i class="svc-pt-key"></i>' + T('Portugal') + '</span></p>';
  }

  function render() {
    if (data === undefined) return;
    plots.filter((f) => f.dataset.coverage).forEach((f) => {
      const series = data?.coverage[f.dataset.coverage];
      f.querySelector('.svc-plot').innerHTML = (series && window.LP_COVERAGE_CHART(series, f.querySelector('figcaption').textContent + ' · ' + T('12-month news coverage projections'), locale())) || T(empty);
    });
    mount('#svc-season', (data && seasonal(data.season)) || T(empty));
    mount('#svc-macro', (data && macro(data.macro)) || T(empty));
    if (data && document.querySelector('.svc-forecast-band')) document.dispatchEvent(new Event('lp:coverage-ready'));
  }
  document.addEventListener('lp:lang', render);
  fetch('/api/services-data').then((r) => { if (!r.ok) throw new Error('Unavailable'); return r.json(); })
    .then((body) => { data = body; render(); }).catch(() => { data = null; render(); });
})();
