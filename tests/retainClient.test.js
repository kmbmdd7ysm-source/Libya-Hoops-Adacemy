// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  compatibleClientLocks,
  retainedRevisions,
  retainFiles,
} from '../scripts/retain-client.mjs';

it('keeps the merged client available through a multi-commit preview', () => {
  expect(retainedRevisions(['active', 'preview2', 'preview1'], ['release2', 'release1'])).toEqual([
    'preview2',
    'preview1',
    'release2',
    'release1',
  ]);
});

it('never rebuilds the active client or duplicates a revision already in the release history', () => {
  expect(retainedRevisions(['current', 'old', 'older'], ['current', 'old'])).toEqual([
    'old',
    'older',
  ]);
  expect(retainedRevisions(['shallow'], [''])).toEqual([]);
  expect(retainedRevisions(['current', 'previous'], [])).toEqual(['previous']);
});

let root;
const js = (fileName, code = 'ok') => ({ type: 'chunk', fileName, code });
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lha-release-'));
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'assets/index-1234abcd.js'), 'active');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
it('keeps one copy of each immutable client asset without replacing the active bundle', () => {
  const assets = [
    js('assets/index-1234abcd.js', 'active'),
    js('assets/CartDrawer-5D3x_-28.js'),
    { type: 'asset', fileName: 'assets/theme-1234abcd.css', source: new Uint8Array([65]) },
  ];
  expect(retainFiles(root, assets)).toBe(2);
  expect(retainFiles(root, assets)).toBe(0);
  expect(readFileSync(join(root, 'assets/theme-1234abcd.css'), 'utf8')).toBe('A');
  expect(readFileSync(join(root, 'assets/index-1234abcd.js'), 'utf8')).toBe('active');
});
it('rejects a filename collision before writing any file', () => {
  expect(() =>
    retainFiles(root, [js('assets/HelpPage-1234abcd.js'), js('assets/index-1234abcd.js', 'other')]),
  ).toThrow('Conflicting');
  expect(readdirSync(join(root, 'assets'))).toEqual(['index-1234abcd.js']);
});
it('keeps pages, service workers, maps, mutable assets and other paths out of the retained set', () => {
  const names = [
    'index.html',
    'sw.js',
    'assets/index.js',
    'assets/page-12345678.js.map',
    'assets/../page-12345678.js',
    'api/account-12345678.js',
    'assets/a-12345678.svg',
    'assets/page-12345678.html',
  ];
  expect(
    retainFiles(
      root,
      names.map((x) => js(x)),
    ),
  ).toBe(0);
  expect(readdirSync(root)).toEqual(['assets']);
});

it('keeps unknown dependency changes outside previous client rebuilds', () => {
  const source = Buffer.from('lock');
  expect(compatibleClientLocks(source, Buffer.from('lock'))).toBe(true);
  expect(compatibleClientLocks(source, Buffer.from('different'))).toBe(false);
});
