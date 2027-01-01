'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');

const repoRoot = path.resolve(__dirname, '../../..');
const script = path.join(repoRoot, 'pocket-bot/scripts/generate-release-feeds.mjs');
const feeds = import('../../scripts/generate-release-feeds.mjs');
const editions = ['carlos', 'arnold', 'alan'];
const version = '0.2.0';
const tag = 'pocket-bot-v0.2.0';
const notes = 'A fix\nfor everyone.';
const pubDate = '2026-01-02T03:04:05.000Z';
const platforms = {
  'windows-x86_64-nsis': { url: 'https://example.com/windows.exe', signature: 'win-signature' },
  'darwin-aarch64-app': { url: 'https://example.com/mac.app.tar.gz', signature: 'mac-signature' },
};

test('desktop manifests validate the edition, version, and every platform', async () => {
  const { buildEditionManifest } = await feeds;
  for (const edition of editions) {
    assert.deepEqual(buildEditionManifest({ edition, version, notes, pubDate, platforms }), {
      edition, version, notes, pub_date: pubDate, platforms,
    });
  }
  const valid = { edition: 'carlos', version, platforms };
  assert.throws(() => buildEditionManifest({ ...valid, edition: 'unknown' }), /unknown.*edition/i);
  assert.throws(() => buildEditionManifest({ ...valid, version: '1.02.3' }), /invalid semver/i);
  assert.throws(() => buildEditionManifest({ ...valid, platforms: {} }), /at least one/i);
  for (const url of ['http://example.com/setup.exe', 'https://', '/setup.exe']) {
    const windows = { ...platforms['windows-x86_64-nsis'], url };
    assert.throws(() => buildEditionManifest({ ...valid, platforms: { ...platforms, 'windows-x86_64-nsis': windows } }), /HTTPS URL/);
  }
  for (const signature of [undefined, '', ' ']) {
    const mac = { ...platforms['darwin-aarch64-app'], signature };
    assert.throws(() => buildEditionManifest({ ...valid, platforms: { ...platforms, 'darwin-aarch64-app': mac } }), /signature required|signature is required/i);
  }
});

test('Android hooks support all editions with or without a direct APK', async () => {
  const { buildAndroidVersionFeed } = await feeds;
  for (const edition of editions) {
    const common = { edition, version, notes, pubDate };
    const expected = { edition, version, notes, pub_date: pubDate, platform: 'android-arm64' };
    const apkUrl = `https://example.com/${edition}.apk`;
    const sha256 = 'a'.repeat(64);
    assert.deepEqual(buildAndroidVersionFeed(common), { ...expected, apk_url: null, sha256: null, min_sdk: null });
    assert.deepEqual(buildAndroidVersionFeed({ ...common, apkUrl, sha256, minSdk: 24 }), {
      ...expected, apk_url: apkUrl, sha256, min_sdk: 24,
    });
    assert.throws(() => buildAndroidVersionFeed({ ...common, apkUrl: 'http://example.com/app.apk' }), /HTTPS APK URL/);
  }
  assert.throws(() => buildAndroidVersionFeed({ edition: 'all', version }), /unknown.*edition/i);
  assert.throws(() => buildAndroidVersionFeed({ edition: 'arnold', version: 'not-a-version' }), /invalid semver/i);
});

test('all real edition configs inherit signing and use distinct HTTPS endpoints and identities', async () => {
  const { EDITIONS, validateUpdaterConfigs } = await feeds;
  assert.deepEqual(EDITIONS, editions);
  assert.deepEqual(validateUpdaterConfigs(repoRoot), {
    editions, pubkeyConfigured: false, pubkeyPlaceholder: true,
  });
});

