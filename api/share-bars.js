'use strict';

const { isMain } = require('../lib/countries');
const { TOP_N, NO_YOUTUBE, videoShares } = require('../lib/share-bars');

const PUBLIC_URL = 'https://iyhaoagslsrwtkcrxylp.supabase.co';
const PUBLIC_KEY = 'sb_publishable_ZnV9HrtfDqeKlBftnDxH2Q_YK6XWJTp';

function createHandler({ env = process.env, fetch: fetchImpl = fetch } = {}) {
  const liveCharts = new Map();
  const apiKey = env.VERCEL_ENV !== 'production' && env.YOUTUBE_API_KEY?.trim();
  function liveChart(country) {
    const existing = liveCharts.get(country);
    if (existing?.expires > Date.now()) return existing.promise;
    const params = new URLSearchParams({
      part: 'snippet', chart: 'mostPopular', maxResults: String(TOP_N), regionCode: country, key: apiKey,
    });
    const entry = { expires: Date.now() + 3600_000 };
    entry.promise = (async () => {
      const response = await fetchImpl(`https://www.googleapis.com/youtube/v3/videos?${params}`, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('Live YouTube chart unavailable');
      const { items } = await response.json();
      return items.slice(0, TOP_N).filter((item) => item.snippet).map(({ snippet }) => ({
        country_code: country, title: snippet.title, channel_id: snippet.channelId,
        channel_title: snippet.channelTitle, category_id: snippet.categoryId,
      }));
    })().catch(() => {
      entry.expires = Date.now() + 60_000;
      return [];
    });
    liveCharts.set(country, entry);
    return entry.promise;
  }
  return async (req, res) => {
    const country = String(req.query?.country || '').toUpperCase();
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Method not allowed' });
    }
    if (!isMain(country)) return res.status(400).json({ error: 'Unknown country' });
    const base = (env.SUPABASE_URL || PUBLIC_URL).trim().replace(/\/$/, '');
    const key = (env.SUPABASE_KEY || env.SUPABASE_PUBLISHABLE_KEY || PUBLIC_KEY).trim();
    const read = async () => {
      const response = await fetchImpl(`${base}/rest/v1/youtube_trending?select=category_id&country_code=eq.${country}&rank=lte.${TOP_N}&order=rank&limit=${TOP_N}`, {
        headers: { apikey: key, ...(!key.startsWith('sb_') && { Authorization: `Bearer ${key}` }) },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('Chart read failed');
      return response.json();
    };
    try {
      if (NO_YOUTUBE.has(country)) return res.status(200).json({ country, video: [] });
      const snapshot = await read();
      const video = apiKey && snapshot.length < TOP_N
        ? await liveChart(country).then((live) => (live.length >= snapshot.length ? live : snapshot))
        : snapshot;
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=600, stale-while-revalidate=600');
      return res.status(200).json({ country, video: videoShares(video) });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(502).json({ error: 'YouTube chart data is unavailable right now' });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
