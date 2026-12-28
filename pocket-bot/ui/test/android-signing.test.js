const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, relative, resolve } = require('node:path');
const test = require('node:test');

const cwd = resolve(__dirname, '../..');
const signing = {
  POCKET_BOT_ANDROID_KEYSTORE_PATH: '',
  POCKET_BOT_ANDROID_KEYSTORE_PASS: 'fixture store password',
  POCKET_BOT_ANDROID_KEY_ALIAS: 'fixture alias',
  POCKET_BOT_ANDROID_KEY_PASS: 'fixture key password',
};

function dryRun(overrides) {
  const env = { ...process.env };
  for (const name of Object.keys(signing)) delete env[name];
  const result = spawnSync(process.execPath, ['scripts/build-edition.mjs', '--platform', 'android', '--dry-run'], {
    cwd, env: { ...env, ...overrides }, encoding: 'utf8',
  });
  assert.ifError(result.error);
  assert.ok(!result.output.join('').includes(signing.POCKET_BOT_ANDROID_KEYSTORE_PASS));
  assert.ok(!result.output.join('').includes(signing.POCKET_BOT_ANDROID_KEY_PASS));
  return result;
}

test('Android selects release signing when all four settings and the keystore are present', t => {
  const temp = mkdtempSync(join(tmpdir(), 'pocket-android-signing-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const keystore = join(temp, 'test key.jks');
  writeFileSync(keystore, '');
  const result = dryRun({ ...signing, POCKET_BOT_ANDROID_KEYSTORE_PATH: relative(cwd, keystore) });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Android signing: release$/m);
});

test('Android selects local debug signing only when all signing settings are unset', () => {
  const result = dryRun();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Android signing: debug \(local development only\)$/m);
});

test('Android rejects incomplete signing settings, including empty settings', () => {
  for (const env of [{ POCKET_BOT_ANDROID_KEY_ALIAS: signing.POCKET_BOT_ANDROID_KEY_ALIAS }, { POCKET_BOT_ANDROID_KEY_ALIAS: '' }]) {
    const result = dryRun(env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set all four Android release signing variables\. Missing: POCKET_BOT_ANDROID_KEYSTORE_PATH/);
    assert.equal(result.stdout, '');
  }
});

test('Android rejects a missing keystore or a directory instead of a keystore file', t => {
  const temp = mkdtempSync(join(tmpdir(), 'pocket-android-signing-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  for (const keystore of [join(temp, 'missing.jks'), temp]) {
    const result = dryRun({ ...signing, POCKET_BOT_ANDROID_KEYSTORE_PATH: keystore });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /POCKET_BOT_ANDROID_KEYSTORE_PATH must point to an existing keystore file/);
    assert.equal(result.stdout, '');
  }
});
