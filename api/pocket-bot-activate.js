const { createHash } = require('node:crypto');

const EDITIONS = new Map([
  ['carlos', 'CARLOS · 01/03'],
  ['arnold', 'ARNOLD · 02/03'],
  ['alan', 'ALAN · 03/03'],
]);
const LEGACY_EDITIONS = new Map([['lucas', 'carlos'], ['walt', 'arnold']]);
const PLATFORMS = new Map([['windows', 'Windows'], ['macos', 'Mac'], ['android', 'Android'], ['ios_pwa', 'iPhone']]);
const VERIFY_URL = 'https://api.gumroad.com/v2/licenses/verify';
const DEFAULT_PRODUCT_ID = '6HoTo2GXnq01LM-aWTlXgg==';
const hash = (value) => createHash('sha256').update(value).digest('hex');

function parseActivation(body) {
  if (typeof body === 'string') {
    if (body.length > 4096) return null;
    try { body = JSON.parse(body); } catch { return null; }
  }
  const { license_key, edition, platform, device_id } = body || {};
  const canonicalEdition = LEGACY_EDITIONS.get(edition) || edition;
  if (typeof license_key !== 'string' || typeof device_id !== 'string' ||
      !EDITIONS.has(canonicalEdition) || !PLATFORMS.has(platform)) return null;
  const key = license_key.trim();
  const device = device_id.trim();
  if (!/^[\x20-\x7e]{1,128}$/.test(key) || device.length < 8 || device.length > 128) return null;
  return { key, edition: canonicalEdition, requestedEdition: edition, platform, device };
}

function createHandler({ env = process.env, fetchImpl = fetch } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const fail = (status, error) => res.status(status).json({ ok: false, error });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return fail(405, 'method_not_allowed');
    }
    const activation = parseActivation(req.body);
    if (!activation) return fail(400, 'invalid');
    const { key, edition, requestedEdition, platform, device } = activation;

    const product = (env.POCKET_BOT_GUMROAD_PRODUCT_ID ?? DEFAULT_PRODUCT_ID).trim();
    const db = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
    const dbKey = env.SUPABASE_KEY?.trim();
    if (!product || !db || !dbKey) return fail(503, 'not_configured');

    try {
      const gumroad = await fetchImpl(VERIFY_URL, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ product_id: product, license_key: key, increment_uses_count: 'false' }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!gumroad.ok && ![400, 404].includes(gumroad.status)) return fail(502, 'offline');
      const verification = await gumroad.json();
      if (verification?.success === false) return fail(400, 'invalid');
      if (!gumroad.ok || verification?.success !== true ||
          !verification.purchase || typeof verification.purchase !== 'object' ||
          Array.isArray(verification.purchase)) return fail(502, 'offline');
      const { refunded, chargebacked, disputed } = verification.purchase;
      if (refunded || chargebacked || disputed) return fail(403, 'refunded');

      const response = await fetchImpl(`${db}/rest/v1/rpc/claim_pocket_bot_device`, {
        method: 'POST',
        headers: { apikey: dbKey, Authorization: `Bearer ${dbKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_license_key_hash: hash(key.toLowerCase()),
          p_edition: requestedEdition,
          p_platform: platform,
          p_device_id_hash: hash(device),
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return fail(502, 'offline');
      const rows = await response.json();
      const claim = Array.isArray(rows) && rows.length === 1 && rows[0];
      if (claim?.claimed === false) {
        return res.status(409).json({
          ok: false, error: 'device_limit', platform,
          message: `This license key is already activated on another ${PLATFORMS.get(platform)} device. Each key includes 1 Windows, 1 Mac, 1 Android, and 1 iPhone slot.`,
        });
      }
      if (claim?.claimed !== true || typeof claim.first_activated_at !== 'string' ||
          typeof claim.last_seen_at !== 'string' || !Number.isInteger(claim.copy_number) ||
          claim.copy_number < 1) return fail(502, 'offline');
      const copy_number = claim.copy_number;
      const legacy = requestedEdition !== edition;
      return res.status(200).json({
        ok: true, edition, platform, first_activated_at: claim.first_activated_at, last_seen_at: claim.last_seen_at,
        copy_number,
        ...(legacy ? {} : { edition_stamp: `${EDITIONS.get(edition)} · #${String(copy_number).padStart(4, '0')}` }),
      });
    } catch {
      return fail(502, 'offline');
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
