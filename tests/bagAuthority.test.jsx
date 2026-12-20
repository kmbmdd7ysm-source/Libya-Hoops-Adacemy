import { act, renderHook, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CartProvider, useCart } from '../src/context/CartContext';
import { readScoped, writeScoped } from '../src/services/sync/storage';
import useBagQuote, { lineTotal } from '../src/hooks/useBagQuote';
import {
  inventoryState,
  stockOf,
  inventoryPrice,
  useCatalogInventory,
} from '../src/hooks/useCatalogInventory';
import { quantityLimit, quotedPrice, readCartLines, trainingPrice } from '../src/utils/cartLines';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({
    currency: 'USD',
    countryCode: 'LY',
    convert: (value) => value,
    rateReady: true,
    usdToLydRate: 9,
  }),
}));
vi.mock('../src/context/LanguageContext', () => ({
  useLanguage: () => ({ lang: 'en', t: { common: { free: 'Free' } }, pick: (value) => value.en }),
}));
const shirt = {
  type: 'product',
  sku: 'LHA-TEE-WIN-BL-L',
  key: 'tee:L',
  id: 'tee',
  price: 20,
  maxStock: 5,
  quantity: 5,
};
const stock = (available, price = 22, sku = shirt.sku) =>
  Response.json({ authority: 'center-vision', variants: [{ sku, available, price }] });
const mount = () =>
  renderHook(() => ({ cart: useCart(), quote: useBagQuote() }), { wrapper: CartProvider });
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 503 })),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([0, 1, 5, undefined])(
  'never reduces an existing selection on ADD at local cap %s',
  (maxStock) => {
    const line = { ...shirt, sku: undefined };
    writeScoped('lha-cart', null, [line]);
    const { result } = mount();
    act(() => result.current.cart.addItem({ ...line, quantity: 1, maxStock }));
    expect(result.current.cart.count).toBe(5);
    expect(readScoped('lha-cart', null, [])[0].quantity).toBe(result.current.cart.count);
  },
);

it.each([null, undefined, 'NaN', '1e4', -1, '', [], ['18.50'], {}, 0, 1e14])(
  'never prices an untrusted value %j as a free line',
  (price) => {
    const convert = vi.fn();
    expect(quotedPrice(price)).toBeNull();
    expect(lineTotal({ ...shirt, price }, 'USD', convert)).toBeNull();
    expect(convert).not.toHaveBeenCalled();
  },
);
it('keeps valid siblings and the identity of a line needing a refreshed quote', () => {
  expect(quantityLimit({ ...shirt, maxStock: NaN })).toBe(0);
  expect(readCartLines([{ ...shirt, price: 'bad', quantity: -1 }])).toEqual([]);
  expect(
    lineTotal(shirt, 'USD', () => {
      throw TypeError('invalid conversion');
    }),
  ).toBeNull();
  expect(() =>
    lineTotal(shirt, 'USD', () => {
      throw Error('unexpected conversion failure');
    }),
  ).toThrow('unexpected conversion failure');
  const lines = readCartLines([
    { ...shirt, price: 'old' },
    { ...shirt, sku: 'A', key: 'A', price: '19.95' },
  ]);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toEqual({ ...shirt, price: null });
  expect(lineTotal(lines[1], 'USD', Number)).toBe(99.75);
  expect(lineTotal(lines[1], 'USD', () => null)).toBeNull();
  expect(
    lineTotal(lines[1], 'USD', () => {
      throw RangeError('overflow');
    }),
  ).toBeNull();
});

it('recovers the exact training tier, never a neighboring price', () => {
  const line = { type: 'training', id: 'ot1', purchaseOption: 'annual' };
  const offer = {
    currency: 'USD',
    tiers: { monthly: 10, annual: 99 },
    availablePeriods: ['annual'],
  };
  const offers = new Map([['LHA-ONLINE-OT1', offer]]);
  expect(trainingPrice(line, offers)).toBe(99);
  expect(trainingPrice({ ...line, purchaseOption: 'monthly' }, offers)).toBeNull();
  expect(trainingPrice({ ...line, purchaseOption: null }, offers)).toBeNull();
  expect(trainingPrice(line, new Map())).toBeNull();
});

