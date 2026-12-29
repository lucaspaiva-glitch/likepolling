import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const { bundle: { android: { minSdkVersion } } } = JSON.parse(readFileSync(join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const androidAbis = {
  aarch64: ['arm64-v8a', 'aarch64-linux-android', 'aarch64-linux-android'],
  armv7: ['armeabi-v7a', 'arm-linux-androideabi', 'armv7-linux-androideabi'],
  x86_64: ['x86_64', 'x86_64-linux-android', 'x86_64-linux-android'],
};
const androidSigningVars = [
  'POCKET_BOT_ANDROID_KEYSTORE_PATH',
  'POCKET_BOT_ANDROID_KEYSTORE_PASS',
  'POCKET_BOT_ANDROID_KEY_ALIAS',
  'POCKET_BOT_ANDROID_KEY_PASS',
];

function androidReleaseSigning(env) {
  if (androidSigningVars.every(name => env[name] === undefined)) return null;
  const missing = androidSigningVars.filter(name => !env[name]);
  if (missing.length) throw new Error(`Set all four Android release signing variables. Missing: ${missing.join(', ')}`);
  const keystore = resolve(env.POCKET_BOT_ANDROID_KEYSTORE_PATH);
  if (!statSync(keystore, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('POCKET_BOT_ANDROID_KEYSTORE_PATH must point to an existing keystore file.');
  }
  return {
    args: ['--ks', keystore, '--ks-key-alias', env.POCKET_BOT_ANDROID_KEY_ALIAS,
      '--ks-pass', 'env:POCKET_BOT_ANDROID_KEYSTORE_PASS', '--key-pass', 'env:POCKET_BOT_ANDROID_KEY_PASS'],
    passwords: {
      POCKET_BOT_ANDROID_KEYSTORE_PASS: env.POCKET_BOT_ANDROID_KEYSTORE_PASS,
      POCKET_BOT_ANDROID_KEY_PASS: env.POCKET_BOT_ANDROID_KEY_PASS,
    },
  };
}

function run(command, args, env, options = {}) {
  const build = spawnSync(command, args, { cwd: root, env, stdio: 'inherit', ...options });
  if (build.error) throw build.error;
  if (build.status !== 0) throw new Error(`${command} ${args.slice(0, 2).join(' ')} failed (${build.status ?? build.signal})`);
}

function runApkSigner(args, env) {
  const windows = process.platform === 'win32';
  const signer = join(env.ANDROID_HOME, 'build-tools', '36.0.0', windows ? 'apksigner.bat' : 'apksigner');
  if (!windows) return run(signer, args, env);
  env = { ...env };
  const command = [signer, ...args].map((argument, i) => {
    if (/["\r\n]/.test(argument)) throw new Error('Invalid Windows APK signing argument.');
    const name = `POCKET_BOT_APKSIGNER_ARG_${i}`;
    env[name] = argument;
    return `"%${name}%"`;
  }).join(' ');
  run('cmd.exe', ['/d', '/v:off', '/s', '/c', `"${command}"`], env, { windowsVerbatimArguments: true });
}

function androidApkPath(edition, targets) {
  const suffix = targets.length === 1 && targets[0] !== 'aarch64' ? `-${targets[0]}` : '';
  return join(root, 'target', 'editions', edition, `pocket-bot-${edition}-android${suffix}.apk`);
}

function buildAndroid({ cli, config, edition, profile, brainAssets, target, env, releaseSigning }) {
  const ndk = env.NDK_HOME || env.ANDROID_NDK_HOME;
  if (!env.ANDROID_HOME || !ndk) throw new Error('Set ANDROID_HOME and NDK_HOME before building Android.');
  const prebuilt = join(ndk, 'toolchains', 'llvm', 'prebuilt');
  const toolchain = readdirSync(prebuilt).find(host => existsSync(join(prebuilt, host, 'sysroot')));
  if (!toolchain) throw new Error('Android NDK LLVM sysroot not found.');
  const sysroot = join(prebuilt, toolchain, 'sysroot');
  const ranlib = join(prebuilt, toolchain, 'bin', process.platform === 'win32' ? 'llvm-ranlib.exe' : 'llvm-ranlib');
  const targets = target.split(',');
  env = { ...env, NDK_HOME: ndk, ANDROID_NDK_ROOT: ndk, CMAKE_SYSTEM_VERSION: String(minSdkVersion), CMAKE_ANDROID_STL_TYPE: 'c++_shared' };
  for (const name of androidSigningVars) delete env[name];
  for (const arch of targets) {
    const [, , triple] = androidAbis[arch];
    const targetEnv = triple.replaceAll('-', '_');
    env[`BINDGEN_EXTRA_CLANG_ARGS_${targetEnv}`] ??= `--target=${triple}${minSdkVersion} --sysroot="${sysroot}"`;
    env[`RANLIB_${targetEnv}`] ??= ranlib;
  }
  const project = join(root, 'src-tauri', 'gen', 'android');
  const marker = join(project, '.pocket-bot-generated');
  if (existsSync(project)) {
    if (!existsSync(marker)) throw new Error('Move the manually generated src-tauri/gen/android aside before building an edition.');
    rmSync(project, { recursive: true });
  }
  run(cli, ['android', 'init', '--ci', '--skip-targets-install', '--config', config], env);
  writeFileSync(marker, edition);
  const app = join(project, 'app');
  const src = join(app, 'src', 'main');
  const assetDir = join(src, 'assets', 'pocket-bot');
  mkdirSync(assetDir, { recursive: true });
  cpSync(brainAssets, assetDir, { recursive: true });
  for (const arch of targets) {
    const [abi, ndkTriple] = androidAbis[arch];
    const jni = join(src, 'jniLibs', abi);
    mkdirSync(jni, { recursive: true });
    copyFileSync(join(sysroot, 'usr', 'lib', ndkTriple, 'libc++_shared.so'), join(jni, 'libc++_shared.so'));
  }
  const native = join(src, 'java', 'com', 'likepolling', 'pocketbot', 'mobile');
  mkdirSync(native, { recursive: true });
  copyFileSync(join(root, 'src-tauri', 'android', 'PocketBotPlugin.kt'), join(native, 'PocketBotPlugin.kt'));
  const manifest = join(src, 'AndroidManifest.xml');
  writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('<application',
    '<application android:allowBackup="false"'));
  const gradle = join(app, 'build.gradle.kts');
  writeFileSync(gradle, readFileSync(gradle, 'utf8')
    .replace(/compileSdk = \d+/, 'compileSdk = 36')
    .replace(/targetSdk = \d+/, 'targetSdk = 36') + (releaseSigning ? '' :
    '\nandroid {\n    buildTypes.getByName("release").signingConfig = signingConfigs.getByName("debug")\n}\n'));
  const iconOut = join(root, 'target', 'editions', edition, 'icons');
  run(cli, ['icon', join(root, 'src-tauri', profile.bundle.icon.find(icon => icon.endsWith('.png'))), '--output', iconOut], env);
  cpSync(join(iconOut, 'android'), join(src, 'res'), { recursive: true });
  run(cli, ['android', 'build', '--ci', '--apk', '--config', config, '--target', ...targets], env);
  const apkDir = join(app, 'build', 'outputs', 'apk');
  const apks = readdirSync(apkDir, { recursive: true }).filter(file => file.endsWith('.apk'));
  if (apks.length !== 1) throw new Error(`Expected one APK, found ${apks.length} in ${apkDir}`);
  const output = androidApkPath(edition, targets);
  const built = join(apkDir, apks[0]);
  if (releaseSigning) {
    runApkSigner(['sign', ...releaseSigning.args, '--out', output, built], { ...env, ...releaseSigning.passwords });
  } else {
    copyFileSync(built, output);
  }
  runApkSigner(['verify', '--print-certs', output], env);
  console.log(`${releaseSigning ? 'Release-signed APK' : 'Debug-signed APK (local development only)'}: ${output}`);
}

function main() {
  const { values } = parseArgs({
    options: {
      edition: { type: 'string' },
      prepare: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      'no-sign': { type: 'boolean' },
      target: { type: 'string' },
      bundles: { type: 'string' },
      platform: { type: 'string' },
      'android-brain': { type: 'string' },
    },
  });
  const edition = values.edition ?? process.env.POCKET_BOT_EDITION ?? 'lucas';
  if (!['lucas', 'walt', 'arnold', 'alan', 'carlos'].includes(edition)) {
    throw new Error('POCKET_BOT_EDITION must be lucas, walt, arnold, alan, or carlos.');
  }
  if (values.platform != null && !['desktop', 'android'].includes(values.platform)) {
    throw new Error('--platform must be desktop or android.');
  }
  const android = values.platform === 'android';
  if (android && (values.bundles || values['no-sign'])) throw new Error('--bundles and --no-sign are desktop options.');
  if (!android && values['android-brain']) throw new Error('--android-brain requires --platform android.');
  const target = values.target ?? 'aarch64';
  if (android && !target.split(',').every(abi => Object.hasOwn(androidAbis, abi))) throw new Error('Invalid Android target.');
  const releaseSigning = android && (values['dry-run'] || !values.prepare) ? androidReleaseSigning(process.env) : null;
  const base = join(root, 'editions', edition);
  const config = join(base, 'tauri.edition.conf.json');
  const frontend = join(root, 'target', 'editions', edition, 'ui');
  const profile = JSON.parse(readFileSync(config, 'utf8'));
  const cli = process.env.POCKET_BOT_TAURI_CLI ?? 'tauri';
  const brainAssets = join(root, 'target', 'editions', edition, 'android-assets');
  const mobileBrain = values['android-brain'] ? resolve(values['android-brain']) : join(root, 'target', 'pocket-brain-mobile.sqlite');
  for (const icon of profile.bundle.icon) {
    if (!existsSync(join(root, 'src-tauri', icon))) throw new Error(`Missing edition icon: ${icon}`);
  }
  const args = ['tauri', 'build', '--config', config];
  if (values.target) args.push('--target', values.target);
  if (values.bundles) args.push('--bundles', values.bundles);
  const brain = join(root, 'src-tauri', 'resources', 'pocket-brain.sqlite');
  if (existsSync(brain)) args.push('--config', join(root, 'src-tauri', 'tauri.brain.conf.json'));
  if (values['no-sign']) args.push('--no-sign');
  if (values['dry-run']) {
    const command = android ? [cli, 'android', 'build', '--ci', '--apk', '--config', config, '--target', ...target.split(',')] : ['cargo', ...args];
    console.log(`POCKET_BOT_EDITION=${edition} ${command[0]} ${command.slice(1).map(arg => JSON.stringify(arg)).join(' ')}`);
    console.log(`Frontend: ${frontend}`);
    if (android) {
      console.log(`Android brain: ${mobileBrain}`);
      console.log(`Android signing: ${releaseSigning ? 'release' : 'debug (local development only)'}`);
      console.log(`APK: ${androidApkPath(edition, target.split(','))}`);
    }
    return;
  }
  if (android) {
    const sqlite = readFileSync(mobileBrain);
    if (sqlite.length < 512 || sqlite.subarray(0, 16).toString() !== 'SQLite format 3\0') {
      throw new Error('Android brain must be an offline SQLite bundle.');
    }
    mkdirSync(brainAssets, { recursive: true });
    writeFileSync(join(brainAssets, 'pocket-brain.sqlite'), sqlite);
    writeFileSync(join(brainAssets, 'pocket-brain.sha256'), createHash('sha256').update(sqlite).digest('hex'));
  }
  const figures = join(frontend, 'figures');
  mkdirSync(figures, { recursive: true });
  rmSync(join(figures, `${edition}.svg`), { force: true });
  for (const asset of readdirSync(figures).filter(asset => asset.startsWith(`office-${edition}-`) && asset.endsWith('.webp'))) {
    rmSync(join(figures, asset));
  }
  for (const asset of [`${edition}.png`, `${edition}-body.webp`]) {
    copyFileSync(join(root, 'ui', 'figures', asset), join(figures, asset));
  }
  mkdirSync(join(frontend, 'rooms'), { recursive: true });
  const roomAssets = ['room-plate', 'hardware'];
  if (edition === 'lucas') roomAssets.push('film-edge');
  for (const suffix of roomAssets) {
    const asset = `${edition}-${suffix}.webp`;
    copyFileSync(join(root, 'ui', 'rooms', asset), join(frontend, 'rooms', asset));
  }
  const packs = join(root, '..', 'assets', 'pocket-bot', 'room-packs', 'v1');
  const manifest = readFileSync(join(packs, `${edition}.json`), 'utf8');
  const sounds = join(frontend, 'room-kit');
  rmSync(sounds, { recursive: true, force: true });
  mkdirSync(sounds, { recursive: true });
  for (const asset of Object.values(JSON.parse(manifest).room_sound ?? {}).filter(Boolean)) {
    if (!new RegExp(`^${edition}-[a-z0-9][a-z0-9-]{0,47}\\.wav$`).test(asset)) {
      throw new Error(`Invalid room sound: ${asset}`);
    }
    copyFileSync(join(packs, asset), join(sounds, asset));
  }
  writeFileSync(join(sounds, 'manifest.js'), `window.pocketBundledRoomPack = ${JSON.stringify(manifest)};\n`);
  for (const file of ['license.js', 'living-office.css', 'living-office.js', 'native.css', 'native.js', 'drop.js', 'drop.css', 'offline-brain.js', 'partners.js', 'room-packs.js', 'tauri-bridge.js', 'updater.js', 'issue-report.js',
    'pdf-library.js', 'pdf-worker.js', 'pdf-fonts.js', 'pdf-license.txt', 'fallback-cues.js']) {
    copyFileSync(join(root, 'ui', file), join(frontend, file));
  }
  const html = readFileSync(join(root, 'ui', 'index.html'), 'utf8')
    .replace('<script src="preview-editions.js"></script>', '<script src="room-kit/manifest.js"></script>');
  writeFileSync(join(frontend, 'index.html'), html);
  console.log(`Prepared ${profile.productName} at ${frontend}`);
  if (values.prepare) return;
  const env = { ...process.env, POCKET_BOT_EDITION: edition };
  if (android) buildAndroid({ cli, config, edition, profile, brainAssets, target, env, releaseSigning });
  else run('cargo', args, env);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
