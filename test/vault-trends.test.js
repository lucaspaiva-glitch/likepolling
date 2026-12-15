'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../finance-dashboard/lib/trends.ts');
const yearOf = (year, value) => Array.from({ length: 12 }, (_, index) => ({
  month: `${year}-${String(index + 1).padStart(2, '0')}-01`,
  share: index === 11 ? value * 10 : value,
}));
const years = Array.from({ length: 10 }, (_, index) => 2017 + index);

test('rival flips and ranked structural shifts use all complete, matched January–November years', async () => {
  const { computeTrends } = await load();
  const brand = (name, value) => years.flatMap((year) => yearOf(year, value(year)).map((row) => ({ ...row, brand: name })));
  const country = (code, value) => years.flatMap((year) => yearOf(year, value(year)).map((row) => ({ ...row, country_code: code })));
  const brands = [
    ...brand('Gucci', (year) => year < 2025 ? 8 : 7),
    ...brand('Prada', (year) => year < 2025 ? 6 : 9),
    ...brand('Nike', (year) => year < 2024 ? 15 : 3),
  ];
  const news = [...country('ES', (year) => year < 2024 ? 2 : 3), ...country('FR', (year) => year < 2024 ? 5 : 4)];
  const data = computeTrends(news, brands, []);
  assert.deepEqual(data.flips.map(({ before, after }) => [before, after]), [['Gucci', 'Prada']]);
  assert.deepEqual(data.flips[0].points.slice(-2), [
    { year: 2025, lead: 7, rival: 9 }, { year: 2026, lead: 7, rival: 9 },
  ]);
  assert.deepEqual(data.brandDrop, { name: 'Nike', before: 15, after: 3, difference: -12, change: -80 });
  assert.equal(data.brandRise.name, 'Prada');
  assert.deepEqual(data.spain, { name: 'ES', before: 2, after: 3, difference: 1, change: 50 });
  assert.equal(data.countryDrop.name, 'FR');
  assert.equal(data.countryRise.name, 'ES');

  const incomplete = computeTrends(news, brands.filter((row) => row.brand !== 'Prada' || row.month !== '2026-11-01'), []);
  assert.deepEqual(incomplete.flips, []);
  assert.equal(incomplete.brandRise, undefined);
});

test('seasonal comparisons count direction and ties, omit missing or zero baselines, and exclude 2026', async () => {
  const { computeTrends } = await load();
  const row = (country_code, year, month, share) => ({ country_code, month: `${year}-${month}-01`, share });
  const news = years.flatMap((year) => [
    row('ES', year, '11', 4), row('ES', year, '12', 3),
    row('PT', year, '05', year === 2018 ? 0 : 10), row('PT', year, '06', year === 2019 ? 10 : 20),
    row('PT', year, '07', 10), row('PT', year, '08', 9),
  ]).filter((entry) => entry.month !== '2020-05-01');
  const { featured: [spain, portugal], perfect } = computeTrends(news, [], []);
  assert.deepEqual([spain.down, spain.average, spain.changes[0].year, spain.changes.at(-1).year], [9, -25, 2017, 2025]);
  assert.deepEqual([portugal.up, portugal.down, portugal.flat, portugal.changes.length], [6, 0, 1, 7]);
  assert.equal(portugal.average, 600 / 7);
  assert.deepEqual(perfect.map(({ name, month, average }) => [name, month, average]), [['PT', 8, -10]]);
});

test('GDP pairs the same full year of news and valid current-dollar GDP for both countries', async () => {
  const { computeTrends } = await load();
  const news = [2024, 2025].flatMap((year) => [
    ...yearOf(year, 6).map((row) => ({ ...row, country_code: 'GB' })),
    ...yearOf(year, 4).map((row) => ({ ...row, country_code: 'IN' })),
  ]);
  const gdp = [2024, 2025, 2026].flatMap((year) => [
    { country_code: 'GB', year, value: 10 }, { country_code: 'IN', year, value: year === 2025 ? NaN : 11 },
  ]);
  assert.deepEqual(computeTrends(news, [], gdp).gdp, [
    { year: 2024, ukGdp: 10, indiaGdp: 11, ukShare: 10.5, indiaShare: 7, gdpGap: -1, coverageGap: 3.5 },
  ]);
});

test('empty or invalid source data does not create trends or fabricate zeroes', async () => {
  const { computeTrends } = await load();
  const empty = {
    flips: [], brandDrop: undefined, brandRise: undefined, countryDrop: undefined, countryRise: undefined,
    spain: undefined, gdp: [], featured: [], perfect: [],
  };
  assert.deepEqual(computeTrends([], [], []), empty);
  assert.deepEqual(computeTrends([
    { country_code: 'ES', month: '2025-11-01', share: NaN },
    { country_code: 'ES', month: '2025-12-01', share: 3 },
  ], [
    { brand: 'Dior', month: '2025-07-01', share: 5 },
    { brand: 'Dior', month: '2025-08-01', share: -1 },
  ], []), empty);
});
