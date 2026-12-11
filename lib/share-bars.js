'use strict';

const TOP_N = 50;
const UNKNOWN = 'Unknown';
const NO_YOUTUBE = new Set(['RU', 'CN']);
const CATEGORIES = {
  1: 'Film & Animation', 2: 'Autos & Vehicles', 10: 'Music', 15: 'Pets & Animals',
  17: 'Sports', 18: 'Short Movies', 19: 'Travel & Events', 20: 'Gaming',
  21: 'Videoblogging', 22: 'People & Blogs', 23: 'Comedy', 24: 'Entertainment',
  25: 'News & Politics', 26: 'Howto & Style', 27: 'Education',
  28: 'Science & Technology', 29: 'Nonprofits & Activism', 30: 'Movies', 31: 'Anime/Animation',
  32: 'Action/Adventure', 33: 'Classics', 34: 'Comedy', 35: 'Documentary', 36: 'Drama',
  37: 'Family', 38: 'Foreign', 39: 'Horror', 40: 'Sci-Fi/Fantasy', 41: 'Thriller',
  42: 'Shorts', 43: 'Shows', 44: 'Trailers',
};
const LANG = { BR: 'pt', PT: 'pt', MX: 'es', ES: 'es', FR: 'fr', DE: 'de', JP: 'ja', KR: 'ko', UA: 'uk', IN: 'hi' };
const WD = 'https://www.wikidata.org/w/api.php';
const UA = 'LikePolling/1.0 (https://www.likepolling.com; lucaspaiva@likepolling.com)';
const artistName = (s) => String(s || '').trim()
  .replace(/(?:\s*[-–—]\s*Topic|VEVO|[\s_-]+(?:Official(?:\s+Artist\s+Channel)?|Oficial))+$/i, '').trim();
const titleCase = (s) => s.replace(/(^|[\s-])(\p{L})/gu, (_, before, letter) => before + letter.toLocaleUpperCase('en'));
const normalize = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const qid = (s) => /^Q[1-9]\d*$/.test(s || '');
const artistCache = new Map();

async function wikidata(fetchImpl, params, deadline) {
  const timeout = AbortSignal.timeout(5000);
  const res = await fetchImpl(`${WD}?${new URLSearchParams({ format: 'json', ...params })}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: deadline ? AbortSignal.any([deadline, timeout]) : timeout,
  });
  if (!res.ok) throw new Error(`Wikidata HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error('Wikidata lookup failed');
  return data;
}

async function getEntities(ids, params, get) {
  const entities = {};
  const list = [...new Set(ids)];
  for (let i = 0; i < list.length; i += 50) {
    const data = await get({ action: 'wbgetentities', ids: list.slice(i, i + 50).join('|'), ...params });
    Object.assign(entities, data.entities);
  }
  return entities;
}

async function resolveGenres(rows, { fetch: fetchImpl = fetch, cache = artistCache, deadline } = {}) {
  const artists = new Map();
  const keyOf = (row) => `${LANG[row.country_code] || 'en'}:${normalize(artistName(row.channel_title))}`;
  for (const row of rows) {
    const name = artistName(row.channel_title);
    if (row.genre || !name) continue;
    const key = keyOf(row);
    if (!artists.has(key)) artists.set(key, { key, name, language: LANG[row.country_code] || 'en' });
  }
  const genres = new Map();
  const queue = [];
  for (const artist of artists.values()) {
    const entry = cache.get(artist.key);
    if (entry?.expires > Date.now()) genres.set(artist.key, entry.genre);
    else queue.push(artist);
  }
  if (queue.length) {
    const get = (params) => wikidata(fetchImpl, params, deadline);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, async () => {
      while (next < queue.length && !deadline?.aborted) {
        const artist = queue[next++];
        try {
          const { search } = await get({ action: 'wbsearchentities', search: artist.name, language: artist.language, uselang: 'en', limit: '8' });
          artist.ids = search.filter((item) => qid(item.id) && item.match?.text &&
            normalize(item.match.text) === normalize(artist.name)).map((item) => item.id);
        } catch { /* Leave failed lookups uncached. */ }
      }
    }));
    try {
      const entities = await getEntities(queue.flatMap((a) => a.ids || []), { props: 'claims' }, get);
      const firstGenre = (id) => (entities[id]?.claims?.P136 || [])
        .filter((claim) => claim.rank !== 'deprecated')
        .sort((a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred'))
        .map((claim) => claim.mainsnak?.datavalue?.value?.id).find(qid);
      for (const artist of queue) {
        if (!artist.ids) continue;
        const matches = artist.ids.map(firstGenre).filter(Boolean);
        if (matches.length === 1) artist.genreId = matches[0];
      }
      const labels = await getEntities(queue.map((a) => a.genreId).filter(Boolean),
        { props: 'labels', languages: 'en', languagefallback: '1' }, get);
      for (const { key, ids, genreId } of queue) {
        if (!ids) continue;
        const genre = labels[genreId]?.labels?.en?.value || UNKNOWN;
        genres.set(key, genre);
        cache.delete(key);
        if (cache.size >= 2000) cache.delete(cache.keys().next().value);
        cache.set(key, { genre, expires: Date.now() + (genre === UNKNOWN ? 3600_000 : 7 * 86400_000) });
      }
    } catch { /* Keep stored and cached genres if Wikidata is unavailable. */ }
  }
  return rows.map((row) => ({ ...row, genre: row.genre || genres.get(keyOf(row)) || (artistName(row.channel_title) ? null : UNKNOWN) }));
}

function shares(rows, labelOf) {
  const counts = new Map();
  for (const row of rows) {
    const label = labelOf(row) || UNKNOWN;
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return [...counts].map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const musicShares = (rows) => shares(rows, (row) => row.genre && titleCase(row.genre));
const videoShares = (rows) => shares(rows, (row) => CATEGORIES[row.category_id]);

module.exports = { TOP_N, NO_YOUTUBE, resolveGenres, musicShares, videoShares };
