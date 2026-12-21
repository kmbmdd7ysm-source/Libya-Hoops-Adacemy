import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { renderHook, act, waitFor, cleanup } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import {
  Money,
  roundLydPrice,
  getAccessibleMoneyLabel,
  sumMoney,
  convertPrice,
} from '../src/services/money';
import { mergeIdLists, mergeCartSnapshots, mergeRecent } from '../src/services/sync/protocol';
import {
  checkoutAttempt,
  completeCheckoutAttempt,
  cashOrderIdentity,
} from '../src/services/checkoutSession';
import { useOrderHistory } from '../src/hooks/useOrderHistory';
import { CommerceProvider, useCommerce } from '../src/context/CommerceContext';
import useBagQuote from '../src/hooks/useBagQuote';
import { usePaymentMethods, isPaymentsConfigured } from '../src/utils/payments';
import { errorText } from '../src/utils/errors';
const m = vi.hoisted(() => ({
  user: null,
  orders: vi.fn(),
  profile: vi.fn(),
  save: vi.fn(),
  items: [],
  shipping: true,
}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: m.user }) }));
vi.mock('../src/services/orders', () => ({ getMyOrders: m.orders }));
vi.mock('../src/services/sync/cloudState', () => ({
  fetchProfile: m.profile,
  updateCommercePreferences: m.save,
}));
vi.mock('../src/context/CartContext', () => ({
  useCart: () => ({
    items: m.items,
    subtotal: m.items.reduce((s, x) => s + x.price * x.quantity, 0),
    hasPhysical: m.shipping,
  }),
}));
vi.mock('../src/context/LanguageContext', () => ({
  useLanguage: () => ({ lang: 'en', pick: (x) => x.en, t: { common: { free: 'Free' } } }),
}));
const gate = () => Promise.withResolvers();
const response = (data) => ({ ok: true, json: async () => data });
const mount = (fn) => renderHook(fn, { wrapper: CommerceProvider });
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  m.user = null;
  m.shipping = true;
  m.items = [];
  history.replaceState(null, '', '/');
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) =>
      response(url === '/api/geo' ? { country: 'LY' } : { ok: true, usdToLydRate: 10 }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it.each([0, -1, NaN, Infinity, '', 'missing'])(
  'rejects unusable exchange rate %s both directions',
  (rate) => {
    expect(() => Money.fromMajor(10, 'USD').convert('LYD', rate)).toThrow(/exchange/);
    expect(() => Money.fromMajor(10, 'LYD').convert('USD', rate)).toThrow(/exchange/);
  },
);
it('keeps monetary labels distinct in both languages', () => {
  expect(roundLydPrice(NaN)).toBeNaN();
  expect(sumMoney([Money.fromMajor(1.25), 0.05]).minorUnits).toBe(130);
  for (const lang of ['en', 'ar']) {
    expect(getAccessibleMoneyLabel(NaN, 'LYD', lang)).toContain(
      lang === 'ar' ? 'غير متاح' : 'unavailable',
    );
    expect(getAccessibleMoneyLabel(21, 'LYD', lang)).toContain(
      lang === 'ar' ? '25 دينار' : '25 Libyan',
    );
    expect(getAccessibleMoneyLabel(21, 'USD', lang)).toContain(
      lang === 'ar' ? 'دولار' : 'US dollars',
    );
  }
  expect(convertPrice(90, 'LYD', 'USD', 9)).toBe(10);
  expect(errorText({ status: 429 }, 'unavailable-locale')).toBe(errorText({ status: 429 }, 'en'));
});
it('merges dated references without repeating the latest copy or missing older string IDs', () => {
  const now = Date.now(),
    a = { id: 'a', timestamp: now },
    b = { id: 'b', viewedAt: now - 10 };
  expect(mergeIdLists([a, b, null, 'old'], [a, {}]).map((x) => x.id)).toEqual(['a', 'b', 'old']);
  expect(mergeRecent([a, b, null, 'old'], [], now).map((x) => x.id)).toEqual(['a', 'b']);
  expect(mergeCartSnapshots([{}, null, { key: 'k', id: 'a' }])).toEqual([{ key: 'k', id: 'a' }]);
});
const info = {
  customer: { name: 'Test', email: 'buyer@example.invalid' },
  items: [{ sku: 'S1', quantity: 2 }],
  shipping: { line1: 'Test', country: 'LY' },
};
it('keeps one active cash attempt across simultaneous checkouts and delayed confirmations', async () => {
  const intent = cashOrderIdentity(info);
  const attempts = await Promise.all(
    Array.from({ length: 12 }, (_, index) =>
      checkoutAttempt({ index }, 'alice', null, null, intent),
    ),
  );
  expect(new Set(attempts.map((a) => a.id)).size).toBe(1);
  const first = attempts[0];
  expect(await completeCheckoutAttempt('alice', first)).toBe(true);
  const next = await checkoutAttempt({ index: 0 }, 'alice', null, null, intent);
  expect(next.id).not.toBe(first.id);
  expect(await completeCheckoutAttempt('alice', first)).toBe(false);
  const again = await checkoutAttempt({ index: 0 }, 'alice', null, null, intent);
  expect(again.id).toBe(next.id);
  expect(await completeCheckoutAttempt('alice', next)).toBe(true);
});
it('keeps retries apart between accounts even when the cart is identical', async () => {
  const [a, b] = await Promise.all(['alice', 'bob'].map((uid) => checkoutAttempt(info, uid)));
  expect(a.id).not.toBe(b.id);
  expect((await checkoutAttempt(info, 'bob', b)).id).toBe(b.id);
  expect(await completeCheckoutAttempt('alice', a)).toBe(true);
  expect((await checkoutAttempt(info, 'bob')).id).toBe(b.id);
});
it('keeps the checkout key in this tab if the database is unavailable', async () => {
  vi.stubGlobal('indexedDB', undefined);
  const a = await checkoutAttempt(info, 'alice');
  expect((await checkoutAttempt(info, 'alice')).id).toBe(a.id);
  expect(await completeCheckoutAttempt('alice', a)).toBe(true);
  expect((await checkoutAttempt(info, 'alice')).id).not.toBe(a.id);
});
const past = { state: 'ready', orders: [{ id: 'old' }] };
it.each([401, 403, 409, 503])('order history handles a %i when reconnecting', async (status) => {
  m.orders
    .mockResolvedValueOnce(past)
    .mockRejectedValueOnce({ status })
    .mockResolvedValueOnce({ state: 'ready', orders: [{ id: 'new' }] });
  const h = renderHook(() => useOrderHistory('alice'));
  await waitFor(() => expect(h.result.current[0].orders).toEqual(past.orders));
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(h.result.current[0].state).toBe(status === 503 ? 'partial' : 'error'));
  expect(h.result.current[0].orders).toEqual(status === 503 ? past.orders : []);
  act(() => h.result.current[1]());
  await waitFor(() => expect(h.result.current[0].orders).toEqual([{ id: 'new' }]));
});
it('coalesces order reads and discards a previous account reply after logout', async () => {
  const a = gate(),
    b = gate();
  m.orders
    .mockImplementationOnce(() => a.promise)
    .mockImplementationOnce(() => b.promise)
    .mockResolvedValue(past);
  const h = renderHook((id) => useOrderHistory(id), { initialProps: 'a' });
  act(() => {
    for (let i = 0; i < 12; i++) window.dispatchEvent(new Event('online'));
  });
  expect(m.orders).toHaveBeenCalledTimes(1);
  await act(async () => a.resolve(past));
  expect(m.orders).toHaveBeenCalledTimes(2);
  h.rerender(null);
  await act(async () => b.resolve(past));
  expect(h.result.current[0].orders).toEqual([]);
  expect(h.result.current[0].state).toBe('idle');
});
it('a late location estimate cannot replace a manually selected display currency', async () => {
  const g = gate();
  fetch.mockImplementation(async (url) =>
    url === '/api/geo' ? g.promise : response({ ok: true, usdToLydRate: 10 }),
  );
  const h = mount(useCommerce);
  act(() => window.dispatchEvent(new Event('pointerdown')));
  act(() => h.result.current.setCurrency('USD'));
  await act(async () => g.resolve(response({ country: 'LY' })));
  expect(h.result.current.currency).toBe('USD');
  expect(h.result.current.format(20)).toContain('$20.00');
});
it('delayed first interaction chooses the local currency and an authoritative rate', async () => {
  const h = mount(useCommerce);
  act(() => window.dispatchEvent(new Event('keydown')));
  await waitFor(() => expect(h.result.current.currency).toBe('LYD'));
  expect(h.result.current.convert(20)).toBe(200);
  expect(h.result.current.format(20, 'ar')).toContain('200');
});
it('switching accounts separates a late preference refresh from guest and customer selections', async () => {
  const a = gate();
  m.user = { id: 'a' };
  m.profile
    .mockImplementationOnce(() => a.promise)
    .mockResolvedValueOnce({ preferred_currency: 'LYD', preferred_country: 'LY' });
  const h = mount(useCommerce);
  m.user = { id: 'b' };
  h.rerender();
  await waitFor(() => expect(h.result.current.preferenceStatus).toBe('synced'));
  await act(async () => a.resolve({ preferred_currency: 'USD', preferred_country: 'US' }));
  expect(h.result.current.currency).toBe('LYD');
  expect(h.result.current.countryCode).toBe('LY');
  m.user = null;
  h.rerender();
  expect(h.result.current.currency).toBe('USD');
});
it('coalesces logged-in changes and records the server acknowledgement', async () => {
  m.user = { id: 'member' };
  m.profile.mockResolvedValue({ preferredCurrency: 'USD', preferredCountry: 'US' });
  m.save.mockResolvedValue({ preferred_currency: 'LYD', preferred_country: 'LY' });
  const h = mount(useCommerce);
  await waitFor(() => expect(h.result.current.preferenceStatus).toBe('synced'));
  act(() => {
    h.result.current.setCountryCode('LY');
    h.result.current.setCurrency('LYD');
  });
  await waitFor(() => expect(m.save).toHaveBeenCalledTimes(1), { timeout: 3000 });
  expect(m.save.mock.calls[0][1]).toEqual({ preferredCurrency: 'LYD', preferredCountry: 'LY' });
  await waitFor(() => expect(h.result.current.preferenceStatus).toBe('synced'));
});
it.each([
  [69.99, 2, 71.99],
  [70, 0, 70],
  [70.01, 0, 70.01],
])('validates the free delivery boundary at %s', async (price, shipping, total) => {
  m.items = [{ price, quantity: 1 }];
  const h = mount(() => useBagQuote('LY'));
  await waitFor(() => expect(h.result.current.totalLabel).toBe('$' + total.toFixed(2)));
  expect(h.result.current.displayTotal).toBe(total);
  expect(h.result.current.displayShipping).toBe(shipping);
});
it('distinguishes unavailable international delivery from digital training', async () => {
  m.items = [{ price: 20, quantity: 2 }];
  const h = mount(() => useBagQuote('US'));
  expect(h.result.current.displayTotal).toBeNull();
  expect(h.result.current.shippingLabel).toBe('Libya only');
  m.shipping = false;
  h.rerender();
  expect(h.result.current.shippingLabel).toBe('No shipping needed');
  expect(h.result.current.displayTotal).toBe(40);
});
it('removes electronic checkout when payment confirmation is unavailable', async () => {
  fetch
    .mockResolvedValueOnce(response({ methods: ['international_card'] }))
    .mockResolvedValueOnce(response({ methods: 'unconfirmed' }));
  const h = renderHook(usePaymentMethods);
  await waitFor(() => expect(isPaymentsConfigured(h.result.current)).toBe(true));
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(isPaymentsConfigured(h.result.current)).toBe(false));
});
