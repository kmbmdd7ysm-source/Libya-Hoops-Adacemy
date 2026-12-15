// ============================================================================
// STATIC PAGE PRE-RENDER (SEO) — runs after `vite build`.
// ----------------------------------------------------------------------------
// This is a SPA, so crawlers that don't execute JS would otherwise see the same
// generic <head> on every URL. This script clones dist/index.html for each
// route and injects a route-specific <title>, description, canonical and Open
// Graph tags. The root additionally receives its own first-visit template.
// ============================================================================

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { prepareHome } from './prerender-home.mjs';
import { SITE } from '../src/config.js';
import { academyStory, storyCover } from '../src/data/academyStory.js';
import { products } from '../src/data/products.js';
import { programs } from '../src/data/programs.js';
import { onlineTraining, suppliedTrainingPrograms } from '../src/data/onlineTraining.js';
import { availableCoaches } from '../src/data/coaches.js';
import { categories } from '../src/data/categories.js';
import { collectionState } from '../src/data/collectionState.js';
import { collectionArtwork, releaseArt, releaseCopy } from '../src/data/sectionReleases.js';
import { publishedEvents } from '../src/data/events.js';
import { legal } from '../src/data/legal.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = join(__dirname, '..', 'dist');
const INDEX = join(DIST, 'index.html');

if (!existsSync(INDEX)) {
  console.error('✗ dist/index.html not found — run "vite build" first.');
  process.exit(1);
}

const template = await readFile(INDEX, 'utf8');
const esc = (s = '') =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const en = (v) => (v && typeof v === 'object' ? (v.en ?? '') : (v ?? ''));
const ABS = (p) => `${SITE.domain}${p === '/' ? '' : p}`;
const OG = SITE.defaultOg.startsWith('http') ? SITE.defaultOg : `${SITE.domain}${SITE.defaultOg}`;

function render(route) {
  const title = route.title.includes(SITE.name) ? route.title : `${route.title} | ${SITE.name}`;
  const url = ABS(route.path);
  const image = route.image
    ? route.image.startsWith('http')
      ? route.image
      : `${SITE.domain}${route.image}`
    : OG;
  const desc = esc(route.description || '');
  let html = template;
  if (route.path !== '/') {
    html = html.replace(
      /<link\b[^>]*\bhref="\/media\/hero\/lha-hero-poster(?:-mobile)?\.webp"[^>]*>/gi,
      '',
    );
  }
  if (image !== OG) {
    html = html.replace(/<meta\s+property="og:image:(?:type|width|height)"[^>]*>/gi, '');
  }

  if (route.noindex) {
    html = html.replace(
      /<meta name="robots"[^>]*>/i,
      '<meta name="robots" content="noindex, nofollow">',
    );
  }

  // <title>
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`);
  // description
  html = html.replace(
    /<meta\s+name="description"[^>]*>/i,
    `<meta name="description" content="${desc}">`,
  );
  // canonical
  if (/rel="canonical"/i.test(html))
    html = html.replace(/<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${url}">`);
  else html = html.replace('</head>', `  <link rel="canonical" href="${url}">\n</head>`);

  // Open Graph / Twitter — replace if present, else inject
  const set = (attr, key, value) => {
    const re = new RegExp(`<meta\\s+${attr}="${key}"[^>]*>`, 'i');
    const tag = `<meta ${attr}="${key}" content="${value}">`;
    html = re.test(html) ? html.replace(re, tag) : html.replace('</head>', `  ${tag}\n</head>`);
  };
  set('property', 'og:title', esc(title));
  set('property', 'og:description', desc);
  set('property', 'og:url', url);
  set('property', 'og:image', esc(image));
  set('property', 'og:type', route.type || 'website');
  set('name', 'twitter:title', esc(title));
  set('name', 'twitter:description', desc);
  set('name', 'twitter:image', esc(image));

  // Let Helmet replace these static values when the language or route changes.
  return html.replace(
    /<(?:meta\s+(?:name="(?:description|robots|twitter:[^"]+)"|property="og:[^"]+")|link\s+rel="canonical")[^>]*>/gi,
    (tag) => tag.replace(/\s*\/?>(?=$)/, ' data-rh="true">'),
  );
}

async function emit(route) {
  const html = route.path === '/' ? await prepareHome(render(route), DIST) : render(route);
  // cleanUrls: write /path/index.html (root stays dist/index.html)
  const outDir = route.path === '/' ? DIST : join(DIST, route.path);
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'index.html'), html, 'utf8');
}

