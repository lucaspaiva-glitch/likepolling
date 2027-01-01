const test = require('node:test');
const assert = require('node:assert/strict');
const { buildReport } = require('../lib/report');

const now = new Date('2026-12-07T05:20:00.000Z');
const freshBoundary = '2026-11-28T05:20:00.000Z';
const indicators = ['NY.GDP.MKTP.CD', 'NY.GDP.PCAP.CD', 'NY.GDP.MKTP.KD.ZG'];
const yearly = (country_code, years = [2023, 2024, 2025]) => years.flatMap((year) => indicators.map((indicator, i) => ({
  country_code, year, indicator, saved_at: freshBoundary, value: [2e12, 8000.8, 2.345][i],
})));
const getWithCache = (cached) => async (path) => path.startsWith('country_indicators?') ? cached(path) : [];
const liveResponse = (rows) => Response.json([{}, rows.map((r) => ({
  country: { id: r.country_code }, date: String(r.year), indicator: { id: r.indicator }, value: r.value,
}))]);

test('reports build sorted GDP history from country_indicators without calling World Bank on a cache hit', async () => {
  const rows = yearly('BR', Array.from({ length: 11 }, (_, i) => 2025 - i));
  let reads = 0;
  const get = getWithCache((path) => {
    reads++;
    assert.match(path, /country_code=in\.\(BR\)/);
    assert.match(path, /indicator=in\.\(NY.GDP.MKTP.CD,NY.GDP.PCAP.CD,NY.GDP.MKTP.KD.ZG\)/);
    return rows;
  });
  const calls = [];
  const { countries } = await buildReport(get, ['BR'], now, { fetchImpl: async (url) => { calls.push(url); } });
  assert.equal(reads, 1);
  assert.deepEqual(calls, []);
  assert.deepEqual(countries[0].gdp.map(({ year }) => year), Array.from({ length: 10 }, (_, i) => 2016 + i));
  assert.deepEqual(countries[0].gdp.at(-1), { year: 2025, usd: 2e12, per_person: 8001, growth_pct: 2.3 });
});

test('report fallback requests only cache misses and supplements rather than replacing cached values', async () => {
  const get = getWithCache(() => [...yearly('BR'), { country_code: 'PT', year: 2025, indicator: indicators[0], value: 321, saved_at: freshBoundary }]);
  const urls = [];
  const { countries } = await buildReport(get, ['BR', 'PT'], now, { fetchImpl: async (url) => {
    urls.push(url);
    return liveResponse(yearly('PT'));
  } });
  assert.equal(urls.length, 1);
  assert.match(urls[0], /^https:\/\/api.worldbank.org\/v2\/country\/PT\/indicator\//);
  assert.equal(countries[0].gdp.length, 3);
  assert.deepEqual(countries[1].gdp.at(-1), { year: 2025, usd: 321, per_person: 8001, growth_pct: 2.3 });
});

test('report falls back on unavailable cache and omits GDP cleanly when both sources fail', async () => {
  const get = getWithCache(() => { throw new Error('unavailable'); });
  const live = await buildReport(get, ['BR'], now, { fetchImpl: async () => liveResponse(yearly('BR')) });
  assert.equal(live.countries[0].gdp.length, 3);
  const offline = await buildReport(get, ['BR'], now, { fetchImpl: async () => { throw new Error('unavailable'); } });
  assert.equal(offline.countries[0].gdp, undefined);
  assert.equal(offline.countries[0].country, 'BR');
});

test('report refreshes stale or undated GDP cache rows even when all years and metrics are present', async () => {
  const get = getWithCache((path) => {
    assert.match(path, /select=country_code,indicator,year,value,saved_at&/);
    return ['BR', 'PT'].flatMap((cc) => yearly(cc).map((row) => row.year === 2025 && row.indicator === indicators[0]
      ? { ...row, saved_at: cc === 'BR' ? '2026-11-28T05:19:59.999Z' : undefined }
      : row));
  });
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return liveResponse(['BR', 'PT'].flatMap((cc) => yearly(cc, [2025]).map((row) => ({ ...row, value: 123 }))));
  };
  const { countries } = await buildReport(get, ['BR', 'PT'], now, { fetchImpl });
  assert.equal(urls.length, 1);
  assert.match(urls[0], /^https:\/\/api.worldbank.org\/v2\/country\/BR;PT\/indicator\//);
  for (const country of countries) {
    assert.equal(country.gdp.length, 3);
    assert.deepEqual(country.gdp.at(-1), { year: 2025, usd: 123, per_person: 8001, growth_pct: 2.3 });
  }
});
