'use strict';

// Input: JSON rows (series, month, share, kind) from a read-only query:
// SELECT country_code AS series, month, share, 'country' AS kind FROM public.news_coverage_monthly
// UNION ALL SELECT brand, month, share, 'entity' FROM public.brand_coverage_monthly ORDER BY 4, 1, 2;
const { readFileSync } = require('node:fs');
const { COUNTRIES } = require('../lib/report');
const { average, historyOf, monthIndex, projection } = require('../lib/coverage-projection');

function seasonalRanges(history, full) {
  const byMonth = new Map(history.map((p) => [monthIndex(p.date), p.value]));
  return projection(history).map(({ date }) => {
    const month = monthIndex(date);
    const values = [];
    for (let lag = 12; full || lag <= 36; lag += 12) {
      if (month - lag < monthIndex(history[0].date)) break;
      if (byMonth.has(month - lag)) values.push(byMonth.get(month - lag));
    }
    const recent = [12, 24, 36].map((lag) => byMonth.get(month - lag)).filter(Number.isFinite);
    return { date, value: average(recent), low: Math.min(...values), high: Math.max(...values) };
  });
}

function evaluate(histories, forecast) {
  let count = 0, hits = 0, error = 0, width = 0;
  for (const history of histories) {
    const observed = new Map(history.map((p) => [p.date, p.value]));
    for (let i = 24; i <= history.length - 12; i++) {
      const points = forecast(history.slice(0, i));
      if (!points.length || !points.every((p) => observed.has(p.date))) continue;
      for (const { date, value, low, high } of points) {
        const actual = observed.get(date);
        count++;
        hits += Number(actual >= low && actual <= high);
        error += Math.abs(actual - value);
        width += high - low;
      }
    }
  }
  return { count, hits, mae: (error / count).toFixed(9), inBand: (100 * hits / count).toFixed(6), meanWidth: (width / count).toFixed(9) };
}

const rows = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const histories = new Map();
for (const row of rows) {
  const key = `${row.kind}:${row.series}`;
  if (!histories.has(key)) histories.set(key, []);
  histories.get(key).push(row);
}
const groups = {
  'Brazil + Portugal': ['BR', 'PT'].map((c) => histories.get(`country:${c}`)),
  'Sellable countries': COUNTRIES.map((c) => histories.get(`country:${c}`)),
  Entities: [...histories].filter(([key]) => key.startsWith('entity:')).map(([, series]) => series),
};
for (const [group, series] of Object.entries(groups)) {
  if (!series.length || series.some((s) => !s)) throw new Error(`Missing series: ${group}`);
  const histories = series.map(historyOf);
  console.log(`${group} (${histories.length} series; MAE and mean width in percentage points)`);
  console.table({
    '3-year seasonal min/max': evaluate(histories, (h) => seasonalRanges(h, false)),
    'Full-history seasonal min/max': evaluate(histories, (h) => seasonalRanges(h, true)),
    '80% past seasonal errors': evaluate(histories, projection),
  });
}
