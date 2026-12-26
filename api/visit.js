// POST /api/visit {"kind":"visit","item":"home"} or {"kind":"buy","item":"country"}: counts one page visit
// or Gumroad "Buy" click for today, per visitor country (Vercel's x-vercel-ip-country header).
// Answers with the visitor's country code. No IP, cookie or user data is stored. Only the pages and products below are counted.
// Automated browsers (headless, test tools, crawlers) get a normal answer but are not counted.
// Campaign visits are a separate aggregate; reading time is counted per homepage section.
'use strict';
const { allowed } = require('./search-count');
const { createRateLimiter } = require('../lib/public-api-rate-limit');

const READ = ['news', 'fashion', 'ai', 'gaming', 'music', 'trending', 'education', 'food', 'surf',
  'politics', 'marketing', 'ai-builders', 'creator-news', 'search', 'global-trending', 'music-share',
  'video-share', 'ad-share', 'sponsor', 'extension', 'channel-search', 'channel-report'];
const CAMPAIGN = /^(?:youtube|tiktok):(?:[A-Za-z0-9][A-Za-z0-9_-]{0,39})?:(?:[A-Za-z0-9][A-Za-z0-9_-]{0,39})?$/;
const MAX_SECONDS = 1800;
const BOT_UA = /headless|devin|bot\b|crawl|spider|slurp|playwright|puppeteer|selenium|phantomjs|lighthouse|curl|wget|python-requests|node-fetch|axios/i;

const ITEMS = {
  visit: ['home', 'pulse', 'services', 'report', 'ad'],
  buy: ['country', 'artist', 'company', 'ad', 'report-pack', 'country-csv', 'brand-csv', 'dataset-pack', 'pocketbot'],
  preview: ['services'],
  download: ['services'],
  checkout: ['country', 'artist', 'company', 'ad', 'report-pack', 'country-csv', 'brand-csv', 'dataset-pack', 'pocketbot'],
};

function parseBody(body) {
  if (typeof body === 'string') { try { return JSON.parse(body); } catch { return {}; } }
  return body || {};
}

function createHandler(deps = {}) {
  const rateLimited = createRateLimiter('visit');
  return async function handler(req, res) {
    const env = deps.env || process.env;
    const fetchImpl = deps.fetch || fetch;
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
    if (rateLimited(req, res, env)) return;
    const { kind, item, seconds } = parseBody(req.body);
    const reads = kind === 'read' && seconds && typeof seconds === 'object'
      ? READ.filter((s) => Number.isInteger(seconds[s]) && seconds[s] > 0).map((s) => [s, Math.min(seconds[s], MAX_SECONDS)])
      : [];
    const valid = kind === 'read' ? reads.length
      : kind === 'campaign' ? typeof item === 'string' && CAMPAIGN.test(item)
        : Object.hasOwn(ITEMS, kind) && ITEMS[kind].includes(item);
    if (!valid) return res.status(400).json({ error: 'Unknown kind or item.' });
    if (!env.SUPABASE_URL || !env.SUPABASE_KEY) return res.status(500).json({ error: 'Server is missing env vars.' });
    const ip = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    if (!allowed(`v|${ip}`)) return res.status(429).json({ error: 'Too many requests.' });
    const geo = String(req.headers?.['x-vercel-ip-country'] || '').toUpperCase();
    const country = /^[A-Z]{2}$/.test(geo) ? geo : 'XX';
    if (BOT_UA.test(String(req.headers?.['user-agent'] || ''))) return res.status(200).json({ country });
    const key = env.SUPABASE_KEY.trim();
    try {
      const rpc = (name, body) => fetchImpl(`${env.SUPABASE_URL.trim()}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const out = kind === 'read'
        ? await Promise.all(reads.map(([s, n]) => rpc('bump_reading', { p_country: country, p_section: s, p_seconds: n })))
        : [await rpc('bump_interest', { p_country: country, p_kind: kind, p_item: item })];
      const bad = out.find((r) => !r.ok);
      if (bad) throw new Error(`HTTP ${bad.status}`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ country }); // lets the page show prices in the visitor's currency
    } catch (err) {
      console.error('[visit]', err.message);
      return res.status(502).json({ error: 'Count not saved.' });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
module.exports.ITEMS = ITEMS;
module.exports.READ = READ;
