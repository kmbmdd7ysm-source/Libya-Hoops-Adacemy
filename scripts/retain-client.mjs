// An open tab can request a lazy chunk for the first time after a deployment.
// Keep two preceding client generations under their immutable names. The
// active HTML, worker, server code and media always come from today's build.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function retainFiles(destination, output) {
  const files = [];
  for (const asset of output) {
    if (!/^assets\/[\w.-]+-[\w-]{8}\.(?:js|css)$/.test(asset.fileName)) continue;
    const target = join(destination, asset.fileName);
    const bytes = Buffer.from(asset.type === 'chunk' ? asset.code : asset.source);
    if (existsSync(target)) {
      if (!readFileSync(target).equals(bytes))
        throw new Error('Conflicting client asset: ' + asset.fileName);
    } else files.push({ target, bytes });
  }
  for (const { target, bytes } of files) writeFileSync(target, bytes, { flag: 'wx' });
  return files.length;
}

// A busy PR can have several client commits before a single production release.
// Bound the extra work to the last two merged client changes on the same lineage.
export function retainedRevisions(history, merged) {
  const revisions = new Set([...history.slice(1, 3), ...merged.slice(0, 2)]);
  revisions.delete(history[0]);
  revisions.delete('');
  return [...revisions];
}

export async function retainClient(destination = resolve('dist')) {
  const git = (...args) => execFileSync('git', args, { maxBuffer: 16 * 1024 * 1024 });
  // Build-only commits do not rotate the previous generation out of service.
  const recent = (...options) =>
    git('rev-list', '--first-parent', ...options, 'HEAD', '--', 'src', 'index.html')
      .toString()
      .trim()
      .split('\n');
  const history = recent('--max-count=3');
  const merged = recent('--merges', '--max-count=2');
  let count = 0;
  for (const previous of retainedRevisions(history, merged)) {
    count += await retainRevision(git, previous, destination);
  }
  return count;
}

// The semver advisory update changed two dev-only records. This pair was
// checked against both prior deployments' generated JS/CSS. Other dependency
// changes still require independent verification before reusing client output.
export function compatibleClientLocks(previous, current) {
  if (previous.equals(current)) return true;
  const hash = (lock) => createHash('sha256').update(lock).digest('hex');
  return (
    hash(previous) === '7f4553dec91ebab379e1e0673dc8832a3f23d87371e2d4cab5d1dd5282864d5a' &&
    hash(current) === '9f7522ffcb73f69e8bd85a3b5ed209b35563f334fc8ac4190069b5611bf0bdf4'
  );
}

async function retainRevision(git, previous, destination) {
  if (
    !previous ||
    /^(?!100(?:644|755) blob )/m.test(
      git('ls-tree', '-r', previous, '--', 'src', 'index.html').toString().trimEnd(),
    ) ||
    git('diff', '--name-only', previous, 'HEAD', '--', 'vite.config.js').length ||
    !git('ls-tree', previous, '--', 'package-lock.json').length ||
    !compatibleClientLocks(
      git('show', previous + ':package-lock.json'),
      readFileSync(resolve('package-lock.json')),
    )
  ) {
    console.warn('No compatible previous client source available in this checkout.');
    return 0;
  }
  // Only extract client inputs from the first-parent history. Use the current
  // build tools and config. Never install or run previous package scripts.
  const temp = mkdtempSync(resolve('.lha-previous-'));
  try {
    const archive = git('archive', '--format=tar', previous, 'index.html', 'src');
    execFileSync('tar', ['-xf', '-', '-C', temp], { input: archive });
    const { build } = await import('vite');
    const { output } = await build({
      root: temp,
      publicDir: resolve('public'),
      configFile: resolve('vite.config.js'),
      envDir: false,
      logLevel: 'error',
      build: { write: false, copyPublicDir: false },
    });
    return retainFiles(destination, output);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href &&
  process.env.VERCEL === '1'
) {
  console.log('Retained previous client assets:', await retainClient());
}
