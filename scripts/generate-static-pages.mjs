// ============================================================================
// STATIC PAGE PRE-RENDER (SEO) — runs after `vite build`.
// ----------------------------------------------------------------------------
// This is a SPA, so crawlers that don't execute JS would otherwise see the same
// generic <head> on every URL. This script clones dist/index.html for each
// route and injects a route-specific <title>, description, canonical and Open
// Graph tags. The root additionally receives its own first-visit template.
// ============================================================================

import { transform } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { addStaticSchema, publicSitemap } from './static-metadata.mjs';
import { protectEntry } from './entry-rescue.mjs';
import { prepareHome } from './prerender-home.mjs';
import { SITE } from '../src/config.js';
import { academyStory, storyCover } from '../src/data/academyStory.js';
import { products } from '../src/data/products.js';
import { programs } from '../src/data/programs.js';
import { onlineTraining, suppliedTrainingPrograms } from '../src/data/onlineTraining.js';
import { availableCoaches } from '../src/data/coaches.js';
import { categories, getCategory, getSubcategory } from '../src/data/categories.js';
import { allFaqs } from '../src/data/faqs.js';
import { translations } from '../src/data/translations.js';
import { breadcrumbSchema } from '../src/utils/breadcrumbSchema.js';
import {
  collectionSchema,
  courseSchema,
  faqSchema,
  organizationSchema,
  productSchema,
} from '../src/components/common/structuredData.js';
import { collectionState } from '../src/data/collectionState.js';
import {
  collectionArtwork,
  collectionDescription,
  releaseArt,
  releaseCopy,
} from '../src/data/sectionReleases.js';
import { publishedEvents } from '../src/data/events.js';
import { legal } from '../src/data/legal.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = join(__dirname, '..', 'dist');
const INDEX = join(DIST, 'index.html');

if (!existsSync(INDEX)) {
  console.error('✗ dist/index.html not found — run "vite build" first.');
  process.exit(1);
}

const template = protectEntry(
  await readFile(INDEX, 'utf8'),
  JSON.parse(await readFile(join(__dirname, '..', 'vercel.json'), 'utf8')),
);
// Vite copies public assets verbatim. Compact only the first-paint script,
// retaining its URL and execution order for already cached HTML documents.
const starter = await transform(await readFile(join(DIST, 'home-start.js'), 'utf8'), {
  minify: true,
  target: 'es2020',
});
await writeFile(join(DIST, 'home-start.js'), starter.code);
const esc = (s = '') =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const en = (v) => (v && typeof v === 'object' ? (v.en ?? '') : (v ?? ''));
const ABS = (p) => `${SITE.domain}${p === '/' ? '' : p}`;
const OG = SITE.defaultOg.startsWith('http') ? SITE.defaultOg : `${SITE.domain}${SITE.defaultOg}`;

