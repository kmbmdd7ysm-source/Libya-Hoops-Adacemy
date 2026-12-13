// An open tab can request a lazy chunk for the first time after a deployment.
// Keep two preceding client generations under their immutable names. The
// active HTML, worker, server code and media always come from today's build.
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

export async function retainClient(destination = resolve('dist')) {
  const git = (...args) => execFileSync('git', args, { maxBuffer: 16 * 1024 * 1024 });
  // Build-only commits do not rotate the previous generation out of service.
  const history = git(
    'rev-list',
    '--first-parent',
    '--max-count=3',
    'HEAD',
    '--',
    'src',
    'index.html',
  )
    .toString()
    .trim()
    .split('\n');
  let count = 0;
  for (const previous of history.slice(1)) {
    count += await retainRevision(git, previous, destination);
  }
  return count;
}

async function retainRevision(git, previous, destination) {
  if (
    !previous ||
    /^(?!100(?:644|755) blob )/m.test(
      git('ls-tree', '-r', previous, '--', 'src', 'index.html').toString().trimEnd(),
    ) ||
    git('diff', '--name-only', previous, 'HEAD', '--', 'package-lock.json', 'vite.config.js').length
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
