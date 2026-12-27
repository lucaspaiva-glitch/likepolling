import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));

function main() {
  const { values } = parseArgs({
    options: {
      edition: { type: 'string' },
      prepare: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      'no-sign': { type: 'boolean' },
      target: { type: 'string' },
      bundles: { type: 'string' },
    },
  });
  const edition = values.edition ?? process.env.POCKET_BOT_EDITION ?? 'lucas';
  if (!['lucas', 'walt', 'arnold', 'alan', 'carlos'].includes(edition)) {
    throw new Error('POCKET_BOT_EDITION must be lucas, walt, arnold, alan, or carlos.');
  }
  const base = join(root, 'editions', edition);
  const config = join(base, 'tauri.edition.conf.json');
  const frontend = join(root, 'target', 'editions', edition, 'ui');
  const profile = JSON.parse(readFileSync(config, 'utf8'));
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
    console.log(`POCKET_BOT_EDITION=${edition} cargo ${args.map(arg => JSON.stringify(arg)).join(' ')}`);
    console.log(`Frontend: ${frontend}`);
    return;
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
  for (const suffix of ['room-plate', 'hardware']) {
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
  for (const file of ['license.js', 'living-office.css', 'living-office.js', 'native.css', 'native.js', 'offline-brain.js', 'partners.js', 'room-packs.js', 'tauri-bridge.js', 'updater.js']) {
    copyFileSync(join(root, 'ui', file), join(frontend, file));
  }
  const html = readFileSync(join(root, 'ui', 'index.html'), 'utf8')
    .replace('<script src="preview-editions.js"></script>', '<script src="room-kit/manifest.js"></script>');
  writeFileSync(join(frontend, 'index.html'), html);
  console.log(`Prepared ${profile.productName} at ${frontend}`);
  if (values.prepare) return;
  const build = spawnSync('cargo', args, {
    cwd: root,
    env: { ...process.env, POCKET_BOT_EDITION: edition },
    stdio: 'inherit',
  });
  if (build.error) throw build.error;
  process.exitCode = build.status ?? 1;
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
