'use strict';

const { parseItems } = require('./news-wire-routine');

const FEEDS = [
  ['Marketing Dive', 'https://www.marketingdive.com/feeds/news/'],
  ['Digiday', 'https://digiday.com/feed/'],
  ['Social Media Today', 'https://www.socialmediatoday.com/feeds/news/'],
  ['Nieman Lab', 'https://www.niemanlab.org/feed/'],
];
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PER_SOURCE = 2;
const SPONSORED_CATEGORY = /^(sponsored(?: content)?|advertorial|paid post)$/i;
const SPONSORED_PATH = /^\/(spons|sponsored|sponsored-content|advertorial)(\/|$)/i;

function selectStories(xml, source, now) {
  const seen = new Set();
  const rows = parseItems(xml, { excludeCategory: (category) => SPONSORED_CATEGORY.test(category) }).flatMap(({ title, link, published_at }) => {
    const date = Date.parse(published_at);
    if (!title || !Number.isFinite(date) || date > now || now - date > MAX_AGE_MS) return [];
    let url;
    try { url = new URL(link); } catch { return []; }
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2000 || SPONSORED_PATH.test(url.pathname)) return [];
    url.hash = '';
    return [{ source, title, link: url.href, published_at }];
  });
  return rows.sort((a, b) => b.published_at.localeCompare(a.published_at)).filter(({ link }) => {
    if (seen.has(link)) return false;
    seen.add(link);
    return true;
  }).slice(0, PER_SOURCE);
}

async function collect(fetchFeed = fetch, now = Date.now()) {
  const results = await Promise.allSettled(FEEDS.map(async ([source, url]) => {
    const res = await fetchFeed(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LikePollingMarketing/1.0)' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = selectStories(await res.text(), source, now);
    if (!rows.length) throw new Error('No eligible recent articles');
    return rows;
  }));
  return {
    rows: results.flatMap((result) => result.status === 'fulfilled' ? result.value : []),
    failed: results.flatMap((result, i) => result.status === 'rejected'
      ? [{ source: FEEDS[i][0], error: result.reason.message }] : []),
  };
}

async function run(env = process.env, request = fetch, log = console.log, now = Date.now()) {
  const { SUPABASE_URL, SUPABASE_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('SUPABASE_URL and SUPABASE_KEY are required');
  const { rows, failed } = await collect(request, now);
  if (!rows.length) throw new Error(`No marketing news fetched: ${JSON.stringify(failed)}`);

  const res = await request(`${SUPABASE_URL}/rest/v1/rpc/replace_marketing_news`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ stories: rows }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Supabase write failed: HTTP ${res.status}`);
  const summary = { rows: await res.json(), failed };
  log(JSON.stringify(summary));
  return summary;
}

module.exports = { collect, run, selectStories };

if (require.main === module) {
  run().catch((err) => {
    console.error(`Marketing news routine failed: ${err.message}`);
    process.exitCode = 1;
  });
}
