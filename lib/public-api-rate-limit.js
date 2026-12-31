'use strict';

const { isIP } = require('node:net');

const LIMITS = Object.freeze({ visit: 100, 'search-count': 100, ad: 10, report: 50, v1: 120 });
const WINDOW_MS = 60_000;
const MAX_IPS = 5000;
const OVERFLOW = Symbol('overflow');

function clientIp(req, env) {
  const forwarded = env.VERCEL && (req.headers?.['x-vercel-forwarded-for'] || req.headers?.['x-forwarded-for']);
  const ip = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.socket?.remoteAddress;
  const version = typeof ip === 'string' ? isIP(ip) : 0;
  if (version === 4) return ip;
  if (version !== 6) return null;
  const canonical = new URL(`http://[${ip.split('%')[0]}]/`).hostname.slice(1, -1);
  const mapped = canonical.match(/^::ffff:([\da-f]+):([\da-f]+)$/);
  if (!mapped) return canonical;
  const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

function createRateLimiter(route, { now = Date.now, warn = (...args) => console.warn(...args) } = {}) {
  const limit = LIMITS[route];
  const hits = new Map();
  let minute;
  return (req, res, env) => {
    const ip = clientIp(req, env);
    if (!ip) return false;
    const time = now();
    const nextMinute = Math.floor(time / WINDOW_MS);
    if (minute !== nextMinute) {
      hits.clear();
      minute = nextMinute;
    }
    const key = hits.size >= MAX_IPS && !hits.has(ip) ? OVERFLOW : ip;
    const previous = hits.get(key);
    const count = Math.min(limit + 1, (previous || 0) + 1);
    hits.set(key, count);
    const enforce = env.PUBLIC_API_RATE_LIMIT_ENFORCE === '1';
    if (previous === limit) warn('[public-api-rate-limit]', { route, limit, windowSeconds: 60, mode: enforce ? 'enforce' : 'monitor' });
    if (count <= limit || !enforce) return false;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Retry-After', String(Math.ceil((WINDOW_MS - time % WINDOW_MS) / 1000)));
    res.status(429).json({ error: 'Too many requests.' });
    return true;
  };
}

module.exports = { clientIp, createRateLimiter };
