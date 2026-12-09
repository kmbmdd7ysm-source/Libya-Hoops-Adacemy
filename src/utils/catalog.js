import { stockOf } from '../hooks/useCatalogInventory';
import { readScoped, writeScoped } from '../services/sync/storage';

export const isUpcoming = (p) => p.available === false || p.comingSoon === true;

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
    const sharedSocks =
      product.subcategory === 'socks' && ['clothing', 'accessories'].includes(filters.category);
    if (filters.category && !sharedSocks && product.category !== filters.category) continue;
    if (filters.subcategory && product.subcategory !== filters.subcategory) continue;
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
    if (filters.priceMin || filters.priceMax) {
      const price = filterPrice(product.price);
      if (
        price == null ||
        (filters.priceMin && price < Number(filters.priceMin)) ||
        (filters.priceMax && price > Number(filters.priceMax))
      )
        continue;
    }
    const choices = product.colors.filter(
      ({ key }) =>
        (!filters.colors.length || filters.colors.includes(key)) &&
        product.variants.some(
          (v) =>
            v.color === key &&
            (!filters.sizes.length || filters.sizes.includes(v.size)) &&
            (!filters.inStock || stockOf(v, stock) > 0),
        ),
    );
    for (const choice of choices) cards.push({ product, color: choice.key, choices });
  }
  if (sort === 'featured') return cards.sort((a, b) => featuredScore(a) - featuredScore(b));
  return cards.sort(({ product: a }, { product: b }) => {
    if (sort.startsWith('price-')) {
      if (isUpcoming(a) !== isUpcoming(b)) return Number(isUpcoming(a)) - Number(isUpcoming(b));
      return (sort === 'price-asc' ? 1 : -1) * (a.price - b.price);
    }
    if (sort === 'newest') return Number(b.newArrival) - Number(a.newArrival);
    return (sort === 'name-desc' ? -1 : 1) * pick(a.name).localeCompare(pick(b.name));
  });
}
