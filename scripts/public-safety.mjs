import { readFile, readdir, lstat } from 'node:fs/promises';
import { resolve, relative, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

// The public package contains only these reviewed classic modules and media.
// A new resource must be deliberately added here before it can be distributed.
export const PUBLIC_FILES = Object.freeze([
  'index.html', 'manifest.webmanifest', 'sw.js',
  ...[
    'ai-client.js', 'ai-memory.js', 'ai-motion.js', 'ai-speed.js', 'ai-worker.js', 'ai.js',
    'alignment.js', 'app.js', 'background-music.js', 'board.js', 'detents.js', 'engine.js',
    'feedback.js', 'flow.js', 'game-sets.js', 'geometry.js', 'gesture.js', 'magnet.js',
    'miroir50-positions.js', 'motion.js', 'openings.js', 'opponent-progress.js', 'passage-feedback.js',
    'player-roster.js', 'players.js', 'result-sound.js', 'rotation-guide.js', 'rules-model-3d.js',
    'rules-preview.js', 'series.js', 'share.js', 'simulation-client.js', 'simulation-worker.js',
    'simulation.js', 'sound.js', 'starting-position.js', 'starting-tokens.js', 'statistics.js',
    'storage.js', 'styles.css', 'tokens.js', 'viewport-lock.js', 'wheel-hit.js', 'wheel-rule.js',
  ].map(name => `src/${name}`),
  ...['icon-192.png', 'icon-512.png', 'icon.svg', 'maskable-512.png'].map(name => `icons/${name}`),
  ...[
    'LICENSE-casino.txt', 'LICENSE-interface.txt', 'LICENSE-original-sounds.txt', 'defeat.wav',
    'drop.wav', 'no-moves-left.mp3', 'safe-tick.wav', 'slide.wav', 'victory-jingle.mp3', 'victory.wav', 'wheel.wav',
    'music/five-wheel-motif-6m00s.mp3', 'music/five-wheel-motif-6m01s.mp3',
    'music/five-wheel-motif-6m02s.mp3', 'music/five-wheel-motif-6m03s.mp3',
    'music/five-wheel-motif-6m05s.mp3', 'music/five-wheel-motif-6m32s.mp3', 'music/two-player-victory.mp3',
  ].map(name => `assets/audio/${name}`),
  'assets/branding/home-emblem.svg', 'assets/share/cascado-qr.png', 'assets/share/cascado-qr.svg',
]);
const APPROVED = new Set(PUBLIC_FILES);
const CLASSIC_EXPORTS = Object.freeze({
  'src/engine.js': ['createGame', 'upgradeGameGeometry', 'allowedWheels', 'getView', 'adjudicateExitBatch', 'rotate', 'endTurn'],
  'src/ai.js': ['AI_LEVELS', 'chooseAIMove'],
  'src/ai-client.js': ['createAIClient'],
});

export function assertApprovedPublicPaths(paths) {
  const unexpected = paths.filter(path => !APPROVED.has(path));
  if (unexpected.length) throw new Error(`Ressources non approuvées dans le paquet public : ${unexpected.join(', ')}`);
}

async function filesIn(directory, root) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = resolve(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Lien symbolique interdit dans le paquet public : ${relative(root, target)}`);
    if (entry.isDirectory()) files.push(...await filesIn(target, root));
    else files.push(relative(root, target).split('\\').join('/'));
  }
  return files;
}

export async function assertPublicPackage(directory = process.cwd()) {
  const root = resolve(directory);
  const actual = ['index.html', 'manifest.webmanifest', 'sw.js'];
  for (const path of actual) {
    const entry = await lstat(resolve(root, path));
    if (!entry.isFile() || entry.isSymbolicLink()) throw new Error(`Fichier public invalide : ${path}`);
  }
  for (const child of ['src', 'icons', 'assets']) actual.push(...await filesIn(resolve(root, child), root));
  assertApprovedPublicPaths(actual);
  const present = new Set(actual);
  const missing = PUBLIC_FILES.filter(path => !present.has(path));
  if (missing.length) throw new Error(`Ressources publiques manquantes : ${missing.join(', ')}`);
  for (const [path, expected] of Object.entries(CLASSIC_EXPORTS)) {
    const content = await readFile(resolve(root, path), 'utf8');
    const declarations = [...content.matchAll(/^\s*export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm)]
      .map(match => match[1]).sort();
    const statements = [...content.matchAll(/^\s*export\b/gm)];
    if (statements.length !== declarations.length || JSON.stringify(declarations) !== JSON.stringify([...expected].sort())) {
      throw new Error(`L’API publique classique a changé : ${path}`);
    }
  }
  // Every static module dependency must stay inside the reviewed package.
  for (const path of actual.filter(path => path.endsWith('.js'))) {
    const content = await readFile(resolve(root, path), 'utf8');
    for (const [, specifier] of content.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*)['"]([^'"]+)['"]/g)) {
      const dependency = relative(root, resolve(root, dirname(path), specifier)).split('\\').join('/');
      if (!specifier.startsWith('.') || !APPROVED.has(dependency)) {
        throw new Error(`Import non approuvé dans ${path} : ${specifier}`);
      }
    }
  }
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await assertPublicPackage();
  console.log('Périmètre public classique validé.');
}
