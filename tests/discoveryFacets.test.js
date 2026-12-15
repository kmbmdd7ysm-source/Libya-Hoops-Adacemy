import { expect, it } from 'vitest';
import { getSearchSuggestions, searchColor, searchSite } from '../src/utils/search';
import { catalogCards } from '../src/utils/catalog';
import { getCompareAction } from '../src/utils/productOptions';
import { recommend } from '../src/utils/recommendations';

it('prioritizes a category prefix over partial word matches and accepts reversed search terms', () => {
  const paths = getSearchSuggestions('ball').map((suggestion) => suggestion.to);
  expect(paths[0]).toBe('/shop/accessories/balls');
  expect(paths).toContain('/online-training/basketball-iq');
  expect(getSearchSuggestions('iq basketball').map((suggestion) => suggestion.to)).toContain(
    '/online-training/basketball-iq',
  );
});

it('combines multilingual product terms with color constraints and limits the filtered results', () => {
  const filters = { types: ['products'], colors: ['White'] };
  const matches = searchSite('أَبْيَض tee', 1, filters);
  expect(matches.total).toBe(1);
  expect(matches.products).toHaveLength(1);
  expect(searchColor(matches.products[0], 'أَبْيَض', filters.colors)?.name.en).toBe('White');
  expect(searchSite('tee', 10, { ...filters, colors: ['obsolete'] }).total).toBe(0);
});

it('unions age selections within programs and excludes unrelated sections from the result count', () => {
  const results = searchSite('', 999, { types: ['programs'], ages: ['All ages', '12-17'] });
  expect(results.programs.map((p) => p.slug)).toEqual(
    expect.arrayContaining(['player-development', 'private-training']),
  );
  expect(results.programs.every((p) => ['Ages 12–17', 'All ages'].includes(p.ages.en))).toBe(true);
  expect(results.total).toBe(results.programs.length);
});

it('sorts in the chosen language and keeps each purchasable color attached to the correct product', () => {
  const item = (id, en, ar, color) => ({
    id,
    name: { en, ar },
    colors: [{ key: color }],
    variants: [{ sku: id, color }],
  });
  const products = [item('a', 'Shorts', 'سروال', 'red'), item('b', 'Top', 'بلوزة', 'blue')];
  const cards = (lang) =>
    catalogCards(
      products,
      { q: '', colors: [], sizes: [], inStock: true },
      'name-desc',
      (name) => name[lang],
      { a: 1, b: 1 },
    ).map(({ product, color }) => [product.id, color]);
  expect(cards('en')).toEqual([
    ['b', 'blue'],
    ['a', 'red'],
  ]);
  expect(cards('ar')).toEqual([
    ['a', 'red'],
    ['b', 'blue'],
  ]);
});

it('keeps comparison unavailable for an incomplete catalog even with inventory present', () => {
  expect(getCompareAction({ id: 'tee', availability: 'available' }, { TEE: 3 })).toEqual({
    type: 'unavailable',
    variant: null,
  });
});

it('ranks related products even when guest history is unavailable and tags are missing', () => {
  const current = { id: 'basketball', category: 'gear', collection: 'court' };
  const products = [
    { id: 'tee', category: 'clothing', bestSeller: true, newArrival: true },
    { id: 'shorts', category: 'clothing', collection: 'court' },
    { id: 'pump', category: 'gear' },
    current,
  ];
  const result = recommend(products, { current, recent: null, cart: null, wishlist: null });
  expect(result.map((p) => p.id)).toEqual(['pump', 'shorts', 'tee']);
});
