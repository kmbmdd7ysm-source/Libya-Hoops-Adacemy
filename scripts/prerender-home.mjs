// Produce the anonymous home from the same providers and components as the SPA.
// Keep the template inert on deep links, returning visits and private routes.
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { tmpdir } from 'node:os';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import postcss from 'postcss';

async function renderHome() {
  const dir = await mkdtemp(join(tmpdir(), 'lha-home-'));
  try {
    const outfile = join(dir, 'render.cjs');
    await build({
      stdin: {
        contents: `
    import {renderToString} from 'react-dom/server';
    import {StaticRouter} from 'react-router-dom';
    import {HelmetProvider} from 'react-helmet-async';
    import Academy from './Academy';
    export default renderToString(<HelmetProvider><StaticRouter location="/"><Academy /></StaticRouter></HelmetProvider>);
  `,
        resolveDir: fileURLToPath(new URL('../src/', import.meta.url)),
        loader: 'jsx',
      },
      bundle: true,
      platform: 'node',
      jsx: 'automatic',
      format: 'cjs',
      outfile,
      banner: { js: 'const screenQuery = () => ({ matches: false });' },
      define: {
        'process.env.NODE_ENV': '"production"',
        'import.meta.env.DEV': 'false',
        // Lazy client modules are bundled but never fetched by the CJS renderer.
        'import.meta.url': JSON.stringify(pathToFileURL(outfile).href),
        'navigator.onLine': 'true',
        matchMedia: 'screenQuery',
      },
    });
    const {
      default: { default: html },
    } = await import(pathToFileURL(outfile).href);
    if (!html.includes('class="hero-poster"') || /<(?:script|template)\b/i.test(html))
      throw new Error('Unexpected home content');
    return html;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Retain cascade order and all media ranges. Keep complex selectors when
// uncertain. The full original sheet takes over as soon as it is available.
function firstStyles(css, markup) {
  const dom = new JSDOM(
    '<html lang="en" dir="ltr"><body><a id="skip-link" class="skip-link"></a><div id="root">' +
      markup +
      '</div></body></html>',
  );
  const sheet = postcss.parse(css);
  const matches = new Map();
  function used(selector) {
    if (!matches.has(selector)) {
      // The template is English. The visitor can switch language, open
      // a lazy overlay or start the film before the full stylesheet loads.
      // Reuse the original declarations in their original cascade order.
      if (
        /\[dir=|\[lang|:lang\(|:dir\(|\.(?:search-|cart-|drawer-|hero-film\b|quantity-|product-card|section-label|swatch|size-pill|stock-note)/i.test(
          selector,
        )
      )
        return true;
      const base = selector
        // A visitor can scroll or open either navigation menu while the
        // full stylesheet is in flight. Keep those original state rules.
        .replace(/\.(?:open|scrolled)(?![\w-])|\[aria-expanded=true\]/g, '')
        // The minifier can shorten ::after and ::before to CSS2 syntax.
        .replace(/::?(?:before|after|first-letter|first-line)\b/g, '')
        .replace(/::[\w-]+/g, '')
        .replace(/:(?:hover|focus-visible|focus-within|focus|active|visited|target)\b/g, '');
      try {
        matches.set(selector, Boolean(dom.window.document.querySelector(base)));
      } catch {
        matches.set(selector, true);
      }
    }
    return matches.get(selector);
  }
  try {
    sheet.walkRules((rule) => {
      if (rule.parent.name?.endsWith('keyframes')) return;
      const kept = rule.selectors.filter(used);
      if (!kept.length) rule.remove();
      else rule.selectors = kept;
    });
    sheet.walkAtRules((rule) => {
      if (rule.nodes?.length === 0) rule.remove();
    });
  } finally {
    dom.window.close();
  }
  return sheet.toString();
}
export async function prepareHome(page, dist) {
  const link = page.match(
    /<link rel="stylesheet" crossorigin href="\/(assets\/index-[\w-]+\.css)">/,
  );
  // Discover the matching poster before the deferred starter. The starter
  // must still precede the app module so it can capture early actions.
  const entry = page.match(/<script type="module" crossorigin src="\/assets\/index-[\w-]+\.js">/);
  if (!link || !entry || !page.includes('<div id="root"></div>'))
    throw new Error('Missing home build entry');
  const markup = await renderHome();
  const critical = firstStyles(await readFile(join(dist, link[1]), 'utf8'), markup);
  if (/<\/style/i.test(critical)) throw new Error('Invalid first paint stylesheet');
  return page
    .replace(entry[0], '<script fetchpriority="high" defer src="/home-start.js"></script>$&')
    .replace(
      link[0],
      () =>
        '<style id="home-first">' +
        critical +
        '</style>' +
        link[0].replace('<link ', '<link id="home-sheet" fetchpriority="low" media="print" '),
    )
    .replace(
      '<div id="root"></div>',
      () => '<div id="root"></div><template id="home-first-visit">' + markup + '</template>',
    );
}
