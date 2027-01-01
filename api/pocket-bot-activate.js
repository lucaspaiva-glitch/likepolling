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
const editionName = edition => edition[0].toUpperCase() + edition.slice(1);

function detectPurchasedEdition(purchase) {
  const matches = value => {
    const fields = typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(matches)
      : value && typeof value === 'object' ? Object.values(value).flatMap(matches) : [];
    return fields.flatMap(field => (field.toLowerCase().match(/\b(?:carlos|arnold|alan|lucas|walt)\b/g) || [])
      .map(name => LEGACY_EDITIONS.get(name) || name));
  };
  const variants = new Set([...matches(purchase.variants), ...matches(purchase.variant)]);
  const editions = variants.size ? variants : new Set(matches(purchase.product_name));
  return editions.size === 1 ? [...editions][0] : null;
}

async function verifyPurchase(env, fetchImpl, key, signal = AbortSignal.timeout(5000)) {
  const product = (env.POCKET_BOT_GUMROAD_PRODUCT_ID ?? DEFAULT_PRODUCT_ID).trim();
  if (!product) return 'not_configured';
  const gumroad = await fetchImpl(VERIFY_URL, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ product_id: product, license_key: key, increment_uses_count: 'false' }).toString(),
    redirect: 'error',
    signal,
  });
  if (!gumroad.ok && ![400, 404].includes(gumroad.status)) return 'offline';
  const verification = await gumroad.json();
  if (verification?.success === false) return 'invalid';
  if (!gumroad.ok || verification?.success !== true ||
      !verification.purchase || typeof verification.purchase !== 'object' ||
      Array.isArray(verification.purchase)) return 'offline';
  const { refunded, chargebacked, disputed } = verification.purchase;
  if (refunded || chargebacked || disputed) return 'refunded';
  const edition = detectPurchasedEdition(verification.purchase);
  return edition ? { edition } : 'edition_unverified';
}

function parseActivation(body) {
  if (typeof body === 'string') {
    if (body.length > 4096) return null;
    try { body = JSON.parse(body); } catch { return null; }
  }
  const { license_key, edition, platform, device_id, verify_only } = body || {};
  const canonicalEdition = LEGACY_EDITIONS.get(edition) || edition;
  if (typeof license_key !== 'string' || typeof device_id !== 'string' ||
      !EDITIONS.has(canonicalEdition) || !PLATFORMS.has(platform)) return null;
  const key = license_key.trim();
  const device = device_id.trim();
  if (!/^[\x20-\x7e]{1,128}$/.test(key) || device.length < 8 || device.length > 128) return null;
  return { key, edition: canonicalEdition, requestedEdition: edition, platform, device, verifyOnly: verify_only === true };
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
    const { key, edition, requestedEdition, platform, device, verifyOnly } = activation;

    const db = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
    const dbKey = env.SUPABASE_KEY?.trim();
    if (!db || !dbKey) return fail(503, 'not_configured');

    try {
      const purchase = await verifyPurchase(env, fetchImpl, key);
      if (typeof purchase === 'string') {
        return fail({ not_configured: 503, offline: 502, invalid: 400 }[purchase] ?? 403, purchase);
      }
      if (purchase.edition !== edition) {
        const purchasedName = editionName(purchase.edition);
        return res.status(403).json({
          ok: false, error: 'wrong_edition', purchased_edition: purchase.edition,
          message: `This license key is for ${purchasedName}, not ${editionName(edition)}. Switch to ${purchasedName} to activate it.`,
        });
      }
      if (verifyOnly) return res.status(200).json({ok: true, edition, platform});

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
          message: `Already active on another ${PLATFORMS.get(platform)} device. Each key covers 1 Windows, 1 Mac, 1 Android, and 1 iPhone.`,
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
module.exports.verifyPurchase = verifyPurchase;
module.exports.hash = hash;
