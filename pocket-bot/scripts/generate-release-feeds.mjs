import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const EDITIONS = Object.freeze(['carlos', 'arnold', 'alan']);
const { bundle: { android: { minSdkVersion } } } = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));

const PLACEHOLDER = 'REPLACE_WITH_POCKET_BOT_TAURI_PUBLIC_KEY';
const SEMVER = /^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const MAX_U64 = 18446744073709551615n;

function parseVersion(value) {
  const match = typeof value === 'string' && value.match(SEMVER);
  if (!match || match[0] !== value) throw new Error('Invalid SemVer version');
  const core = match.slice(1, 4).map(BigInt);
  const prerelease = match[4]?.split('.') ?? [];
  if (core.some(part => part > MAX_U64) || prerelease.some(part => /^0[0-9]+$/.test(part))) {
    throw new Error('Invalid SemVer version');
  }
  return { core, prerelease };
}

function compare(a, b) {
  return a === b ? 0 : a < b ? -1 : 1;
}

export function compareSemver(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (const [i, part] of left.core.entries()) {
    const order = compare(part, right.core[i]);
    if (order) return order;
  }
  if (!left.prerelease.length || !right.prerelease.length) {
    return compare(!left.prerelease.length, !right.prerelease.length);
  }
  for (const [i, part] of left.prerelease.entries()) {
    const other = right.prerelease[i];
    if (other === undefined) return 1;
    const numeric = /^[0-9]+$/.test(part);
    const otherNumeric = /^[0-9]+$/.test(other);
    const order = numeric !== otherNumeric ? compare(!numeric, !otherNumeric)
      : numeric ? compare(part.length, other.length) || compare(part, other) : compare(part, other);
    if (order) return order;
  }
  return compare(left.prerelease.length, right.prerelease.length);
}

export function isNewerVersion(current, candidate) {
  try {
    return compareSemver(candidate, current) > 0;
  } catch {
    return false;
  }
}

function editionVersion(edition, version) {
  if (!EDITIONS.includes(edition)) throw new Error(`Unknown Pocket Bot edition: ${edition}`);
  parseVersion(version);
}

function isHttps(value) {
  return typeof value === 'string' && /^https:\/\//i.test(value) && URL.canParse(value)
    && new URL(value).protocol === 'https:';
}

export function buildEditionManifest({ edition, version, notes = null, pubDate = null, platforms }) {
  editionVersion(edition, version);
  if (!platforms || typeof platforms !== 'object' || Array.isArray(platforms) || !Object.keys(platforms).length) {
    throw new Error('At least one updater platform is required');
  }
  for (const [platform, artifact] of Object.entries(platforms)) {
    if (!isHttps(artifact?.url)) throw new Error(`An HTTPS URL is required for ${platform}`);
    if (typeof artifact.signature !== 'string' || !artifact.signature.trim()) {
      throw new Error(`An updater signature is required for ${platform}`);
    }
  }
  return { edition, version, notes, pub_date: pubDate, platforms };
}

export function buildAndroidVersionFeed({
  edition, version, notes = null, pubDate = null, apkUrl = null, sha256 = null, minSdk = null,
}) {
  editionVersion(edition, version);
  if (apkUrl !== null && !isHttps(apkUrl)) throw new Error('An HTTPS APK URL is required');
  return { edition, version, notes, pub_date: pubDate, platform: 'android-arm64', apk_url: apkUrl, sha256, min_sdk: minSdk };
}

export function validateUpdaterConfigs(repoRoot) {
  const read = (...parts) => JSON.parse(readFileSync(join(repoRoot, 'pocket-bot', ...parts), 'utf8'));
  const base = read('src-tauri', 'tauri.conf.json');
  const updater = base.plugins?.updater;
  if (base.bundle?.createUpdaterArtifacts !== true || updater?.requireSignedVersion !== true) {
    throw new Error('The base config must create updater artifacts and require signed versions');
  }
  const identifiers = new Set();
  for (const edition of EDITIONS) {
    const config = read('editions', edition, 'tauri.edition.conf.json');
    const override = config.plugins?.updater;
    const expected = `https://www.likepolling.com/releases/pocket-bot/${edition}/latest.json`;
    if (!Array.isArray(override?.endpoints) || override.endpoints.length !== 1 || override.endpoints[0] !== expected) {
      throw new Error(`Invalid updater endpoint for ${edition}; expected ${expected}`);
    }
    if (('createUpdaterArtifacts' in (config.bundle ?? {}) && config.bundle.createUpdaterArtifacts !== true)
      || ('requireSignedVersion' in override && override.requireSignedVersion !== true)
      || ('pubkey' in override && override.pubkey !== updater.pubkey)) {
      throw new Error(`Invalid signing override for ${edition}`);
    }
    if (typeof config.identifier !== 'string' || !config.identifier.trim() || identifiers.has(config.identifier)) {
      throw new Error(`Missing or duplicate bundle identifier for ${edition}`);
    }
    identifiers.add(config.identifier);
  }
  const pubkey = typeof updater.pubkey === 'string' ? updater.pubkey.trim() : '';
  const pubkeyPlaceholder = pubkey === PLACEHOLDER;
  return { editions: [...EDITIONS], pubkeyConfigured: Boolean(pubkey) && !pubkeyPlaceholder, pubkeyPlaceholder };
}

