import { releaseArt } from './sectionReleases.js';

// ============================================================================
// SHOP CATEGORIES  —  EDIT HERE to add / rename categories & subcategories.
// `slug` values drive the URLs:  /shop/:category/:subcategory
// ============================================================================

export const categories = [
  {
    slug: 'clothing',
    name: { en: 'Clothing', ar: 'الملابس' },
    image: '/images/categories/clothing-hero-player.webp',
    subcategories: [
      {
        slug: 't-shirts',
        name: { en: 'T-Shirts', ar: 'تيشيرتات' },
        image: '/images/products/lha-logo-performance-tee-black.webp',
      },
      {
        slug: 'tops',
        name: { en: 'Tops', ar: 'قمصان علوية' },
        image: '/images/products/hoopers-long-sleeve-performance-grey.webp',
      },
      {
        slug: 'shorts',
        name: { en: 'Shorts', ar: 'شورتات' },
        image: '/images/products/lha-performance-shorts-black.webp',
      },
      {
        slug: 'compression',
        name: { en: 'Compression', ar: 'ملابس ضاغطة' },
        image: '/images/products/lha-full-length-compression-tights-black.webp',
      },
      {
        slug: 'hoodies',
        name: { en: 'Hoodies', ar: 'هوديز' },
        image: '/images/products/own-the-game-zip-hoodie-black.webp',
      },
      {
        slug: 'pants',
        name: { en: 'Pants', ar: 'بناطيل' },
        image: '/images/products/own-the-game-fleece-pants-black.webp',
      },
      {
        slug: 'fleece-sets',
        name: { en: 'Fleece Sets', ar: 'أطقم فليس' },
        image: '/images/products/lha-premium-fleece-set-black.webp',
      },
      {
        slug: 'socks',
        name: { en: 'Socks', ar: 'جوارب' },
        image: '/images/products/performance-socks-black-white.webp',
      },
    ],
  },
  {
    slug: 'accessories',
    name: { en: 'Accessories', ar: 'الإكسسوارات' },
    image: '/images/categories/accessories-hero-player.webp',
    subcategories: [
      {
        slug: 'bags',
        name: { en: 'Bags', ar: 'حقائب' },
        image: '/images/products/lha-academy-backpack-black.webp',
      },
      {
        slug: 'socks',
        name: { en: 'Socks', ar: 'جوارب' },
        image: '/images/products/performance-socks-black-white.webp',
      },
      { slug: 'balls', name: { en: 'Balls', ar: 'كرات' }, image: releaseArt.accessories.src },
      { slug: 'hats', name: { en: 'Hats', ar: 'قبعات' }, image: releaseArt.accessories.src },
      { slug: 'towels', name: { en: 'Towels', ar: 'مناشف' }, image: releaseArt.accessories.src },
      {
        slug: 'sleeves-and-armbands',
        name: { en: 'Sleeves & Armbands', ar: 'أكمام وأربطة الذراع' },
        image: releaseArt.accessories.src,
      },
      {
        slug: 'other',
        name: { en: 'More accessories', ar: 'إكسسوارات أخرى' },
        image: releaseArt.accessories.src,
      },
    ],
  },
];

export const getCategory = (slug) => categories.find((c) => c.slug === slug);
export const getSubcategory = (categorySlug, subSlug) =>
  getCategory(categorySlug)?.subcategories.find((s) => s.slug === subSlug);

// Flat lookups used by the mega-menu and breadcrumbs.
export const allSubcategories = categories.flatMap((c) =>
  c.subcategories.map((s) => ({ ...s, category: c.slug, categoryName: c.name })),
);

export const findSubcategoryAnywhere = (subSlug) =>
  allSubcategories.find((s) => s.slug === subSlug);