it('preserves unpriced lines while awaiting matching authoritative inventory and expiry', async () => {
  const pending = Promise.withResolvers();
  fetch.mockReturnValueOnce(pending.promise);
  writeScoped('lha-cart', null, [{ ...shirt, price: null }]);
  const { result } = mount();
  expect(result.current.quote).toMatchObject({
    priced: false,
    displaySubtotal: null,
    displayTotal: null,
  });
  expect(result.current.quote.money(result.current.quote.displaySubtotal)).toBe(
    'Price unavailable',
  );
  await act(async () => {
    pending.resolve(stock(5));
  });
  await waitFor(() => expect(result.current.quote.priced).toBe(true));
  expect(result.current.quote.displaySubtotal).toBe(110);
  expect(inventoryPrice(shirt, result.current.cart.inventorySnapshot)).toBe(22);
  expect(stockOf(shirt, result.current.cart.inventorySnapshot)).toBe(5);
  expect(result.current.cart.rawItems[0].price).toBeNull();
  for (const response of [stock(0), stock(5, 22, 'ANOTHER-SKU')]) {
    fetch.mockResolvedValueOnce(response);
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current.quote.priced).toBe(false);
    expect(result.current.cart.count).toBe(5);
    act(() => result.current.cart.updateQuantity(shirt.key, 6));
    expect(result.current.cart.count).toBe(5);
  }
});

it('expires the last good stock after a failed poll and accepts the next full snapshot', async () => {
  vi.useFakeTimers();
  fetch.mockResolvedValueOnce(stock(4));
  const hook = renderHook(() => useCatalogInventory());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(inventoryState(null)).toBe('unknown');
  expect(inventoryState(hook.result.current)).toBe('fresh');
  expect(inventoryPrice(shirt, hook.result.current)).toBe(22);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(135001);
  });
  expect(inventoryState(hook.result.current)).toBe('stale');
  expect(stockOf(shirt, hook.result.current)).toBe(0);
  expect(inventoryPrice(shirt, hook.result.current)).toBeNull();
  fetch.mockResolvedValueOnce(stock(5, 18));
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(inventoryPrice(shirt, hook.result.current)).toBe(18);
});

it('prices a recovered training plan using exactly the selected central tier', async () => {
  fetch.mockResolvedValueOnce(
    Response.json({
      offers: [{ publicId: 'LHA-ONLINE-OT1', currency: 'USD', tiers: { monthly: 19, annual: 99 } }],
    }),
  );
  const plan = {
    type: 'training',
    id: 'ot1',
    key: 'ot1-annual',
    purchaseOption: 'annual',
    price: null,
    quantity: 1,
  };
  writeScoped('lha-cart', null, [plan]);
  const { result } = mount();
  expect(result.current.quote.priced).toBe(false);
  await waitFor(() => expect(result.current.quote.displayTotal).toBe(99));
  expect(result.current.cart.rawItems).toEqual([plan]);
});

it('uses the freshest central ceiling for another addition even if the caller holds older data', async () => {
  writeScoped('lha-cart', null, [shirt]);
  fetch.mockResolvedValueOnce(stock(6, 21));
  const { result } = mount();
  await waitFor(() => expect(result.current.cart.items[0].maxStock).toBe(6));
  act(() => result.current.cart.addItem({ ...shirt, quantity: 4, maxStock: 1 }));
  expect(result.current.cart.items[0]).toMatchObject({ price: 21, quantity: 6 });
  fetch.mockResolvedValueOnce(
    Response.json({ authority: 'center-vision', variants: [{ sku: shirt.sku, available: 7 }] }),
  );
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  act(() => result.current.cart.addItem({ ...shirt, price: 21, quantity: 1 }));
  expect(result.current.cart.count).toBe(7);
});

it('keeps the selected program without charging its old cart price when central availability is lost', async () => {
  const plan = {
    type: 'training',
    id: 'ot1',
    key: 'ot1-annual',
    purchaseOption: 'annual',
    price: 400,
    quantity: 1,
  };
  writeScoped('lha-cart', null, [plan]);
  fetch.mockResolvedValueOnce(
    Response.json({
      offers: [
        {
          publicId: 'LHA-ONLINE-OT1',
          currency: 'USD',
          price: 19,
          tiers: { monthly: 19, annual: 99 },
        },
      ],
    }),
  );
  const { result } = mount();
  expect(result.current.quote.priced).toBe(false);
  await waitFor(() => expect(result.current.quote.displayTotal).toBe(99));
  act(() => window.dispatchEvent(new Event('offline')));
  expect(result.current.cart.items[0].price).toBeNull();
  expect(result.current.quote.priced).toBe(false);
  expect(result.current.cart.rawItems).toEqual([plan]);
});
