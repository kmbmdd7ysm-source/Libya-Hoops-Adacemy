import { academyStory } from '../data/academyStory';
import { categories } from '../data/categories';
import { products } from '../data/products';
import { enabledPrograms } from '../data/programs';
import { onlineTraining } from '../data/onlineTraining';
import { publishedEvents } from '../data/events';
import { availableCoaches } from '../data/coaches';

export const SEARCH_PAGES = [
  {
    type: 'page',
    title: academyStory.title,
    to: '/about',
    keywords: { en: ['academy', 'about us'], ar: ['الأكاديمية', 'من نحن'] },
  },
  {
    type: 'page',
    title: { en: 'Shop', ar: 'المتجر' },
    to: '/shop',
    keywords: { en: ['products', 'apparel'], ar: ['منتجات', 'ملابس'] },
  },
  {
    type: 'page',
    title: { en: 'On-court training', ar: 'التدريب في الملعب' },
    to: '/programs',
    keywords: {
      en: ['basketball training', 'programs', 'in person'],
      ar: ['تدريب كرة السلة', 'البرامج', 'حضوري'],
    },
  },
  {
    type: 'page',
    title: { en: 'Academy events', ar: 'فعاليات الأكاديمية' },
    to: '/events',
    keywords: { en: ['events'], ar: ['فعاليات'] },
  },
  {
    type: 'page',
    title: { en: 'Online Training', ar: 'التدريب أونلاين' },
    to: '/online-training',
    keywords: { en: ['remote training'], ar: ['تدريب عن بعد'] },
  },
  {
    type: 'page',
    title: { en: 'Coaches', ar: 'المدربون' },
    to: '/coaches',
    keywords: { en: ['staff'], ar: ['طاقم'] },
  },
  {
    type: 'page',
    title: { en: 'Help', ar: 'المساعدة' },
    to: '/help',
    keywords: { en: ['support'], ar: ['دعم'] },
  },
  {
    type: 'page',
    title: { en: 'Contact Us', ar: 'تواصل معنا' },
    to: '/contact',
    keywords: { en: ['support'], ar: ['دعم'] },
  },
];

export const POPULAR_SEARCHES = [
  { id: 'programs', query: { en: 'Programs', ar: 'البرامج' }, to: '/programs' },
  { id: 'new-arrivals', query: { en: 'New Arrivals', ar: 'وصل حديثاً' }, to: '/shop?new=1' },
  { id: 't-shirts', query: { en: 'T-Shirts', ar: 'تيشيرتات' }, to: '/shop/clothing/t-shirts' },
  { id: 'hoodies', query: { en: 'Hoodies', ar: 'هوديز' }, to: '/shop/clothing/hoodies' },
  { id: 'shorts', query: { en: 'Shorts', ar: 'شورتات' }, to: '/shop/clothing/shorts' },
  { id: 'events', query: { en: 'Events', ar: 'الفعاليات' }, to: '/events' },
  { id: 'coaches', query: { en: 'Coaches', ar: 'المدربون' }, to: '/coaches' },
  {
    id: 'online-training',
    query: { en: 'Online Training', ar: 'التدريب أونلاين' },
    to: '/online-training',
  },
];

