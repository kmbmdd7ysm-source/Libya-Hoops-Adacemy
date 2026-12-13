import { renderHook, act, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { useCatalogParams } from '../src/hooks/useCatalogParams';
import { useWishlist } from '../src/hooks/useWishlist';
import { useRecentlyViewed } from '../src/hooks/useRecentlyViewed';
import { useSectionAnchor } from '../src/hooks/useSectionAnchor';
import { recommend } from '../src/utils/recommendations';
import { formatDate, formatPrice } from '../src/utils/format';
import { publicShareUrl, share } from '../src/utils/sharing';
import { catalogCards, productLink, rememberChoice, savedChoice } from '../src/utils/catalog';
import { useTrainingOffers, withTrainingOffer } from '../src/services/trainingOffers';
import { createPreferenceSync } from '../src/services/sync/commercePreferenceSync';
import { createCustomerSync } from '../src/services/sync/customerSync';
import { mergeCart } from '../src/services/sync/protocol';
import { mapError } from '../src/utils/errors';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
});
const router = (path) =>
  function TestRoute({ children }) {
    return <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>;
  };
it('filters track the URL when going back to an earlier search', async () => {
  const { result } = renderHook(() => ({ params: useCatalogParams(), navigate: useNavigate() }), {
    wrapper: router('/shop?color=black'),
  });
  act(() => result.current.params[1](new URLSearchParams('color=white&size=L')));
  await waitFor(() => expect(result.current.params[0].get('size')).toBe('L'));
  act(() => {
    result.current.navigate(-1);
  });
  await waitFor(() => expect(result.current.params[0].toString()).toBe('color=black'));
});
it('an unrelated or absent anchor never steals focus, but a shared section is focused once', async () => {
  const el = document.createElement('div');
  el.id = 'info-size';
  el.tabIndex = -1;
  el.scrollIntoView = vi.fn();
  document.body.appendChild(el);
  try {
    const { result } = renderHook(
      () => {
        useSectionAnchor('info-');
        return useNavigate();
      },
      { wrapper: router('/help#other') },
    );
    act(() => {
      result.current('/help#info-missing');
    });
    expect(el.scrollIntoView).not.toHaveBeenCalled();
    act(() => {
      result.current('/help#info-size');
    });
    await waitFor(() => expect(el).toHaveFocus());
    expect(el.scrollIntoView).toHaveBeenCalledTimes(1);
  } finally {
    el.remove();
  }
});
it('a route mounted without an account provider starts with empty lists', () => {
  const { result } = renderHook(() => [useWishlist(), useRecentlyViewed()]);
  const [wish, recent] = result.current;
  wish.toggle('p');
  recent.record('p');
  expect(wish.has('p')).toBe(false);
  expect(wish.ids).toEqual([]);
  expect(recent.ids).toEqual([]);
});
it('recommendations omit the current item and sold stock without modifying the source list', () => {
  const current = { id: 'base', category: 'tee', collection: 'win', tags: ['court'] };
  const related = { id: 'related', category: 'tee', collection: 'win', tags: ['court'] };
  const list = [
    current,
    { id: 'sold', availability: 'sold-out' },
    { id: 'z' },
    { id: 'a' },
    { id: 'hot', bestSeller: true, newArrival: true },
    related,
  ];
  expect(
    recommend(list, { current, cart: [{ id: 'hot' }], wishlist: ['hot'], recent: ['hot'] }).map(
      (p) => p.id,
    ),
  ).toEqual(['related', 'hot', 'a', 'z']);
  expect(list.map((v) => v.id)).toEqual(['base', 'sold', 'z', 'a', 'hot', 'related']);
  expect(recommend([])).toEqual([]);
});
it('dates handle absent, invalid and localized values and prices retain currency isolation', () => {
  expect(formatDate('')).toBe('');
  expect(formatDate('invalid')).toBe('invalid');
  expect(formatDate('2026-05-12T12:00:00Z', 'unknown')).toContain('May');
  expect(formatDate('2026-05-12T12:00:00Z', 'ar')).toMatch(/[ء-ي]/);
  expect(formatPrice(22.22)).toBe('$22.22');
  expect(formatPrice(20, 'ar', 'LYD')).toContain('د.ل');
});
const product = {
  id: 'tee',
  category: 'clothing',
  subcategory: 't-shirts',
  slug: 'win',
  name: { en: 'Win', ar: 'فوز' },
  price: 20,
  colors: [{ key: 'white' }, { key: 'black' }],
  sizes: ['M', 'L'],
  variants: [
    { color: 'white', size: 'M', sku: 'w', stock: 5 },
    { color: 'black', size: 'L', sku: 'b', stock: 5 },
  ],
};
const find = (patch = {}, sort = 'featured', items = [product]) =>
  catalogCards(
    items,
    { q: '', sizes: [], colors: [], ...patch },
    sort,
    (n) => n.en,
    { w: 0, b: 2 },
    (v) => v * 9,
  );
