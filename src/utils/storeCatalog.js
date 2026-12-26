import { products, productColor } from '../data/products.js';
import { getSubcategory } from '../data/categories.js';
import { editionFeed } from './publicInventory.js';

const cache = new WeakMap();

export function storeCatalog(stock) {
  const feed = editionFeed(stock);
  if (!feed) return products;
  if (cache.has(stock)) return cache.get(stock);
  const result = [...products];
  const prices = new Map(feed.variants.map((v) => [v.sku, v.price]));
  for (const entry of feed.editions) {
    const { slug, fields, variants } = entry;
    const { nameAr, nameEn, descriptionAr, descriptionEn, image, category, subcategory } = fields;
    if (!getSubcategory(category, subcategory)) continue;
    const name = { ar: nameAr, en: nameEn },
      description = { ar: descriptionAr, en: descriptionEn };
    const images = fields.gallery ?? [];
    const cover = (key, fallback) => images.find((row) => row.color === key)?.image ?? fallback;
    const details = {
      ...(images.length ? { editionPhotos: images } : {}),
      slug,
      name,
      description,
      alt: name,
      seoTitle: name,
      seoDescription: description,
      image,
      socialImage: image,
      category,
      subcategory,
    };
    const index = result.findIndex((item) => item.slug === slug);
    if (index !== -1) {
      const original = result[index];
      if (
        original.available === false ||
        original.comingSoon ||
        variants.length ||
        !original.variants.some((v) => prices.has(v.sku))
      )
        continue;
      result[index] = {
        ...original,
        ...details,
        colors: original.colors.map((color, i) => ({
          ...color,
          image: cover(color.key, i === 0 ? image : color.image),
        })),
      };
    } else if (slug.startsWith('lha-cv-') && variants.length) {
      const colors = [...new Set(variants.map((v) => v.color))].map((key) => ({
        ...productColor(key),
        image: cover(key, image),
      }));
      const sizes = [...new Set(variants.map((v) => v.size))];
      // Pricing and stock always come from the same validated response. No
      // fallback quantities are synthesized from a title, size or photo.
      result.push({
        ...details,
        id: slug,
        price: prices.get(variants[0].sku),
        currency: 'USD',
        colors,
        sizes,
        variants: variants.map((v) => ({ ...v, stock: 0 })),
        availability: 'in-stock',
        stock: 0,
        related: [],
        gallery: [],
        lowStockThreshold: 3,
        available: true,
      });
    }
  }
  cache.set(stock, result);
  return result;
}
