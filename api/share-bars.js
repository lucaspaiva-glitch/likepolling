'use strict';

const { isMain } = require('../lib/countries');
const { TOP_N, NO_YOUTUBE, resolveGenres, musicShares, videoShares } = require('../lib/share-bars');

const PUBLIC_URL = 'https://iyhaoagslsrwtkcrxylp.supabase.co';
const PUBLIC_KEY = 'sb_publishable_ZnV9HrtfDqeKlBftnDxH2Q_YK6XWJTp';

function createHandler({ env = process.env, fetch: fetchImpl = fetch, genres = resolveGenres } = {}) {
  const liveCharts = new Map();
  const apiKey = env.VERCEL_ENV !== 'production' && env.YOUTUBE_API_KEY?.trim();
  function liveChart(country, kind) {
    const id = `${country}:${kind}`;
    const existing = liveCharts.get(id);
    if (existing?.expires > Date.now()) return existing.promise;
    const params = new URLSearchParams({
      part: 'snippet', chart: 'mostPopular', maxResults: String(TOP_N), regionCode: country,
      ...(kind === 'music' ? { videoCategoryId: '10' } : {}), key: apiKey,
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
    liveCharts.set(id, entry);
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
    const read = async (table, columns) => {
      const response = await fetchImpl(`${base}/rest/v1/${table}?select=${columns}&country_code=eq.${country}&rank=lte.${TOP_N}&order=rank&limit=${TOP_N}`, {
        headers: { apikey: key, ...(!key.startsWith('sb_') && { Authorization: `Bearer ${key}` }) },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        if (body.code === '42703') return null;
        throw new Error('Chart read failed');
      }
      return response.json();
    };
    try {
      if (NO_YOUTUBE.has(country)) return res.status(200).json({ country, music: [], video: [] });
      const preferLive = async (snapshot, kind) => {
        if (!apiKey || snapshot.length >= TOP_N) return snapshot;
        const live = await liveChart(country, kind);
        return live.length >= snapshot.length ? live : snapshot;
      };
      const [music, video] = await Promise.all([
        read('youtube_music_chart', 'country_code,channel_title,genre,title,channel_id')
          .then((rows) => rows ?? read('youtube_music_chart', 'country_code,channel_title,title,channel_id'))
          .then((rows) => preferLive(rows, 'music')),
        read('youtube_trending', 'category_id').then((rows) => preferLive(rows, 'video')),
      ]);
      const tagged = await genres(music, { fetch: fetchImpl, deadline: AbortSignal.timeout(8000) });
      res.setHeader('Cache-Control', tagged.some((row) => !row.genre)
        ? 'public, max-age=30, s-maxage=60'
        : 'public, max-age=60, s-maxage=600, stale-while-revalidate=600');
      return res.status(200).json({ country, music: musicShares(tagged), video: videoShares(video) });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(502).json({ error: 'YouTube chart data is unavailable right now' });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