it('central availability, translated search, color, size and converted price must match the same variant', () => {
  const filters = {
    q: ' فوز ',
    inStock: true,
    priceMin: '180',
    priceMax: '180',
    sizes: ['L'],
    colors: ['black'],
  };
  expect(find(filters).map((c) => c.color)).toEqual(['black']);
  for (const patch of [
    { sizes: ['M'] },
    { priceMax: '179' },
    { priceMin: '181' },
    { colors: ['white'] },
    { q: 'missing' },
    { bestOnly: true },
    { newOnly: true },
    { category: 'accessories' },
  ])
    expect(find({ ...filters, ...patch })).toEqual([]);
});
it('price sorting leaves preview items last and handles ascending, descending and newest ordering', () => {
  const preview = { ...product, id: 'preview', price: 1, comingSoon: true };
  const fresh = { ...product, id: 'new', price: 15, newArrival: true, name: { en: 'Ace' } };
  const rows = [product, preview, fresh];
  const ids = (sort, patch = {}) =>
    find({ colors: ['black'], ...patch }, sort, rows).map((c) => c.product.id);
  expect(ids('price-asc')).toEqual(['new', 'tee', 'preview']);
  expect(ids('price-desc')).toEqual(['tee', 'new', 'preview']);
  expect(ids('newest')[0]).toBe('new');
  expect(ids('name-desc').at(-1)).toBe('new');
  expect(ids('featured', { inStock: true })).not.toContain('preview');
  expect(ids('featured', { collection: 'training' })).not.toContain('preview');
});
it('choices are scoped by list and user and product links only carry recognized options', () => {
  rememberChoice('wish', 'tee', 'a', 'white', 'M');
  expect(savedChoice('wish', 'tee', 'a')).toEqual({ color: 'white', size: 'M' });
  expect(savedChoice('wish', 'tee', 'b')).toEqual({});
  expect(savedChoice('compare', 'tee', 'a')).toEqual({});
  expect(productLink(product, 'unknown', 'unknown')).toBe('/products/win');
  expect(productLink(product, 'white', 'M')).toBe('/products/win?color=white&size=M');
});
const url = publicShareUrl(
  'https://academy.example',
  { pathname: '/products/win', search: '?order=private', hash: '#session' },
  { color: 'black', size: 'L' },
);
it.each(['whatsapp', 'facebook', 'x'])(
  'only public choices travel in a %s share',
  async (method) => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await share({ title: 'تدريب & ملابس', method, url });
    expect(url).toBe('https://academy.example/products/win?color=black&size=L');
    const [target, tab, policy] = open.mock.calls[0];
    expect(decodeURIComponent(target)).toContain(url);
    expect(tab).toBe('_blank');
    expect(policy).toBe('noopener,noreferrer');
  },
);
it('cancelled sharing never copies a link without a second explicit action', async () => {
  const cancel = new DOMException('Cancelled', 'AbortError');
  const copy = vi.fn();
  vi.stubGlobal('navigator', {
    share: vi.fn().mockRejectedValue(cancel),
    clipboard: { writeText: copy },
  });
  await expect(share({ method: 'native', url })).rejects.toBe(cancel);
  expect(copy).not.toHaveBeenCalled();
  await share({ method: 'copy', url });
  expect(copy).toHaveBeenCalledWith(url);
});
const reply = (data) => ({ ok: true, json: async () => data });
it('a partial or withdrawn training offer no longer confirms purchase after reconnect', async () => {
  const program = { id: 'ot1', purchaseOptions: [{ id: 'monthly' }, { id: 'annual' }] };
  const offer = {
    publicId: 'LHA-ONLINE-OT1',
    currency: 'USD',
    price: 15,
    tiers: { monthly: 15, annual: 140 },
  };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(reply({ offers: [null, offer] }))
      .mockResolvedValueOnce(reply({ offers: [{ ...offer, tiers: { monthly: 15 } }] }))
      .mockResolvedValueOnce(reply({})),
  );
  const { result } = renderHook(useTrainingOffers);
  await waitFor(() => expect(withTrainingOffer(program, result.current).centralOffer).toBe(true));
  expect(withTrainingOffer(program, result.current).purchaseOptions[1].price).toBe(140);
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await waitFor(() => expect(withTrainingOffer(program, result.current).centralOffer).toBe(false));
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await waitFor(() => expect(result.current).toBeNull());
});
it('a successful preference update is not resent if the local receipt cannot be stored', async () => {
  const request = vi.fn(async (_key, opts, fn) => fn());
  vi.stubGlobal('navigator', { onLine: true, locks: { request } });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply({ preferred_currency: 'LYD' })));
  const sync = createPreferenceSync('receipt-test', vi.fn());
  sync.stage({ preferredCurrency: 'LYD' });
  const write = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (k, v) {
    if (k.endsWith(':saved')) throw Error('quota');
    return write.call(this, k, v);
  });
  try {
    await sync.sync();
    await sync.sync();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sync.pending()).toEqual({});
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    sync.close();
  }
});
it('an empty revision can be refreshed before the account owns any lists', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply({ version: 0 })));
  const status = vi.fn();
  const sync = createCustomerSync('no-lists', {}, { apply: vi.fn(), status });
  try {
    await sync.sync();
    await sync.sync();
    expect(status).toHaveBeenLastCalledWith('synced');
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    sync.close();
  }
});
it('older cart lines without a quantity count as one per addition', () => {
  const line = { id: 'tee', key: 'black:L', price: 20 };
  expect(mergeCart([line], [line]).items[0].quantity).toBe(2);
});
it('production errors omit diagnostic content', () => {
  vi.stubEnv('DEV', false);
  expect(mapError(Error('internal note')).debug).toBeUndefined();
});
