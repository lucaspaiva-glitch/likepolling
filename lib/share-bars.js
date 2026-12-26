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
const MUSIC_ACTS = new Set(['Q5', 'Q215380', 'Q2088357', 'Q5741069']);

function artistNames(row) {
  const raw = String(row.channel_title || '').trim();
  const channel = artistName(raw);
  const credit = String(row.title || '').split(/\s+[-–—]\s+/, 1)[0].trim();
  const compact = (name) => normalize(name).replace(/[^\p{L}\p{N}]/gu, '');
  if (channel && credit && normalize(credit) !== normalize(channel) &&
      compact(credit) === compact(channel)) return [credit];
  const names = channel.split(/\s+(?:&|x|feat\.?)\s+/i);
  return names.length > 1 ? [channel, ...names] : [channel].filter(Boolean);
}

const claimValues = (entity, property) => (entity?.claims?.[property] || [])
  .filter((claim) => claim.rank !== 'deprecated')
  .sort((a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred'))
  .map((claim) => claim.mainsnak?.datavalue?.value);

function artistGenre(entity) {
  const kinds = claimValues(entity, 'P31').map((value) => value?.id);
  if (kinds.length && !kinds.some((id) => MUSIC_ACTS.has(id))) return undefined;
  const genre = claimValues(entity, 'P136').map((value) => value?.id).find(qid);
  if (genre) return genre;
  const description = entity?.descriptions?.en?.value || '';
  if (/\bhip[ -]hop (?:duo|group|trio|band|artist)\b/i.test(description)) return 'hip-hop';
  if (claimValues(entity, 'P106').some((value) => value?.id === 'Q2252262')) return 'rapping';
}

async function wikidata(fetchImpl, params, deadline) {
  const timeout = AbortSignal.timeout(5000);
  const res = await fetchImpl(`${WD}?${new URLSearchParams({ format: 'json', ...params })}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: deadline ? AbortSignal.any([deadline, timeout]) : timeout,
  });
  if (!res.ok) throw Object.assign(new Error(`Wikidata HTTP ${res.status}`), { status: res.status, retryAfter: res.headers?.get('retry-after') });
  const data = await res.json();
  if (data.error) throw Object.assign(new Error('Wikidata lookup failed'), { code: data.error.code });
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

async function resolveGenres(rows, { fetch: fetchImpl = fetch, cache = artistCache, deadline, batch } = {}) {
  const artists = new Map();
  const known = (row) => row.genre && row.genre !== UNKNOWN;
  const candidates = rows.map((row) => {
    if (known(row)) return [];
    const language = LANG[row.country_code] || 'en';
    return [...new Set(artistNames(row).map((name) => {
      const key = `${language}:${normalize(name)}`;
      if (!artists.has(key)) artists.set(key, { key, name, language });
      return key;
    }))];
  });
  const genres = new Map();
  const queue = [];
  for (const artist of artists.values()) {
    const entry = cache.get(artist.key);
    if (entry?.expires > Date.now()) genres.set(artist.key, entry.matches);
    else queue.push(artist);
  }
  if (queue.length) {
    const get = async (params) => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await wikidata(fetchImpl, params, deadline);
        } catch (error) {
          const { status, code, name, retryAfter } = error;
          if (!batch) throw error;
          const reason = status ? `HTTP ${status}`
            : ['ratelimited', 'maxlag'].includes(code) ? code
            : name === 'TimeoutError' ? 'timeout' : 'request failed';
          batch.onError(params.action, reason);
          const retryable = status === 429 || status >= 500 || ['ratelimited', 'maxlag'].includes(code) ||
            name === 'TimeoutError' || name === 'TypeError';
          if (!retryable || attempt >= 2 || deadline?.aborted) throw error;
          const seconds = retryAfter && Number(retryAfter);
          const retryMs = !retryAfter ? 0 : Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
          if (retryMs > 30_000) throw error;
          await batch.sleep(Math.max(1000 * 2 ** attempt, retryMs || 0));
        }
      }
    };
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(queue.length, batch ? 1 : 4) }, async () => {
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
      const entities = await getEntities(queue.flatMap((a) => a.ids || []),
        { props: 'claims|descriptions', languages: 'en' }, get);
      const matchesById = new Map(Object.entries(entities).map(([id, entity]) => [id, {
        genre: artistGenre(entity), channels: claimValues(entity, 'P2397'),
      }]));
      const labels = await getEntities([...matchesById.values()].map((m) => m.genre).filter(qid),
        { props: 'labels', languages: 'en', languagefallback: '1' }, get);
      for (const { key, ids } of queue) {
        if (!ids) continue;
        const matches = ids.flatMap((id) => {
          const match = matchesById.get(id);
          if (!match) return [];
          const { genre, channels } = match;
          return [{ genre: qid(genre) ? labels[genre]?.labels?.en?.value : genre, channels }];
        });
        genres.set(key, matches);
        cache.delete(key);
        if (cache.size >= 2000) cache.delete(cache.keys().next().value);
        cache.set(key, { matches, expires: Date.now() + (matches.some((m) => m.genre) ? 7 * 86400_000 : 3600_000) });
      }
    } catch { /* Keep stored and cached genres if Wikidata is unavailable. */ }
  }
  const agree = (labels) => labels.length && labels.every((label) => label === labels[0]) ? labels[0] : undefined;
  return rows.map((row, i) => {
    if (known(row)) return row;
    const keys = candidates[i];
    const byName = (key) => {
      const matches = genres.get(key) || [];
      const channelMatches = matches.filter((match) => match.channels.includes(row.channel_id));
      return channelMatches.length ? agree(channelMatches.map((m) => m.genre))
        : agree(matches.map((m) => m.genre).filter(Boolean));
    };
    const [channel, ...collaborators] = keys;
    const credits = collaborators.map(byName);
    const genre = byName(channel) || agree(credits) || (keys.every((key) => genres.has(key)) ? UNKNOWN : null);
    return { ...row, genre };
  });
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

module.exports = { TOP_N, NO_YOUTUBE, CATEGORIES, resolveGenres, musicShares, videoShares };