const t = translations.en;
function shopTrail(category, sub, product) {
  const crumbs = [{ label: t.nav.shop, to: '/shop' }];
  if (category) crumbs.push({ label: en(category.name), to: '/shop/' + category.slug });
  if (sub) crumbs.push({ label: en(sub.name), to: '/shop/' + category.slug + '/' + sub.slug });
  if (product) crumbs.push({ label: en(product.name) });
  return breadcrumbSchema(t.nav.home, crumbs);
}
function courseData(title, description, parent, to) {
  return [
    courseSchema(title, description),
    breadcrumbSchema(t.nav.home, [{ label: parent, to }, { label: title }]),
  ];
}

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
  html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${esc(title)}</title>`);
  // description
  html = html.replace(
    /<meta\s+name="description"[^>]*>/i,
    () => `<meta name="description" content="${desc}">`,
  );
  // canonical
  if (/rel="canonical"/i.test(html))
    html = html.replace(/<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${url}">`);
  else html = html.replace('</head>', `  <link rel="canonical" href="${url}">\n</head>`);

  // Open Graph / Twitter — replace if present, else inject
  const set = (attr, key, value) => {
    const re = new RegExp(`<meta\\s+${attr}="${key}"[^>]*>`, 'i');
    const tag = `<meta ${attr}="${key}" content="${value}">`;
    html = re.test(html)
      ? html.replace(re, () => tag)
      : html.replace('</head>', () => `  ${tag}\n</head>`);
  };
  set('property', 'og:title', esc(title));
  set('property', 'og:description', desc);
  set('property', 'og:url', url);
  set('property', 'og:image', esc(image));
  set('property', 'og:type', route.type || 'website');
  set('property', 'og:locale', SITE.locale.en.replace('-', '_'));
  set('property', 'og:locale:alternate', SITE.locale.ar.replace('-', '_'));
  set('name', 'twitter:title', esc(title));
  set('name', 'twitter:description', desc);
  set('name', 'twitter:image', esc(image));

  // Let Helmet replace these static values when the language or route changes.
  html = html.replace(
    /<(?:meta\s+(?:name="(?:description|robots|twitter:[^"]+)"|property="og:[^"]+")|link\s+rel="canonical")[^>]*>/gi,
    (tag) => tag.replace(/\s*\/?>(?=$)/, ' data-rh="true">'),
  );
  return addStaticSchema(html, route.jsonLd);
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
    description: t.home.heroText,
    jsonLd: organizationSchema(),
  },
  {
    path: '/about',
    title: academyStory.title.en,
    description: academyStory.description.en,
    image: storyCover,
  },
  {
    path: '/shop',
    title: t.shop.allTitle,
    description: t.shop.sub,
    jsonLd: [collectionSchema(t.shop.allTitle, '/shop'), shopTrail()],
  },
  {
    path: '/programs',
    title: releaseCopy.programs.title.en,
    description: releaseCopy.programs.status.en + '. ' + releaseCopy.programs.description.en,
    image: releaseArt.programs.src,
  },
  {
    path: '/events',
    title: t.events.title,
    description: publishedEvents().length
      ? t.events.sub
      : releaseCopy.soon.en + '. ' + releaseCopy.events.description.en,
    image: releaseArt.events.src,
  },
  {
    path: '/online-training',
    title: t.training.title,
    description: t.training.sub,
  },
  {
    path: '/coaches',
    title: t.coaches.title,
    description: availableCoaches().length
      ? t.coaches.sub
      : releaseCopy.soon.en + '. ' + releaseCopy.coaches.description.en,
    image: releaseArt.coaches.src,
  },
  { path: '/contact', title: t.contact.title, description: t.contact.sub },
  {
    path: '/help',
    title: 'Help',
    description: 'Support for orders, shopping, programs and accounts.',
  },
  {
    path: '/faq',
    title: t.faq.title,
    description: t.faq.sub,
    jsonLd: [faqSchema(allFaqs, en)],
  },
  {
    path: '/size-guide',
    title: t.sizeGuide.title,
    description: t.sizeGuide.sub,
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
    const path = '/shop/' + [category.slug, sub?.slug].filter(Boolean).join('/');
    routes.push({
      path,
      title,
      jsonLd: [collectionSchema(title, path), shopTrail(category, sub)],
      description: collectionDescription(category, sub, state, en, t.shop.sub),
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
    jsonLd: [
      productSchema(p, en, p.colors[0].image || p.image),
      shopTrail(getCategory(p.category), getSubcategory(p.category, p.subcategory), p),
    ],
  });
for (const p of programs.filter((x) => x.enabled))
  routes.push({
    path: `/programs/${p.slug}`,
    title: en(p.name),
    description: en(p.summary),
    image: p.image,
    jsonLd: courseData(en(p.name), en(p.summary), t.programs.title, '/programs'),
  });
for (const t of [...onlineTraining, ...suppliedTrainingPrograms])
  routes.push({
    path: `/online-training/${t.slug}`,
    title: en(t.title),
    description: en(t.description),
    image: t.coverImage,
    jsonLd: courseData(
      en(t.title),
      en(t.description),
      translations.en.training.title,
      '/online-training',
    ),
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
  ['/offline', 'Offline'],
]) {
  routes.push({ path, title, description: title, noindex: true });
}

const paths = new Set();
for (const route of routes) {
  if (paths.has(route.path) || !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(route.path))
    throw new Error('Invalid or duplicate static route: ' + route.path);
  paths.add(route.path);
  await emit(route);
}

// Only emitted, indexable routes belong in this build's sitemap. Preserve
// individual frequency/priority hints without carrying removed URLs forward.
const sitemapFile = join(DIST, 'sitemap.xml');
const sitemap = await readFile(sitemapFile, 'utf8');
await writeFile(sitemapFile, publicSitemap(sitemap, routes));
console.log(`\n✓ Pre-rendered ${paths.size} static HTML pages into dist/.\n`);