// ---- Static routes ----
const routes = [
  {
    path: '/',
    title: `${SITE.name} — ${en(SITE.slogan)}`,
    description: 'Basketball academy, programs, events and premium gear. Own the game.',
  },
  {
    path: '/about',
    title: academyStory.title.en,
    description: academyStory.description.en,
    image: storyCover,
  },
  {
    path: '/shop',
    title: 'Shop',
    description: 'Premium basketball apparel and accessories built for the game.',
  },
  {
    path: '/programs',
    title: releaseCopy.programs.title.en,
    description: releaseCopy.programs.status.en + '. ' + releaseCopy.programs.description.en,
    image: releaseArt.programs.src,
  },
  {
    path: '/events',
    title: 'Academy events',
    description: publishedEvents().length
      ? 'Academy events, dates and details.'
      : 'Coming soon. ' + releaseCopy.events.description.en,
    image: releaseArt.events.src,
  },
  {
    path: '/online-training',
    title: 'Online Training',
    description: 'Structured digital basketball training you can follow anywhere.',
  },
  {
    path: '/coaches',
    title: 'Coaches',
    description: availableCoaches().length
      ? 'Meet the academy coaches.'
      : 'Coming soon. ' + releaseCopy.coaches.description.en,
    image: releaseArt.coaches.src,
  },
  { path: '/contact', title: 'Contact', description: 'Get in touch with Libya Hoops Academy.' },
  {
    path: '/help',
    title: 'Help',
    description: 'Support for orders, shopping, programs and accounts.',
  },
  {
    path: '/faq',
    title: 'FAQ',
    description: 'Answers to common questions about programs, orders and events.',
  },
  {
    path: '/size-guide',
    title: 'Size Guide',
    description: 'Measurements and fit guidance for Libya Hoops Academy apparel.',
  },
  {
    path: '/order-tracking',
    noindex: true,
    title: 'Order Tracking',
    description: 'Look up the status of your order.',
  },
  {
    path: '/orders',
    noindex: true,
    title: 'Orders',
    description: 'Review recent orders from your Libya Hoops Academy account.',
  },
];

for (const category of categories) {
  for (const sub of [null, ...category.subcategories]) {
    const state = collectionState(category.slug, sub?.slug);
    const title = (sub || category).name.en;
    routes.push({
      path: '/shop/' + [category.slug, sub?.slug].filter(Boolean).join('/'),
      title,
      description:
        state === 'open'
          ? `Explore ${title.toLowerCase()} at Libya Hoops Academy.`
          : 'Coming soon. ' +
            (state === 'preview'
              ? releaseCopy.previewCollection.en
              : releaseCopy.emptyCollection.en),
      image:
        state === 'open'
          ? (sub || category).image
          : collectionArtwork(category.slug, sub?.slug, state).src,
    });
  }
}
for (const coach of availableCoaches()) {
  routes.push({
    path: '/coaches/' + coach.slug,
    title: en(coach.name),
    description: en(coach.bio) || en(coach.role),
    image: coach.image,
    type: 'profile',
  });
}

// ---- Legal ----
for (const key of Object.keys(legal)) {
  routes.push({ path: `/${key}`, title: en(legal[key].title), description: en(legal[key].intro) });
}

// ---- Dynamic detail pages ----
for (const p of products)
  routes.push({
    path: `/products/${p.slug}`,
    title: en(p.seoTitle) || en(p.name),
    description: en(p.seoDescription) || en(p.description),
    image: p.socialImage || p.image,
    type: 'product',
  });
for (const p of programs.filter((x) => x.enabled))
  routes.push({
    path: `/programs/${p.slug}`,
    title: en(p.name),
    description: en(p.summary),
    image: p.image,
  });
for (const t of [...onlineTraining, ...suppliedTrainingPrograms])
  routes.push({
    path: `/online-training/${t.slug}`,
    title: en(t.title),
    description: en(t.description),
    image: t.coverImage,
  });
for (const e of publishedEvents())
  routes.push({
    path: `/events/${e.slug}`,
    title: en(e.title),
    description: en(e.description),
    image: e.coverImage,
    type: 'article',
  });

// Serve an empty, route-specific shell on a direct visit. No account data,
// search terms or homepage media hints belong in these static documents.
for (const [path, title] of [
  ['/account', 'Account'],
  ['/cart', 'Shopping Bag'],
  ['/checkout', 'Checkout'],
  ['/checkout/success', 'Checkout'],
  ['/checkout/cancelled', 'Checkout'],
  ['/compare', 'Compare products'],
  ['/favorites', 'Favorites'],
  ['/search', 'Search'],
]) {
  routes.push({ path, title, description: title, noindex: true });
}

let count = 0;
for (const route of routes) {
  await emit(route);
  count++;
}

// Include public collection and detail URLs in the same build that creates their page metadata.
const sitemapFile = join(DIST, 'sitemap.xml');
const sitemap = await readFile(sitemapFile, 'utf8');
const known = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]));
const newUrls = routes
  .filter((route) =>
    /^\/(shop|products|programs|online-training|events|coaches)\//.test(route.path),
  )
  .map((route) => ABS(route.path))
  .filter((url) => !known.has(url))
  .map((url) => `  <url><loc>${esc(url)}</loc></url>`);
await writeFile(sitemapFile, sitemap.replace('</urlset>', newUrls.join('\n') + '\n</urlset>'));
console.log(`\n✓ Pre-rendered ${count} static HTML pages into dist/.\n`);
