import { describe, expect, it } from 'vitest';
import { products } from '../src/data/products';
import { catalogCards, productLink } from '../src/utils/catalog';
import { searchColor, searchSite } from '../src/utils/search';
import { getCompareAction } from '../src/utils/productOptions';

const base = { sizes: [], colors: [], q: '', priceMin: '', priceMax: '' };
const tee = products.find((p) => p.slug === 'all-i-know-is-win-tee');
const cards = (filters, stock = null) =>
  catalogCards(products, { ...base, ...filters }, 'featured', (x) => x.en, stock);

describe('one colorway through discovery', () => {
  it('requires one SKU to match the color, size and inventory together', () => {
    const blackXL = tee.variants.find((v) => v.color === 'black' && v.size === 'XL');
    const whiteL = tee.variants.find((v) => v.color === 'white' && v.size === 'L');
    const stock = { [blackXL.sku]: 3, [whiteL.sku]: 1 };
    expect(cards({ colors: ['white'], sizes: ['XL'], inStock: true }, stock)).toHaveLength(0);
    const result = cards({ colors: ['white'], sizes: ['L'], inStock: true }, stock);
    expect(result.map((item) => [item.product.id, item.color])).toEqual([[tee.id, 'white']]);
  });
  it('keeps upcoming pieces out of stock and price results even with a nonzero SKU quantity', () => {
    const coming = products.find((p) => p.comingSoon && p.stock > 0);
    expect(getCompareAction(coming).type).toBe('unavailable');
    for (const filters of [{ inStock: true }, { priceMin: '0' }])
      expect(cards(filters).some((item) => item.product.id === coming.id)).toBe(false);
  });
  it('keeps a bilingual color query and a saved size in the product link', () => {
    for (const query of ['white tee', 'tee أبيض']) {
      expect(searchSite(query).products).toContain(tee);
      expect(searchColor(tee, query)?.key).toBe('white');
    }
    expect(productLink(tee, 'white', 'XL')).toBe(
      '/products/all-i-know-is-win-tee?color=white&size=XL',
    );
    expect(productLink(tee, 'obsolete', 'unknown')).toBe('/products/all-i-know-is-win-tee');
  });
});