test('version comparison matches Rust SemVer precedence and rejects invalid input', async () => {
  const { compareSemver, isNewerVersion } = await feeds;
  for (const [older, newer] of [
    ['0.9.0', 'v0.10.0'],
    ['1.0.0-9', '1.0.0-10'],
    ['1.0.0-9999999999999999999999', '1.0.0-alpha'],
    ['1.0.0-alpha', '1.0.0-alpha.1'],
    ['1.0.0-beta.2', '1.0.0-beta.11'],
    ['1.0.0-rc.2', '1.0.0'],
  ]) {
    assert.equal(compareSemver(older, newer), -1);
    assert.equal(compareSemver(newer, older), 1);
    assert.ok(isNewerVersion(older, newer));
    assert.equal(isNewerVersion(newer, older), false);
  }
  assert.equal(compareSemver('v1.0.0+first', '1.0.0+other'), 0);
  assert.equal(isNewerVersion('1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('1.0.0+first', '1.0.0+other'), false);
  for (const invalid of ['foo', '1.2', ' 1.2.3', '1.2.3\n', '1.2.3-beta.01', '18446744073709551616.0.0']) {
    assert.throws(() => compareSemver(invalid, '1.2.3'), /invalid semver/i);
    assert.equal(isNewerVersion(invalid, '1.2.3'), false);
    assert.equal(isNewerVersion('1.2.3', invalid), false);
  }
});

test('CLI generates release assets and matching hosted copies for every edition', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pocket-bot-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const artifacts = path.join(dir, 'artifacts');
  const output = path.join(dir, 'feeds');
  const releaseRepo = 'lucaspaiva-glitch/likepolling';
  const assetRoot = `https://github.com/${releaseRepo}/releases/download/${tag}`;
  const names = edition => [`pocket-bot-${edition}-windows-x86_64-nsis.exe`, `pocket-bot-${edition}-darwin-universal.app.tar.gz`];
  for (const edition of editions) {
    const folder = path.join(artifacts, edition);
    mkdirSync(folder, { recursive: true });
    for (const name of names(edition)) {
      writeFileSync(path.join(folder, name), 'bundle contents');
      writeFileSync(path.join(folder, name + '.sig'), `sig:${name}\n`);
    }
  }
  const args = [
    script, '--version', version, '--tag', tag, '--repo', releaseRepo, '--artifacts-dir', artifacts,
    '--out-dir', output, '--notes', notes, '--pub-date', pubDate,
    '--android-apk-url-template', 'https://example.com/{tag}/{edition}-{version}.apk',
  ];
  const run = () => spawnSync(process.execPath, args, { encoding: 'utf8' });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  for (const edition of editions) {
    const [win, mac] = names(edition);
    const manifest = readFileSync(path.join(output, edition, 'latest.json'), 'utf8');
    const android = readFileSync(path.join(output, edition, 'version.json'), 'utf8');
    assert.equal(manifest, readFileSync(path.join(output, `pocket-bot-${edition}-latest.json`), 'utf8'));
    assert.equal(android, readFileSync(path.join(output, `pocket-bot-${edition}-android-version.json`), 'utf8'));
    const upload = name => ({ url: `${assetRoot}/${name}`, signature: `sig:${name}` });
    assert.deepEqual(JSON.parse(manifest), {
      edition, version, notes, pub_date: pubDate,
      platforms: {
        'windows-x86_64-nsis': upload(win),
        'darwin-aarch64-app': upload(mac),
        'darwin-x86_64-app': upload(mac),
      },
    });
    assert.deepEqual(JSON.parse(android), {
      edition, version, notes, pub_date: pubDate, platform: 'android-arm64',
      apk_url: `https://example.com/${tag}/${edition}-${version}.apk`, sha256: null, min_sdk: null,
    });
  }
  const apk = 'pocket-bot-alan-android.apk';
  writeFileSync(path.join(artifacts, 'alan', apk), 'apk fixture');
  const updated = run();
  assert.equal(updated.status, 0, updated.stderr);
  assert.deepEqual(JSON.parse(readFileSync(path.join(output, 'alan', 'version.json'), 'utf8')), {
    edition: 'alan', version, notes, pub_date: pubDate, platform: 'android-arm64',
    apk_url: `${assetRoot}/${apk}`, sha256: createHash('sha256').update('apk fixture').digest('hex'), min_sdk: 26,
  });
  rmSync(path.join(artifacts, 'carlos', names('carlos')[0] + '.sig'));
  const failed = run();
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stderr, /missing updater bundle or signature: pocket-bot-carlos/i);
});

