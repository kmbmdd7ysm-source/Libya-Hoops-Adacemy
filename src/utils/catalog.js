import { stockOf, inventoryPrice } from '../hooks/useCatalogInventory';
import { readScoped, writeScoped } from '../services/sync/storage';

import { isUpcoming, matchesCollection } from '../data/collectionState';
export { isUpcoming };

// A price belongs to the same SKU as the size and colour on the card. The
// previous inventory contract supplied only quantities. Retain its display
// price until a validated USD quote for the selected SKU is available.
export function catalogQuote(product, stock, color, size) {
  const variants = product.variants.filter(
    (variant) => (!color || variant.color === color) && (!size || variant.size === size),
  );
  const variant = variants.find((item) => stockOf(item, stock) > 0) || variants[0];
  const quote = inventoryPrice(variant, stock);
  return { variant, price: quote ?? product.price, quoted: quote != null };
}

export function catalogPrice(product, stock, color = '', size = '') {
  return catalogQuote(product, stock, color, size).price;
}

export function productLink(product, color, size) {
  const params = new URLSearchParams();
  if (product.colors.some((c) => c.key === color)) params.set('color', color);
  if (product.sizes.includes(size)) params.set('size', size);
  const query = params.toString();
  return `/products/${product.slug}${query ? `?${query}` : ''}`;
}

export const savedChoice = (list, id, userId) =>
  readScoped(`lha.catalog.${list}.${id}`, userId, {});
export const rememberChoice = (list, id, userId, color, size) =>
  writeScoped(`lha.catalog.${list}.${id}`, userId, { color, size });

function featuredScore({ product, color }) {
  let hash = 2166136261;
  for (const char of `${product.id}:${color || 'default'}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  return hash >>> 0;
}

export function catalogCards(products, filters, sort, pick, stock, filterPrice = (value) => value) {
  const cards = [];
  const query = filters.q.trim().toLowerCase();
  for (const product of products) {
    if (!matchesCollection(product, filters.category, filters.subcategory)) continue;
    if (
      filters.collection === 'essentials' &&
      !['t-shirts', 'shorts', 'socks'].includes(product.subcategory)
    )
      continue;
    if (
      filters.collection === 'training' &&
      (isUpcoming(product) || !['clothing', 'accessories'].includes(product.category))
    )
      continue;
    if ((filters.newOnly && !product.newArrival) || (filters.bestOnly && !product.bestSeller))
      continue;
    if (
      query &&
      ![product.name.en, product.name.ar, product.description?.en, product.description?.ar].some(
        (value) => value?.toLowerCase().includes(query),
      )
    )
      continue;
    if (isUpcoming(product) && (filters.inStock || filters.priceMin || filters.priceMax)) continue;
    function matchesPrice(variant) {
      if (!filters.priceMin && !filters.priceMax) return true;
      const price = filterPrice(inventoryPrice(variant, stock) ?? product.price);
      return (
        price != null &&
        (!filters.priceMin || price >= Number(filters.priceMin)) &&
        (!filters.priceMax || price <= Number(filters.priceMax))
      );
    }
    // Keep filtering, sorting and the tile's quote on the same matching
    // SKU. A representative price must not silently preselect a size.
    const choices = [];
    for (const color of product.colors) {
      if (filters.colors.length && !filters.colors.includes(color.key)) continue;
      const variants = product.variants.filter(
        (v) =>
          v.color === color.key &&
          (!filters.sizes.length || filters.sizes.includes(v.size)) &&
          (!filters.inStock || stockOf(v, stock) > 0) &&
          matchesPrice(v),
      );
      if (!variants.length) continue;
      const variant = variants.find((v) => stockOf(v, stock) > 0) || variants[0];
      choices.push({
        ...color,
        quoteSize: variant.size,
        price: inventoryPrice(variant, stock) ?? product.price,
      });
    }
    for (const choice of choices)
      cards.push({ product, color: choice.key, choices, price: choice.price });
  }
  if (sort === 'featured') return cards.sort((a, b) => featuredScore(a) - featuredScore(b));
  return cards.sort(({ product: a, price: priceA }, { product: b, price: priceB }) => {
    if (sort.startsWith('price-')) {
      if (isUpcoming(a) !== isUpcoming(b)) return Number(isUpcoming(a)) - Number(isUpcoming(b));
      return (sort === 'price-asc' ? 1 : -1) * (priceA - priceB);
    }
    if (sort === 'newest') return Number(Boolean(b.newArrival)) - Number(Boolean(a.newArrival));
    return (sort === 'name-desc' ? -1 : 1) * pick(a.name).localeCompare(pick(b.name));
  });
}
