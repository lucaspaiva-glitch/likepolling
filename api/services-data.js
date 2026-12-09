'use strict';
const { rest } = require('../lib/report');
const { monthIndex, monthDate, average, historyOf, projection } = require('../lib/coverage-projection');

const COUNTRIES = ['BR', 'PT'];
const GDELT = 'The GDELT Project (GDELT 2.0)';
const WDI = 'World Bank World Development Indicators (CC BY 4.0)';
const GROWTH = 'NY.GDP.MKTP.KD.ZG';
const DATA = {
  dior: 'brand_coverage_monthly?select=month,share&brand=eq.Dior&order=month.asc',
  countries: 'news_coverage_monthly?select=country_code,month,share&country_code=in.(BR,PT)&order=month.asc',
  growth: 'country_indicators?select=country_code,year,value&country_code=in.(BR,PT)&indicator=eq.' + GROWTH + '&order=year.asc',
};

async function read(get, now) {
  const [brand, countries, growth] = await Promise.all(Object.values(DATA).map(get));
  const lastFullMonth = monthDate(now.getUTCFullYear() * 12 + now.getUTCMonth() - 1);
  const history = (rows) => historyOf(rows).filter(({ date }) => date <= lastFullMonth);
  const series = Object.fromEntries([
    ['Dior', history(brand)],
    ...COUNTRIES.map((code) => [code, history(countries.filter((r) => r.country_code === code))]),
  ]);
  const macro = Object.fromEntries(COUNTRIES.map((code) => [code, growth
    .filter((r) => r.country_code === code && Number.isInteger(r.year) && r.value != null && Number.isFinite(Number(r.value)))
    .slice(-12).map((r) => ({ date: String(r.year), value: Number(r.value) }))]));
  return { series, macro };
}

function preview({ series, macro }) {
  const dior = series.Dior;
  const season = Array.from({ length: 12 }, (_, i) => {
    const values = dior.filter(({ date }) => monthIndex(date) % 12 === i).map(({ value }) => value);
    return { month: i + 1, value: values.length ? average(values) : null };
  });
  return { coverage: Object.fromEntries(Object.entries(series).map(([key, history]) => [key, { history, forecast: projection(history) }])), season, macro };
}

function csvSample({ series, macro }) {
  const bySeries = Object.entries(series).map(([name, history]) => [name, new Map(history.map(({ date, value }) => [date, value]))]);
  const last = Math.min(...Object.values(series).map((history) => history.length ? monthIndex(history.at(-1).date) : -Infinity));
  if (!Number.isFinite(last)) return null;
  const months = Array.from({ length: 12 }, (_, i) => monthDate(last - 11 + i));
  if (!bySeries.every(([, values]) => months.every((date) => values.has(date))) || !COUNTRIES.every((code) => macro[code].length)) return null;
  const rows = [
    ['subject', 'period_start', 'frequency', 'indicator', 'value', 'unit', 'source', 'source_url'],
    ...bySeries.flatMap(([name, values]) => months.map((date) => [name, date, 'monthly', 'online_news_share', values.get(date), 'percent', GDELT, 'https://www.gdeltproject.org/'])),
    ...COUNTRIES.map((code) => {
      const { date, value } = macro[code].at(-1);
      return [code, date + '-01-01', 'annual', GROWTH, value, 'percent', WDI, 'https://data.worldbank.org/indicator/' + GROWTH];
    }),
  ];
  return rows.map((row) => row.join(',')).join('\r\n') + '\r\n';
}

function createHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Use GET.' });
    }
    const env = deps.env || process.env;
    try {
      const data = await read(rest(env, deps.fetch || fetch), deps.now ? deps.now() : new Date());
      const csv = req.query?.format === 'csv';
      const body = csv ? csvSample(data) : preview(data);
      if (!body) return res.status(503).json({ error: 'The 12-month sample is temporarily unavailable.' });
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
      if (!csv) return res.status(200).json(body);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="like-polling-12-month-sample.csv"');
      return res.status(200).end(body);
    } catch (err) {
      console.error('[services-data]', err.message);
      return res.status(503).json({ error: 'Sample data is temporarily unavailable.' });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