test('release workflow exports the brain, signs versioned feeds, and publishes only on explicit dispatch', () => {
  const workflow = readFileSync(path.join(repoRoot, '.github/workflows/pocket-bot-release.yml'), 'utf8');
  assert.match(workflow, /^  workflow_dispatch:\s*$/m);
  assert.match(workflow, /^  push:\s*\n    tags: \['pocket-bot-v\*'\]/m);
  assert.match(workflow, /^        edition: \[carlos, arnold, alan\]/m);
  assert.match(workflow, /^        os: \[windows-latest, macos-latest\]/m);
  assert.match(workflow, /if: runner\.os == 'Windows'\n\s+shell: pwsh\n\s+run: \|\n\s+\$perl = 'C:\\Strawberry\\perl\\bin\\perl\.exe'[\s\S]*?& \$perl -MLocale::Maketext::Simple -e 1[\s\S]*?Add-Content -Path \$env:GITHUB_ENV -Value "OPENSSL_SRC_PERL=\$perl"/);
  assert.match(workflow, /mkdir -p pocket-bot\/src-tauri\/resources\s*\n\s*npm run export:brain/);
  assert.ok(workflow.includes("TAURI_SIGNING_PRIVATE_KEY: ${{ needs.prepare-brain.outputs.signed_updater == 'true' && secrets.TAURI_SIGNING_PRIVATE_KEY || '' }}"));
  assert.match(workflow, /::error::Pocket Bot offline brain export requires.*SUPABASE_ACCESS_TOKEN.*SUPABASE_URL.*SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(workflow, /cargo tauri signer sign --app-version/);
  assert.match(workflow, /draft:\s*\n[^\n]+\n\s*type: boolean\s*\n\s*default: true/);
  assert.ok(workflow.includes("github.event_name != 'workflow_dispatch' || inputs.draft"));
  assert.match(workflow, /gh release create[^]*?--draft/);
  assert.match(workflow, /if \[\[ "\$DRAFT" == false \]\]; then[^]*?gh release edit "\$TAG" --draft=false/);
  assert.match(workflow, /gh api "repos\/\$GITHUB_REPOSITORY\/releases\/latest"/);
  assert.match(workflow, /isNewerVersion\(tag\.slice\(prefix\.length\), version\)/);
  assert.match(workflow, /gh release edit "\$TAG" --draft=false --latest="\$latest"/);
  assert.ok(workflow.includes('gh release view "$TAG" --json isDraft,assets'));
  assert.match(workflow, /gh release upload[^]*?gh release delete-asset "\$TAG" "\$name" --yes[^]*?gh release edit "\$TAG" --draft=false/);
});

test('artifact-only builds installers without release signing or release creation', () => {
  const workflow = readFileSync(path.join(repoRoot, '.github/workflows/pocket-bot-release.yml'), 'utf8');
  assert.match(workflow, /artifact_only:\s*\n[^\n]+\n\s*type: boolean\s*\n\s*default: false/);
  assert.ok(workflow.includes('always() && !cancelled() && inputs.artifact_only != true'));
  assert.match(workflow, /ARTIFACT_ONLY !== 'true' &&\s+process.env.HAS_TAURI_PRIVATE_KEY === 'true' &&\s+\(pubkeyConfigured/);
  assert.match(workflow, /config\.bundle\.createUpdaterArtifacts = process\.env\.SIGNED_UPDATER === 'true'/);
  assert.match(workflow, /signing\+=\(--no-sign\)/);
  assert.ok(workflow.includes('if [[ "$SIGNED_UPDATER" == true ]]; then\n              copy_asset "$prefix-windows-x86_64-nsis.exe.sig"'));
  assert.ok(workflow.includes('if [[ "$SIGNED_UPDATER" == true ]]; then\n              copy_asset "$prefix-darwin-universal.app.tar.gz"'));
  assert.match(workflow, /build-android:[\s\S]*?edition: \[carlos, arnold, alan\]/);
  assert.match(workflow, /targets: aarch64-linux-android/);
  assert.match(workflow, /build-edition\.mjs --edition "\$EDITION" --platform android/);
  assert.ok(workflow.includes('if [[ "$ARTIFACT_ONLY" == true ]]; then\n            unset POCKET_BOT_ANDROID_KEYSTORE_PASS'));
  assert.ok(workflow.includes('if [[ -z "$POCKET_BOT_ANDROID_KEYSTORE_BASE64" ]]; then'));
});

test('desktop releases do not require optional Android artifacts', () => {
  const workflow = readFileSync(path.join(repoRoot, '.github/workflows/pocket-bot-release.yml'), 'utf8');
  assert.match(workflow, /include_android:\s*\n[^\n]+\n\s*type: boolean\s*\n\s*default: false/);
  assert.match(workflow, /^  build-android:\n    if: \$\{\{ inputs\.include_android == true \}\}/m);
  assert.ok(workflow.includes("&& needs.prepare-brain.result == 'success'"));
  assert.ok(workflow.includes("&& needs.build-desktop.result == 'success'"));
  assert.ok(workflow.includes("&& (needs.build-android.result == 'success' || needs.build-android.result == 'skipped') }}\n    needs: [prepare-brain, build-desktop, build-android]"));
});

test('unsigned releases generate Android feeds without any desktop updater assets', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pocket-bot-unsigned-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const artifacts = path.join(dir, 'artifacts');
  const output = path.join(dir, 'feeds');
  mkdirSync(artifacts);
  const apk = 'pocket-bot-alan-android.apk';
  writeFileSync(path.join(artifacts, apk), 'apk fixture');
  const result = spawnSync(process.execPath, [
    script, '--android-only', '--version', version, '--tag', tag,
    '--repo', 'lucaspaiva-glitch/likepolling', '--artifacts-dir', artifacts, '--out-dir', output,
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  for (const edition of editions) {
    assert.equal(existsSync(path.join(output, `pocket-bot-${edition}-latest.json`)), false);
    assert.equal(existsSync(path.join(output, edition, 'latest.json')), false);
    const feed = JSON.parse(readFileSync(path.join(output, `pocket-bot-${edition}-android-version.json`), 'utf8'));
    assert.equal(feed.apk_url, edition === 'alan' ? `https://github.com/lucaspaiva-glitch/likepolling/releases/download/${tag}/${apk}` : null);
    assert.equal(feed.sha256, edition === 'alan' ? createHash('sha256').update('apk fixture').digest('hex') : null);
  }
});

test('download redirects match the workflow buyer filenames and leave updater names separate', () => {
  const workflow = readFileSync(path.join(repoRoot, '.github/workflows/pocket-bot-release.yml'), 'utf8');
  const { redirects } = JSON.parse(readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const root = 'https://github.com/lucaspaiva-glitch/likepolling/releases/latest/download/';
  assert.ok(workflow.includes('cp "release-assets/$prefix-windows-x86_64-nsis.exe" "release-assets/$buyer_name-Setup.exe"'));
  assert.ok(workflow.includes('cp "release-assets/$prefix-darwin-universal.dmg" "release-assets/$buyer_name.dmg"'));
  assert.ok(workflow.includes('apk="pocket-bot-$EDITION-android.apk"'));
  assert.ok(workflow.includes('cp "release-assets/$apk" "release-assets/$buyer_name.apk"'));
  for (const edition of editions) {
    const buyerName = edition[0].toUpperCase() + edition.slice(1);
    for (const [platform, filename] of [
      ['windows', `${buyerName}-Setup.exe`],
      ['mac', `${buyerName}.dmg`],
    ]) {
      const source = `/releases/pocket-bot/${edition}/${platform}`;
      assert.deepEqual(redirects.filter(rule => rule.source === source), [{ source, destination: root + filename, permanent: false }]);
    }
    const source = `/releases/pocket-bot/${edition}/android`;
    assert.deepEqual(redirects.filter(rule => rule.source === source), [{ source, destination: `/pocket-bot/go?edition=${edition}`, permanent: false }]);
  }
  assert.equal(redirects.some(rule => rule.source === '/releases/pocket-bot/unknown/windows'), false);
});
