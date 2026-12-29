const { isIP } = require('node:net');

const EDITIONS = new Set(['lucas', 'walt', 'arnold', 'alan', 'carlos']);
const PLATFORMS = new Set(['windows', 'macos', 'linux', 'android', 'ios_pwa', 'web']);
const LOCALES = new Set(['en-US', 'en-GB', 'pt-BR', 'pt-PT', 'es-ES', 'fr', 'de', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja']);
const CATEGORIES = new Set(['confusing', 'broken_button', 'wrong_language', 'too_slow', 'other']);
const FIELDS = new Set(['bot_edition', 'app_version', 'platform', 'locale', 'category', 'note']);

function parseReport(body) {
  if (typeof body === 'string') {
    if (Buffer.byteLength(body) > 4096) return null;
    try { body = JSON.parse(body); } catch { return null; }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !FIELDS.has(key))) return null;
  const { bot_edition, app_version, platform, locale, category, note = '' } = body;
  if (!EDITIONS.has(bot_edition) || !PLATFORMS.has(platform) ||
      !LOCALES.has(locale) || !CATEGORIES.has(category) ||
      typeof app_version !== 'string' || app_version.length > 64 || app_version.trim() !== app_version ||
      !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+){0,2}$/.test(app_version) ||
      typeof note !== 'string' || [...note].length > 500 || !note.isWellFormed()) return null;

  const clean = note
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[\p{L}\p{N}.!#$%&'*+/=?^_@-]+@(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]+/gu, '[…]')
    .replace(/[0-9a-f:.]*:[0-9a-f:.]*(?:%[\w.-]+)?/gi, value => {
      let ip = value.replace(/^\.+|\.+$/g, '').split('%')[0];
      if (ip.startsWith(':') && isIP(ip) !== 6) ip = ip.slice(1);
      return isIP(ip) === 6 ? value.replace(ip, '[…]').replace(/%[\w.-]+$/, '') : value;
    })
    .replace(/(?<!\d)\d{1,3}(?:\.\d{1,3}){3}(?!\d)/g, value => isIP(value) ? '[…]' : value)
    .trim();
  if ([...clean].length > 500) return null;
  return { bot_edition, app_version, platform, locale, category, note: clean };
}

function createIssueReportHandler({ env = process.env, fetchImpl = fetch } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const fail = (status, error) => res.status(status).json({ ok: false, error });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return fail(405, 'method_not_allowed');
    }
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type'] ?? '')) {
      return fail(415, 'json_required');
    }
    if (Number(req.headers?.['content-length']) > 4096) return fail(413, 'too_large');
    const report = parseReport(req.body);
    if (!report) return fail(400, 'invalid');
    const db = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
    const key = env.SUPABASE_KEY?.trim();
    if (!db || !key) return fail(503, 'not_configured');
    try {
      const response = await fetchImpl(db + '/rest/v1/rpc/submit_pocket_bot_issue_report', {
        method: 'POST',
        headers: { apikey: key, ...(!key.startsWith('sb_') && { Authorization: 'Bearer ' + key }),
          'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(Object.entries(report).map(([field, value]) => ['p_' + field, value]))),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return fail(502, 'unavailable');
      const accepted = await response.json();
      if (accepted === true) return res.status(201).json({ ok: true });
      if (accepted === false) {
        res.setHeader('Retry-After', '60');
        return fail(429, 'rate_limited');
      }
    } catch {}
    return fail(502, 'unavailable');
  };
}

module.exports = { createIssueReportHandler, parseReport };
