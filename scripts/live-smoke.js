const BASE_URL = (process.env.LIKEPOLLING_BASE_URL || 'https://www.likepolling.com').replace(/\/$/, '');
const VAULT_URL = process.env.VAULT_URL || 'https://finance-dashboard-cyan-chi.vercel.app';
const TIMEOUT_MS = 10000;
const FEED_MAX_AGE_MS = 36 * 60 * 60 * 1000;

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchText(url, options = {}) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          'user-agent': 'likepolling-live-smoke-test/1.0',
          ...(options.headers || {}),
        },
      });
      return { response, body: await response.text() };
    } catch (error) {
      lastError = error;
      if (attempt < 2) await wait(500);
    }
  }
  throw lastError;
}

function parseJson(body, url) {
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`${url} did not return valid JSON`);
  }
}

function assertFresh(data) {
  assert(typeof data.updated_at === 'string' && data.updated_at, 'missing updated_at');
  const age = Date.now() - Date.parse(data.updated_at);
  assert(Number.isFinite(age), `invalid updated_at: ${data.updated_at}`);
  assert(age < FEED_MAX_AGE_MS, `updated_at is stale (${Math.round(age / 3600000)}h old)`);
  assert(age > -10 * 60 * 1000, `updated_at is in the future: ${data.updated_at}`);
}

function assertLiveItems(data) {
  assertFresh(data);
  assert(Array.isArray(data.items) && data.items.length > 0, 'items is empty');
}

const checks = [];
const check = (name, run) => checks.push({ name, run });

function checkPage(name, path, markers) {
  check(name, async () => {
    const url = `${BASE_URL}${path}`;
    const { response, body } = await fetchText(url);
    assert(response.status === 200, `${url} returned HTTP ${response.status}`);
    for (const marker of markers) assert(body.includes(marker), `${url} is missing marker ${JSON.stringify(marker)}`);
  });
}

function checkJsonFeed(name, path, validate) {
  check(name, async () => {
    const url = `${BASE_URL}${path}`;
    const { response, body } = await fetchText(url);
    assert(response.status === 200, `${url} returned HTTP ${response.status}`);
    validate(parseJson(body, url));
  });
}

checkPage('Like Polling homepage', '/', [
  '<title>Like Polling',
  'id="results"',
  'news-wire-widget',
  'trending-widget',
  'music-chart-widget',
]);
checkPage('Services page', '/services', [
  '<title>Extended reports',
  'Download free 12-month CSV',
  '/api/services-data?format=csv',
]);

checkJsonFeed('Worldwide trending feed', '/api/v1/worldwide', (data) => {
  assertLiveItems(data);
  assert(Number.isInteger(data.countries_total) && data.countries_total >= 10, 'countries_total is missing or too low');
});
checkJsonFeed('Brazil trending feed', '/api/v1/trending?country=BR', assertLiveItems);
checkJsonFeed('Brazil music feed', '/api/v1/music?country=BR', assertLiveItems);
checkJsonFeed('Brazil world news feed', '/api/v1/news?country=BR&topic=world', (data) => {
  assertLiveItems(data);
  assert(data.source === 'Google News', `unexpected news source: ${data.source}`);
});
checkJsonFeed('Live YouTube viewers feed', '/api/metrics/youtube-active', (data) => {
  assertFresh(data);
  assert(Array.isArray(data.countries) && data.countries.length >= 10, 'countries is missing or too short');
  assert(data.countries.every((country) => Number.isFinite(country.active) && country.active > 0), 'countries have no positive active viewer counts');
});
checkJsonFeed('Services data feed', '/api/services-data', (data) => {
  assert(data.coverage && typeof data.coverage === 'object' && !Array.isArray(data.coverage), 'coverage is missing');
  const entries = Object.values(data.coverage);
  assert(entries.length >= 2, 'coverage has too few entries');
  assert(entries.every((entry) => Array.isArray(entry.history) && entry.history.length > 0), 'coverage history is empty');
  assert(Array.isArray(data.season) && data.season.length >= 12, 'season does not have 12 months');
  assert(data.macro && typeof data.macro === 'object' && Object.keys(data.macro).length >= 2, 'macro data is missing');
  const macroSeries = Object.values(data.macro);
  assert(macroSeries.every((series) => Array.isArray(series) && series.length > 0), 'macro data is empty');
  assert(macroSeries.every((series) => series.every((point) => point && point.date && Number.isFinite(point.value))), 'macro data points are incomplete');
});

check('AI data feed', async () => {
  const url = `${BASE_URL}/llms.txt`;
  const { response, body } = await fetchText(url);
  assert(response.status === 200, `${url} returned HTTP ${response.status}`);
  assert(body.includes('Like Polling'), `${url} is missing Like Polling text`);
  assert(body.length > 1000, `${url} is unexpectedly short`);
});

check('Vault reachability', async () => {
  const user = (process.env.VAULT_USERNAME || '').trim();
  const password = (process.env.VAULT_PASSWORD || '').trim();
  const combined = (process.env.VAULT_BASIC_AUTH || process.env.DASHBOARD_BASIC_AUTH || '').trim();
  const credential = user && password ? `${user}:${password}` : combined;
  const headers = credential ? { authorization: `Basic ${Buffer.from(credential).toString('base64')}` } : {};
  const { response } = await fetchText(VAULT_URL, { headers });
  if (credential) {
    assert(response.status === 200, `${VAULT_URL} returned HTTP ${response.status} with configured Vault credentials`);
  } else {
    assert(response.status === 401, `${VAULT_URL} returned HTTP ${response.status}; expected the unauthenticated Basic Auth prompt`);
  }
});

(async () => {
  const results = await Promise.all(checks.map(async ({ name, run }, index) => {
    try {
      await run();
      return { index, name };
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      return { index, name, message };
    }
  }));
  const failures = [];
  for (const { name, message } of results.sort((a, b) => a.index - b.index)) {
    if (message) {
      failures.push(`${name}: ${message}`);
      console.error(`::error title=Live smoke test::${name}: ${message}`);
    } else {
      console.log(`ok - ${name}`);
    }
  }
  if (failures.length) {
    console.error(`Live smoke test failed (${failures.length}/${checks.length} checks):`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log(`Live smoke test passed (${checks.length} checks).`);
})();
