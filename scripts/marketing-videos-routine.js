'use strict';

const { fetchJson, QuotaError } = require('./trending-routine');
const { recentUploads, videoDetails, toVideo, rankVideos, pool } = require('./education-routine');
const { seconds } = require('./news-shorts-routine');
const CHANNELS = require('./marketing-channels.json');

const DAY = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 60;
const UPLOADS_PER_CHANNEL = 20;
const AD = /\b(?:commercial(?=\s*[.!|#)]?\s*$)|(?:tv|christmas)\s?ad(?:vert)?\b|holiday film|brand film|main film|tv\s?(?:spot|campaign)|tvc|campaña publicitaria|campanha publicitária|filme publicitário|spot (?:publicitaire|publicitario|publicitário)|film publicitaire|werbespot|tv werbung|werbefilm)\b|(?:^|[^a-z0-9])(?:web|tv)?cm(?:$|[^a-z0-9])|テレビ広告|광고|브랜드 필름|рекламный ролик|реклама|рекламний ролик|廣告|广告|品牌短片/iu;
const AD_CUT = /(?:[-–—|:( ]|^)(?:6|10|15|20|25|30|45|60)\s*(?:s(?:ec)?|сек|秒|초)(?=\s|[)\]|]|$)/iu;
const NOT_AD = /\b(?:behind the scenes|making[ -]of|bloopers?|outtakes?|teaser|trailer|interview|entrevista|press conference|launch event|webinar|podcast|livestream|live stream|tutorial|unboxing|review|explainer|vlogs?|recap|how[ -]to|how do i|walkthrough|receitas?|recetas?|\w*rezept\w*|recettes?|backstage|bastidores|cómo (?:hacer|usar|pedir)|como (?:fazer|usar|pedir)|coulisses|entretien|anleitung|hinter den kulissen)\b|メイキング|舞台裏|使い方|開封|비하인드|메이킹|인터뷰|사용법|리뷰|만드는 법|за кадром|за лаштунками|бэкстейдж|обзор|огляд|розпакування|распаковка|教程|幕后|幕後|花絮|开箱|開箱/iu;
const OFFER = /(?:\d\s*[%€₹]|\$\s*\d).{0,34}(?:off|de ahorro|de desconto|pesos|por persona)|\b(?:offres? (?:spéciales?|exclusives?)|al mejor precio|pídela ya|black week deals|gültig vom|sale starts|claim free)\b/iu;
const CAMPAIGN_TITLE = {
  'UC1tTYixeA2X9IJDAegAJ-6w': /^feita pelos brasileiros\s+coca cola brasil$/i,
  UCDxLs0ybYQatRdK86waeoTQ: /^(?:natal casas bahia|parcelinhas te levam a presentões)[!\s\u200b]*$/iu,
  'UCX6p-QaL90RMS03CTuZCm6Q': /^campanha\b/i,
  UCOSj4xuN0t90CpPPeXLQ2sQ: /\bangebote:/i,
  UCP7oJAEdGKcvSvWLd7HMMfQ: /^(?:Спробуй нов|.+вже в МакДональдз)/iu,
  UCoccStVNr8i6chFCylAJb0w: /^МТС\s*(?:Семейная группа|[|]\s*.+[|]\s*(?:УЖЕ 5G|Решай сам|Выбирай для себя))/iu,
  UCM_zp2dVNflkGFWAFM_N7lg: /^huawei (?:matepad|pura|nova)\b[^:?|]+(?:\s{2,}|:\s*)\S/iu,
};

function isCommercial({ snippet = {}, contentDetails = {}, liveStreamingDetails }) {
  const duration = seconds(contentDetails.duration);
  if (!Number.isFinite(duration) || duration < 5 || duration > 240 || liveStreamingDetails ||
      (snippet.liveBroadcastContent && snippet.liveBroadcastContent !== 'none')) return false;
  const title = (snippet.title || '').normalize('NFKC').replace(/[\p{Pd}_]/gu, ' ').trim();
  const opening = (snippet.description || '').normalize('NFKC').replace(/[\p{Pd}_]/gu, ' ').trim().slice(0, 240);
  return !NOT_AD.test(title) && !NOT_AD.test(opening) &&
    (AD.test(title) || AD.test(opening.split(/\r?\n/, 1)[0]) ||
      (duration <= 90 && (OFFER.test(title) || OFFER.test(opening) || CAMPAIGN_TITLE[snippet.channelId]?.test(title))) ||
      (duration <= 65 && AD_CUT.test(title)));
}

function rankMarket(country, items, now) {
  const seen = new Set();
  return rankVideos(items.filter((it) => {
    const date = Date.parse(it.snippet?.publishedAt);
    return Number.isFinite(date) && date <= now && now - date <= WINDOW_DAYS * DAY && isCommercial(it);
  }).map((it) => ({ ...toVideo(country, it, now), channel_country: country })).sort((a, b) => b.views_per_hour - a.views_per_hour).filter((video) => {
    const key = `${video.channel_id}:${video.title.normalize('NFKC').replace(/\s+/g, ' ').replace(/-\s*/g, '-').trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }), 2);
}

async function run(env = process.env, overrides = {}) {
  const deps = { fetch, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: console.log, now: Date.now, channels: CHANNELS, ...overrides, requireYouTubeItems: true };
  const { YOUTUBE_API_KEY, SUPABASE_URL, SUPABASE_KEY } = env;
  if (!YOUTUBE_API_KEY || !SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error('YOUTUBE_API_KEY, SUPABASE_URL and SUPABASE_KEY are required');
  }
  const now = deps.now();
  const jobs = Object.entries(deps.channels).flatMap(([country, channels]) => channels.map((channel) => ({ country, channel })));
  const owners = new Map();
  const checked = new Set();
  const broken = new Set();
  const failed = [];
  let quotaHit = false;
  await pool(jobs, 6, async ({ country, channel }) => {
    if (quotaHit) return;
    try {
      for (const id of await recentUploads(channel.id, env, deps, now - WINDOW_DAYS * DAY, UPLOADS_PER_CHANNEL)) owners.set(id, country);
      checked.add(country);
    } catch (err) {
      if (err instanceof QuotaError) quotaHit = true;
      if (err.status !== 404 && !/playlist[^.]*cannot be found|playlistNotFound/i.test(err.message)) broken.add(country);
      failed.push({ country, channel: channel.handle, error: err.message });
    }
  });
  if (quotaHit) throw new Error('YouTube quota exhausted; previous rows kept');
  const byMarket = new Map(Object.keys(deps.channels).filter((cc) => checked.has(cc) && !broken.has(cc)).map((cc) => [cc, []]));
  const ids = [...owners.keys()].filter((id) => byMarket.has(owners.get(id)))
    .sort((a, b) => owners.get(a).localeCompare(owners.get(b)));
  const items = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    try {
      items.push(...await videoDetails(batch, env, deps, 'snippet,statistics,contentDetails,liveStreamingDetails'));
    } catch (err) {
      if (err instanceof QuotaError) throw new Error('YouTube quota exhausted; previous rows kept');
      for (const country of new Set(batch.map((id) => owners.get(id)))) {
        byMarket.delete(country);
        failed.push({ country, error: err.message });
      }
    }
  }
  const markets = [...byMarket.keys()];
  if (!markets.length) throw new Error(`No Marketing Index markets could be refreshed: ${failed.map(({ country, error }) => `${country}: ${error}`).join('; ')}`);
  for (const it of items) byMarket.get(owners.get(it.id))?.push(it);
  const videos = markets.flatMap((cc) => rankMarket(cc, byMarket.get(cc), now));
  const rows = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/replace_marketing_videos`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ markets, videos }),
  }, deps);
  const summary = { markets: markets.length, countries: new Set(videos.map((v) => v.country_code)).size,
    channels: jobs.length, candidates: items.length, rows, youtube_units: jobs.length + Math.ceil(ids.length / 50),
    kept_previous: Object.keys(deps.channels).filter((cc) => !markets.includes(cc)), failed };
  deps.log(JSON.stringify(summary));
  return summary;
}

module.exports = { run, isCommercial, rankMarket };

if (require.main === module) {
  run().catch((err) => {
    console.error(`Marketing videos routine failed: ${err.message}`);
    process.exitCode = 1;
  });
}
