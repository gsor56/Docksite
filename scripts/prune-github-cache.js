import { spawnSync } from 'node:child_process';
import { lstatSync, readdirSync, realpathSync, unlinkSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const storage = join(root, 'storage');
const publicRepository = 'https://github.com/gsor56/Docksite.git';
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif']);
const oldEnough = Date.now() - 7 * 24 * 60 * 60 * 1000;
const apply = process.argv.includes('--apply');

function git(...args) {
  const result = spawnSync('git', args, {
    cwd: root,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return result.status === 0 ? result.stdout : '';
}

function inside(directory, path) {
  const name = relative(directory, path);
  return name && !isAbsolute(name) && name !== '..' && !/^\.\.[\\/]/.test(name);
}

function publicBlobs() {
  const ref = git('ls-remote', '--refs', publicRepository, 'refs/heads/main').match(
    /^([a-f0-9]{40,64})\s+refs\/heads\/main\s*$/,
  )?.[1];
  if (!ref) return null;
  const tree = git('ls-tree', '-r', '-z', '-l', ref);
  if (!tree) return null;
  const blobs = new Map();
  for (const line of tree.split('\0')) {
    const blob = line.match(/^100[67][0-7]{2} blob ([a-f0-9]+)\s+(\d+)\t/);
    if (!blob) continue;
    const [, hash, size] = blob;
    if (!blobs.has(Number(size))) blobs.set(Number(size), new Set());
    blobs.get(Number(size)).add(hash);
  }
  return blobs;
}

function* cacheFiles(directory, imagesOnly) {
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory() && realpathSync(path) === path) yield* cacheFiles(path, imagesOnly);
    if (!item.isFile()) continue;
    const extension = extname(item.name).toLowerCase();
    if (imagesOnly && !imageExtensions.has(extension)) continue;
    if (
      /^(?:\.env(?:\.|$)|\.git|\.netrc|id_rsa|id_ed25519)/i.test(item.name) ||
      /\.(?:sqlite[^.]*|db(?:-.*)?|pem|key|p12|pfx|log|bak|dump)$/i.test(item.name)
    )
      continue;
    yield path;
  }
}

function prune() {
  const publicFiles = publicBlobs();
  if (!publicFiles) {
    console.log(
      'GitHub main could not be verified against the local Git objects. Cache cleanup skipped.',
    );
    return;
  }
  let eligible = 0;
  let removed = 0;
  for (const [name, imagesOnly] of [
    ['github-cache', false],
    ['design-check', true],
  ]) {
    const directory = resolve(storage, name);
    const stat = lstatSync(directory, { throwIfNoEntry: false });
    if (!inside(root, directory) || !stat?.isDirectory() || realpathSync(directory) !== directory)
      continue;
    for (const path of cacheFiles(directory, imagesOnly)) {
      const actual = realpathSync(path);
      if (!inside(directory, actual) || actual !== path) continue;
      const before = lstatSync(actual);
      const hashes = publicFiles.get(before.size);
      if (
        !before.isFile() ||
        before.mtimeMs >= oldEnough ||
        !hashes?.has(git('hash-object', '--no-filters', '--', actual).trim())
      )
        continue;
      eligible++;
      if (!apply) continue;
      const current = lstatSync(actual, { throwIfNoEntry: false });
      if (
        current?.isFile() &&
        current.ino === before.ino &&
        current.size === before.size &&
        current.mtimeMs === before.mtimeMs &&
        realpathSync(actual) === path
      ) {
        unlinkSync(actual);
        removed++;
      }
    }
  }
  console.log(
    `${eligible} obsolete cache files verified on GitHub main. ${removed} local files removed.`,
  );
}

prune();
