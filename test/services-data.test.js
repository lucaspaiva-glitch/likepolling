'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler } = require('../api/services-data');
const { monthDate, historyOf, projection } = require('../lib/coverage-projection');

const rows = Array.from({ length: 37 }, (_, i) => ({ month: monthDate(2023 * 12 + i), share: 2 + 3 * Math.floor(i / 12) + i % 12 }));
const countries = ['BR', 'PT'];
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_KEY: 'test' };
const now = () => new Date('2026-01-20');
function setup({ missing = false } = {}) {
  const create = createHandler({
    env, now,
    fetch: async (url) => {
      const data = url.includes('/brand_coverage_monthly?') ? rows :
        url.includes('/news_coverage_monthly?') ? countries.flatMap((country_code) => rows.filter((_, i) => !missing || i !== 34).map((r) => ({ country_code, ...r }))) :
        url.includes('/country_indicators?') ? countries.map((country_code) => ({ country_code, year: 2024, value: 2.3 })) : null;
      assert.ok(data, url);
      return { ok: true, json: async () => data };
    },
  });
  return async (format, method = 'GET') => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(s) { this.code = s; return this; },
      json(body) { this.body = body; }, end(body) { this.body = body; } };
    await create({ method, query: { format } }, res);
    return res;
  };
}

test('the seasonal forecast projects 12 months with bounds from past seasonal errors', () => {
  const history = historyOf(rows.slice(0, 36).reverse());
  const forecast = projection(history);
  assert.equal(forecast.length, 12);
  assert.deepEqual(forecast[0], { date: '2026-01-01', value: 5, low: 0.5, high: 9.5 });
  assert.equal(forecast.at(-1).date, '2026-12-01');
  assert.deepEqual(projection(history.filter((p) => p.date !== '2025-02-01')), []);
});

test('the band works with two seasons and respects the units of the series', () => {
  const series = (values) => values.flatMap((value, year) => Array.from({ length: 12 }, (_, month) =>
    ({ date: monthDate((2023 + year) * 12 + month), value })));
  assert.deepEqual(projection(series([70, 100]))[0], { date: '2025-01-01', value: 85, low: 55, high: 100 });
  assert.deepEqual(projection(series([70, 120]), { max: Infinity })[0], { date: '2025-01-01', value: 95, low: 45, high: 145 });
  assert.deepEqual(projection(series([0, 0, 0]))[0], { date: '2026-01-01', value: 0, low: 0, high: 0 });
});

test('a single past spike does not set the band width', () => {
  const history = Array.from({ length: 24 }, (_, i) => ({
    date: monthDate(2023 * 12 + i), value: i < 12 ? 10 : i === 12 ? 50 : 12,
  }));
  assert.deepEqual(projection(history)[0], { date: '2025-01-01', value: 30, low: 28, high: 32 });
});

test('services preview uses complete months, with seasonal coverage and annual WDI series', async () => {
  const r = await setup()();
  assert.equal(r.code, 200);
  for (const { history, forecast } of Object.values(r.body.coverage)) {
    assert.equal(history.at(-1).date, '2025-12-01');
    assert.equal(forecast[0].date, '2026-01-01');
  }
  assert.equal(r.body.season.length, 12);
  assert.deepEqual(r.body.macro.PT, [{ date: '2024', value: 2.3 }]);
});

test('direct CSV response contains twelve monthly observations per subject and attributed WDI context', async () => {
  const r = await setup()('csv');
  assert.equal(r.code, 200);
  assert.equal(r.headers['Content-Type'], 'text/csv; charset=utf-8');
  assert.equal(r.headers['Content-Disposition'], 'attachment; filename="like-polling-12-month-sample.csv"');
  const [head, ...records] = r.body.trimEnd().split('\r\n').map((line) => line.split(','));
  assert.deepEqual(head, ['subject', 'period_start', 'frequency', 'indicator', 'value', 'unit', 'source', 'source_url']);
  assert.equal(records.length, 38);
  for (const subject of ['Dior', ...countries]) {
    const months = records.filter(([name, , period]) => name === subject && period === 'monthly');
    assert.deepEqual(months.map((r) => r[1]), Array.from({ length: 12 }, (_, i) => monthDate(2025 * 12 + i)));
    assert.ok(months.every((r) => r.length === head.length && r[6].includes('GDELT')));
  }
  assert.equal(records.filter((r) => r[2] === 'annual' && r[6].includes('World Bank') && r[6].includes('CC BY 4.0')).length, 2);
  assert.equal((await setup({ missing: true })('csv')).code, 503);
  assert.equal((await setup()('csv', 'POST')).code, 405);
});