export const normalizeSearchText = (value = '') =>
  String(value)
    .toLowerCase()
    .normalize('NFKD')
    // NFKD decomposes Arabic letters such as أ into a letter and a combining
    // hamza. Remove the marks *before* converting punctuation to word breaks.
    .replace(/[\p{M}\u0640]/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function searchColor(product, query, facets = []) {
  const choices = facets.length
    ? product.colors.filter((c) => facets.includes(c.name.en))
    : product.colors;
  const words = ` ${normalizeSearchText(query)} `;
  return (
    choices.find((c) =>
      [c.key, c.name.en, c.name.ar].some((name) =>
        words.includes(` ${normalizeSearchText(name)} `),
      ),
    ) || (facets.length ? choices[0] : undefined)
  );
}

const flattenText = (...values) =>
  normalizeSearchText(values.flat(Infinity).filter(Boolean).join(' '));
const localizedValues = (value) => [value?.en, value?.ar].filter(Boolean);
const scoreText = (query, candidate) => {
  const q = normalizeSearchText(query);
  const c = normalizeSearchText(candidate);
  if (!q || !c) return -1;
  if (c === q) return 400;
  if (c.startsWith(q)) return 300 - Math.min(c.length - q.length, 50);
  const words = c.split(' ');
  if (words.some((word) => word.startsWith(q))) return 240;
  const index = c.indexOf(q);
  if (index >= 0) return 160 - Math.min(index, 80);
  return q.split(' ').every((term) => c.includes(term)) ? 80 : -1;
};

function suggestionCandidates({ goods = products, programs = onlineTraining } = {}) {
  const out = [];
  goods.forEach((item) => {
    out.push({
      id: `product:${item.id}`,
      type: 'product',
      label: item.name,
      to: `/products/${item.slug}`,
      searchable: flattenText(
        ...localizedValues(item.name),
        ...localizedValues(item.description),
        item.productType,
        item.category,
        item.subcategory,
        item.collection,
        item.tags,
        item.keywords,
        item.colors?.flatMap((color) => localizedValues(color.name)),
      ),
      item,
    });
  });
  for (const category of categories) {
    for (const entry of [category, ...category.subcategories]) {
      const path = entry === category ? category.slug : `${category.slug}/${entry.slug}`;
      out.push({
        id: `category:${path}`,
        type: 'category',
        label: entry.name,
        to: `/shop/${path}`,
        searchable: flattenText(...localizedValues(entry.name), entry.slug),
      });
    }
  }
  enabledPrograms().forEach((item) =>
    out.push({
      id: `program:${item.slug}`,
      type: 'program',
      label: item.name,
      to: `/programs/${item.slug}`,
      searchable: flattenText(
        ...localizedValues(item.name),
        ...localizedValues(item.summary),
        ...localizedValues(item.ages),
      ),
      item,
    }),
  );
  publishedEvents().forEach((item) =>
    out.push({
      id: `event:${item.slug}`,
      type: 'event',
      label: item.title,
      to: `/events/${item.slug}`,
      searchable: flattenText(
        ...localizedValues(item.title),
        ...localizedValues(item.description),
        item.category,
        ...localizedValues(item.ageGroup),
      ),
      item,
    }),
  );
  programs.forEach((item) =>
    out.push({
      id: `training:${item.slug}`,
      type: 'training',
      label: item.title,
      to: `/online-training/${item.slug}`,
      searchable: flattenText(...localizedValues(item.title), ...localizedValues(item.description)),
      item,
    }),
  );
  availableCoaches().forEach((item) =>
    out.push({
      id: `coach:${item.slug}`,
      type: 'coach',
      label: item.name,
      to: `/coaches/${item.slug}`,
      searchable: flattenText(
        ...localizedValues(item.name),
        ...localizedValues(item.role),
        ...localizedValues(item.bio),
      ),
      item,
    }),
  );
  SEARCH_PAGES.forEach((item) =>
    out.push({
      id: `page:${item.to}`,
      type: 'page',
      label: item.title,
      to: item.to,
      searchable: flattenText(...localizedValues(item.title), ...localizedValues(item.keywords)),
      item,
    }),
  );
  return out;
}

let cachedCandidates;
export function getSearchSuggestions(query, limit = 8, catalog = undefined) {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const candidates = catalog
    ? suggestionCandidates(catalog)
    : (cachedCandidates ||= suggestionCandidates());
  const seen = new Set();
  return candidates
    .map((candidate, index) => ({ ...candidate, score: scoreText(q, candidate.searchable), index }))
    .filter((candidate) => candidate.score >= 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .filter((candidate) => {
      const key = `${candidate.type}:${normalizeSearchText(localizedValues(candidate.label).join('|'))}:${candidate.to}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

// Search only. Registration and eligibility remain Center Vision decisions.
// Keep an exact catalog group when available. Otherwise match intersecting
// inclusive numeric ranges. Team-based and All ages are distinct labels.
function ageRange(value) {
  if (typeof value !== 'string') return null;
  const match = /^(?:ages\s+|الأعمار\s+)?(\d{1,3})(?:(\+)|\s*[-–—]\s*(\d{1,3}))$/i.exec(
    value.trim().replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)),
  );
  if (!match) return null;
  const min = Number(match[1]);
  const max = match[2] ? Infinity : Number(match[3]);
  return min <= max ? { min, max } : null;
}

function ageMatches(programs, ages) {
  const matches = new Set();
  const ranges = programs.map((item) => ageRange(item.ages?.en) ?? ageRange(item.ages?.ar));
  for (const age of new Set(ages)) {
    const selected = ageRange(age);
    if (!selected) {
      if (!['All ages', 'جميع الأعمار', 'Team-based', 'حسب الفريق'].includes(age)) continue;
      for (const item of programs) {
        if (localizedValues(item.ages).includes(age)) matches.add(item);
      }
      continue;
    }
    const exact = ranges.some((r) => r?.min === selected.min && r.max === selected.max);
    ranges.forEach((range, index) => {
      if (!range) return;
      if (
        exact
          ? range.min === selected.min && range.max === selected.max
          : range.min <= selected.max && range.max >= selected.min
      )
        matches.add(programs[index]);
    });
  }
  return matches;
}

export function searchSite(
  query = '',
  limit = 999,
  filters = {},
  { goods = products, programs: trainingPrograms = onlineTraining } = {},
) {
  const normalized = normalizeSearchText(query);
  const terms = normalized.split(' ');
  const hit = (...values) => {
    const text = flattenText(...values);
    return terms.every((term) => text.includes(term));
  };
  const types = filters.types || [];
  const allow = (type) =>
    (!query.trim() || !!normalized) && (!types.length || types.includes(type));
  const colors = filters.colors || [];
  const ages = filters.ages || [];
  const productsR = allow('products')
    ? goods
        .filter(
          (item) =>
            hit(
              ...localizedValues(item.name),
              item.productType,
              item.category,
              item.subcategory,
              item.collection,
              item.tags,
              item.keywords,
              ...localizedValues(item.description),
              item.colors?.flatMap((color) => localizedValues(color.name)),
            ) &&
            (!colors.length || item.colors?.some((color) => colors.includes(color.name?.en))),
        )
        .slice(0, limit)
    : [];
  const catalog = allow('programs') ? enabledPrograms() : [];
  const allowedAges = ages.length ? ageMatches(catalog, ages) : null;
  const programs = catalog
    .filter(
      (item) =>
        (!allowedAges || allowedAges.has(item)) &&
        hit(
          ...localizedValues(item.name),
          ...localizedValues(item.summary),
          ...localizedValues(item.ages),
        ),
    )
    .slice(0, limit);
  const eventsR = allow('events')
    ? publishedEvents()
        .filter((item) =>
          hit(
            ...localizedValues(item.title),
            ...localizedValues(item.description),
            item.category,
            ...localizedValues(item.ageGroup),
          ),
        )
        .slice(0, limit)
    : [];
  const training = allow('training')
    ? trainingPrograms
        .filter((item) => hit(...localizedValues(item.title), ...localizedValues(item.description)))
        .slice(0, limit)
    : [];
  const coaches = allow('coaches')
    ? availableCoaches()
        .filter((item) =>
          hit(
            ...localizedValues(item.name),
            ...localizedValues(item.role),
            ...localizedValues(item.bio),
          ),
        )
        .slice(0, limit)
    : [];
  const pages = allow('pages')
    ? SEARCH_PAGES.filter((item) =>
        hit(...localizedValues(item.title), ...localizedValues(item.keywords)),
      ).slice(0, limit)
    : [];
  return {
    products: productsR,
    programs,
    events: eventsR,
    training,
    coaches,
    pages,
    total:
      productsR.length +
      programs.length +
      eventsR.length +
      training.length +
      coaches.length +
      pages.length,
  };
}

export const searchColorLabels = Object.fromEntries(
  products.flatMap((product) => product.colors.map(({ name }) => [name.en, name])),
);

export const searchFacets = {
  types: ['products', 'programs', 'events', 'training', 'coaches', 'pages'],
  colors: Object.keys(searchColorLabels).sort(),
  ages: ['6–9', '8–11', '10+', '10–13', '12–17', '12–18', '14–18', '16+', 'All ages'],
};
