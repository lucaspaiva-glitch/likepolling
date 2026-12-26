'use strict';

const { createHmac, randomUUID } = require('node:crypto');
const { isIP } = require('node:net');
const { waitUntil } = require('@vercel/functions');
const { triageComplaint } = require('../lib/complaint-triage');

const CATEGORIES = new Set(['Website bug', 'Pocket Bot', 'Billing', 'Other']);
const EMAIL = /^[^\s@]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

function parseBody(body) {
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { return null; }
  }
  return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
}

function optionalText(value, max) {
  if (value == null) return null;
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) return undefined;
  return value.trim() || null;
}

function complaint(body, userAgent) {
  const { category } = body;
  const message = optionalText(body.message, 4000);
  const replyEmail = optionalText(body.reply_email, 254);
  const locale = optionalText(body.locale, 35);
  const viewport = optionalText(body.viewport, 11);
  let pageUrl = optionalText(body.page_url, 2048);
  if (!CATEGORIES.has(category) || !message ||
      [replyEmail, pageUrl, locale, viewport].includes(undefined) ||
      (replyEmail && !EMAIL.test(replyEmail)) ||
      (locale && !/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(locale)) ||
      (viewport && !/^[1-9]\d{0,4}x[1-9]\d{0,4}$/.test(viewport))) return null;
  if (pageUrl) {
    try {
      const url = new URL(pageUrl);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
      pageUrl = url.origin + url.pathname;
      if (pageUrl.length > 2048) return null;
    } catch { return null; }
  }
  return {
    category, message, reply_email: replyEmail, page_url: pageUrl, locale, viewport,
    user_agent: typeof userAgent === 'string' ? userAgent.slice(0, 1024) : null,
  };
}

function clientIp(req, env) {
  const forwarded = env.VERCEL && (req.headers?.['x-vercel-forwarded-for'] || req.headers?.['x-forwarded-for']);
  const ip = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.socket?.remoteAddress;
  if (isIP(ip) === 6) {
    const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
    const mapped = canonical.match(/^::ffff:([\da-f]+):([\da-f]+)$/);
    if (mapped) return mapped.slice(1).flatMap((part) => {
      const number = parseInt(part, 16);
      return [number >> 8, number & 255];
    }).join('.');
    return canonical;
  }
  return isIP(ip) === 4 ? ip : 'unknown';
}

async function notify(fetchImpl, env, id, data) {
  const url = env.ARNOLD_COMPLAINT_WEBHOOK_URL?.trim();
  if (!url) return;
  const headers = { 'Content-Type': 'application/json' };
  const secret = env.ARNOLD_COMPLAINT_WEBHOOK_SECRET?.trim();
  if (secret) headers['X-Webhook-Secret'] = secret;
  const response = await fetchImpl(url, {
    method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(5000),
    body: JSON.stringify({ event: 'complaint.created', id, category: data.category, triage: triageComplaint(data) }),
  });
  if (!response.ok) throw new Error('Webhook failed');
}

function createHandler({ env = process.env, fetchImpl = fetch, defer = waitUntil } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'method_not_allowed' });
    }
    const body = parseBody(req.body);
    if (body?.website != null && body.website !== '') return res.status(200).json({ ok: true });
    const data = body && complaint(body, req.headers?.['user-agent']);
    if (!data) return res.status(400).json({ error: 'invalid_complaint' });

    const db = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
    const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || env.SUPABASE_KEY?.trim();
    if (!db || !key) return res.status(503).json({ error: 'support_unavailable' });

    const post = (path, value) => fetchImpl(`${db}/rest/v1/${path}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
      signal: AbortSignal.timeout(5000),
    });
    const id = randomUUID();
    try {
      const ipKey = createHmac('sha256', key).update(`support:${clientIp(req, env)}`).digest('hex');
      const limit = await post('rpc/take_complaint_slot', { p_ip_key: ipKey });
      if (!limit.ok) throw new Error('Limit unavailable');
      const allowed = await limit.json();
      if (allowed === false) return res.status(429).json({ error: 'rate_limited' });
      if (allowed !== true) throw new Error('Invalid limit response');

      const insert = await post('user_complaints', { id, ...data });
      if (!insert.ok) throw new Error('Insert failed');
    } catch {
      console.error('[complaint] Could not save a support request');
      return res.status(502).json({ error: 'complaint_not_saved' });
    }

    if (env.ARNOLD_COMPLAINT_WEBHOOK_URL?.trim()) {
      const notification = notify(fetchImpl, env, id, data).catch(() => {
        console.error('[complaint] Arnold webhook failed');
      });
      defer(notification);
    }
    return res.status(200).json({ ok: true });
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