function main() {
  const { values } = parseArgs({ options: {
    version: { type: 'string' },
    tag: { type: 'string' },
    repo: { type: 'string' },
    'artifacts-dir': { type: 'string' },
    'out-dir': { type: 'string' },
    notes: { type: 'string' },
    'pub-date': { type: 'string' },
    'android-apk-url-template': { type: 'string' },
    'android-only': { type: 'boolean' },
  } });
  const { version, tag, repo, notes, 'pub-date': pubDate = new Date().toISOString() } = values;
  parseVersion(version);
  if (!repo || !/^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !tag || !values['artifacts-dir'] || !values['out-dir']) {
    throw new Error('Provide --tag, --repo (owner/name), --artifacts-dir and --out-dir');
  }
  const files = new Map();
  for (const entry of readdirSync(values['artifacts-dir'], { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/^pocket-bot-.*\.(?:(?:exe|app\.tar\.gz)(?:\.sig)?|apk)$/.test(entry.name)) continue;
    if (files.has(entry.name)) throw new Error(`Duplicate release asset: ${entry.name}`);
    files.set(entry.name, join(entry.parentPath, entry.name));
  }
  const assetRoot = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/`;
  function artifact(name) {
    if (!files.has(name) || !files.has(`${name}.sig`)) throw new Error(`Missing updater bundle or signature: ${name}`);
    return { url: assetRoot + encodeURIComponent(name), signature: readFileSync(files.get(`${name}.sig`), 'utf8').trim() };
  }
  function desktopManifest(edition, prefix) {
    const platforms = { 'windows-x86_64-nsis': artifact(`${prefix}-windows-x86_64-nsis.exe`) };
    const universal = `${prefix}-darwin-universal.app.tar.gz`;
    if (files.has(universal)) {
      platforms['darwin-aarch64-app'] = platforms['darwin-x86_64-app'] = artifact(universal);
    } else {
      for (const arch of ['aarch64', 'x86_64']) {
        const name = `${prefix}-darwin-${arch}.app.tar.gz`;
        if (files.has(name)) platforms[`darwin-${arch}-app`] = artifact(name);
      }
      if (Object.keys(platforms).length === 1) throw new Error(`Missing macOS updater bundle: ${prefix}`);
    }
    return buildEditionManifest({ edition, version, notes, pubDate, platforms });
  }
  const feeds = EDITIONS.map(edition => {
    const prefix = `pocket-bot-${edition}`;
    const manifest = values['android-only'] ? null : desktopManifest(edition, prefix);
    const apk = `${prefix}-android.apk`;
    const apkPath = files.get(apk);
    const apkUrl = apkPath ? assetRoot + apk : values['android-apk-url-template']
      ?.replaceAll('{edition}', edition).replaceAll('{version}', version).replaceAll('{tag}', tag);
    const sha256 = apkPath ? createHash('sha256').update(readFileSync(apkPath)).digest('hex') : null;
    const android = buildAndroidVersionFeed({ edition, version, notes, pubDate, apkUrl, sha256, minSdk: apkPath ? minSdkVersion : null });
    return { edition, prefix, manifest, android };
  });
  const output = values['out-dir'];
  for (const { edition, prefix, manifest, android } of feeds) {
    mkdirSync(join(output, edition), { recursive: true });
    const androidJson = JSON.stringify(android, null, 2) + '\n';
    if (manifest) {
      const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
      writeFileSync(join(output, `${prefix}-latest.json`), manifestJson);
      writeFileSync(join(output, edition, 'latest.json'), manifestJson);
    }
    writeFileSync(join(output, `${prefix}-android-version.json`), androidJson);
    writeFileSync(join(output, edition, 'version.json'), androidJson);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
