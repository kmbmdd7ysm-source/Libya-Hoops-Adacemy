import { expect, it, vi } from 'vitest';
import { getSearchSuggestions, searchColor } from '../src/utils/search';
import { catalogCards } from '../src/utils/catalog';
import { getCompareAction } from '../src/utils/productOptions';
import { safeInternalReturnPath } from '../src/utils/safeReturnPath';

// An overlapping directory update may contain the same coach twice, an incomplete
// listing, and a second person whose name begins with the same words.
vi.mock('../src/data/coaches', () => ({
  availableCoaches: () => [
    { slug: 'saif-junior', name: { ar: 'سيف الهلالي الصغير' } },
    { slug: 'awaiting-translation', name: { ar: '', en: '' } },
    { slug: 'saif', name: { ar: 'سيف الهلالي' } },
    { slug: 'saif', name: { ar: 'سَيْف الهلالي' } },
  ],
}));

it('ranks the exact Arabic name first and removes repeated links before applying the limit', () => {
  const paths = (query) => getSearchSuggestions(query, 2).map(({ to }) => to);
  expect(paths('   سَيْف الهـلالي   ')).toEqual(['/coaches/saif', '/coaches/saif-junior']);
  expect(paths('سيف الهلالي')).toEqual(['/coaches/saif', '/coaches/saif-junior']);
  expect(paths('ـَـ')).toEqual([]);
});

const pump = {
  id: 'pump',
  name: { en: 'Pump', ar: 'منفاخ' },
  colors: [{ key: '' }],
  variants: [{ color: '', sku: 'PUMP', stock: 5 }],
};
const whistle = {
  id: 'whistle',
  name: { en: 'Whistle', ar: 'صافرة' },
  colors: [{ key: 'black' }, { key: 'white' }],
  variants: [
    { sku: 'WH-BL', color: 'black', stock: 0 },
    { sku: 'WH-WH', color: 'white', stock: 5 },
  ],
};
const inventory = { PUMP: 1, 'WH-BL': 1, 'WH-WH': 0 };
const cards = (products, lang, sort) =>
  catalogCards(
    products,
    { colors: [], sizes: [], inStock: true, q: '' },
    sort,
    (name) => name[lang],
    inventory,
  ).map(({ product, color }) => [product.id, color]);

it('orders available accessories by the selected language and preserves a single default variant', () => {
  const gear = [whistle, pump];
  expect(cards(gear, 'en', 'name-asc')).toEqual([
    ['pump', ''],
    ['whistle', 'black'],
  ]);
  expect(cards(gear, 'ar', 'name-asc')).toEqual([
    ['whistle', 'black'],
    ['pump', ''],
  ]);
  expect(cards(gear, 'ar', 'featured')).toEqual(cards([pump, whistle], 'en', 'featured'));
});

it('keeps comparison choices distinct from the remaining in-stock variants', () => {
  expect(getCompareAction(whistle, inventory)).toEqual({ type: 'choose-options', variant: null });
  expect(getCompareAction(pump, inventory)).toEqual({ type: 'add', variant: pump.variants[0] });
  expect(getCompareAction(pump, {})).toEqual({ type: 'unavailable', variant: null });
  expect(getCompareAction({ id: pump.id }, inventory)).toEqual({
    type: 'unavailable',
    variant: null,
  });
});

it('does not preselect a swatch for a name-only query without an active color filter', () => {
  const black = { key: 'black', name: { en: 'Black', ar: 'أسود' } };
  const white = { key: 'white', name: { en: 'White', ar: 'أبيض' } };
  const item = { ...whistle, colors: [black, white] };
  expect(searchColor(item, 'Whistle')).toBeUndefined();
  expect(searchColor(item, 'صافرة أَبْيَض')).toBe(white);
  expect(searchColor(item, 'صافرة أَبْيَض', ['Black'])).toBe(black);
});

it('checks the normalized destination before returning from sign-in to a product or program', () => {
  const plan = '/online-training/bodyweight-work?plan=three-months';
  expect(safeInternalReturnPath(encodeURIComponent('/account/..' + plan), '/cart')).toBe(plan);
  expect(safeInternalReturnPath('/shop/%2e%2e/private', '/cart')).toBe('/cart');
  expect(safeInternalReturnPath('/checkout/%2e%2e//other.example', '/cart')).toBe('/cart');
  expect(safeInternalReturnPath('/products/../accounting', '/cart')).toBe('/cart');
});
