import { expect, it, vi, afterEach, beforeEach } from 'vitest';
import { share } from '../src/utils/sharing';
import { getSearchSuggestions, searchSite, searchColor } from '../src/utils/search';
import { catalogCards } from '../src/utils/catalog';
import { safeInternalReturnPath } from '../src/utils/safeReturnPath';
import { contactAttempt, finishContactAttempt } from '../src/services/contactAttempt';
import { validateRegistrationInput } from '../src/services/eventRegistrations';
import { retryPendingFormspree, sendFormspree } from '../src/services/formspree';
import {
  readCheckoutDraft,
  readCheckoutCart,
  pendingGuestCart,
} from '../src/services/checkoutSession';
import {
  selectTrackingScope,
  rememberTrackingEmail,
  trackingEmail,
  forgetTrackingEmail,
} from '../src/services/orderVerification';
import {
  getOrderDetails,
  lookupGuestOrder,
  writeLocalOrders,
  readLocalOrders,
} from '../src/services/orders';
vi.mock('../src/data/coaches', () => ({
  availableCoaches: () => [
    { name: { en: 'Academy coach', ar: 'مدرب تجريبي' }, slug: 'fixture-coach' },
  ],
}));
vi.mock('../src/data/events', () => ({
  publishedEvents: () => [
    { title: { en: 'Academy camp', ar: 'معسكر تجريبي' }, slug: 'fixture-event', id: 'ev11' },
  ],
}));
const email = 'buyer@example.invalid',
  number = 'LH-ORD-0000153';
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('returns available coaches and events in both suggestions and the Arabic search index', () => {
  expect(getSearchSuggestions('تجريبي').map((x) => x.type)).toEqual(
    expect.arrayContaining(['coach', 'event']),
  );
  const found = searchSite('تَجْرِيبِي');
  expect(found.coaches).toHaveLength(1);
  expect(found.events).toHaveLength(1);
  const white = { key: 'wh', name: { en: 'White', ar: 'أبيض' } },
    black = { key: 'bl', name: { en: 'Black', ar: 'أسود' } };
  expect(searchColor({ colors: [white, black] }, 'أبيض', ['Black'])).toEqual(black);
  expect(catalogCards([{ subcategory: 'caps' }], { q: '', collection: 'essentials' })).toEqual([]);
});
it('does not retain an unparseable return destination', () => {
  const Original = URL;
  vi.stubGlobal(
    'URL',
    class extends Original {
      constructor() {
        super('https://example.invalid');
        throw new Error('Unavailable');
      }
    },
  );
  expect(safeInternalReturnPath('/cart', '/shop')).toBe('/shop');
});
it('expires abandoned checkout data, including invalid future timestamps', () => {
  const item = { id: 'tee', key: 'tee', quantity: 1 };
  sessionStorage.setItem('lha-checkout-form:guest', '{');
  expect(readCheckoutDraft(null)).toBeNull();
  const expires = Date.now() + 86400000;
  sessionStorage.setItem('lha-checkout-form:guest', JSON.stringify({ form: { email }, expires }));
  sessionStorage.setItem('lha-cart-handoff:member', JSON.stringify({ cart: [item], expires }));
  sessionStorage.setItem('lha-checkout-sign-in', JSON.stringify(expires));
  localStorage.setItem('lha-cart:guest', JSON.stringify([item]));
  expect(readCheckoutDraft(null)).toBeNull();
  expect(pendingGuestCart('member')).toEqual([]);
  expect(readCheckoutCart('member')).toEqual([]);
  expect(readCheckoutCart(null)).toEqual([item]);
});
it('retires old guest verification and allows removal of one receipt without erasing another', () => {
  sessionStorage.setItem('lha-order-verification:' + number, 'old');
  selectTrackingScope(null);
  expect(sessionStorage.getItem('lha-order-verification:' + number)).toBeNull();
  const other = 'LH-ORD-0000154';
  rememberTrackingEmail(null, number, email);
  rememberTrackingEmail(null, other, email);
  rememberTrackingEmail(null, number, 'second@example.invalid');
  expect(trackingEmail(null, number)).toBe('second@example.invalid');
  forgetTrackingEmail(null, number);
  expect(trackingEmail(null, number)).toBe('');
  expect(trackingEmail(null, other)).toBe(email);
});
it('handles unavailable and exhausted order storage without claiming persistence', () => {
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(readLocalOrders().error.message).toBe('storage_unavailable');
  spy.mockImplementationOnce(() => {});
  expect(writeLocalOrders([]).ok).toBe(false);
});
it('distinguishes an empty, obsolete, unverified and missing receipt', async () => {
  expect((await lookupGuestOrder('', email)).state).toBe('invalid');
  expect((await lookupGuestOrder('LHA00001', email)).state).toBe('not-found');
  expect((await getOrderDetails({ orderNumber: number })).state).toBe('verification-required');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json([])));
  expect((await getOrderDetails({ orderNumber: number, userId: 'user' })).state).toBe('not-found');
});
it('checks a guest order receipt against the requested order before displaying it', async () => {
  const row = {
    publicId: number,
    orderDate: '2026-12-01',
    currencyCode: 'USD',
    status: 'CONFIRMED',
    lines: [{ description: 'Tee', quantity: 1, unitPrice: 10, lineTotal: 10 }],
    subtotal: 10,
    shippingTotal: 0,
    total: 10,
  };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ order: row }))
      .mockResolvedValueOnce(Response.json({ order: row })),
  );
  const result = await getOrderDetails({ orderNumber: number, email });
  expect(result.state).toBe('success');
  expect(result.order.total).toBe(10);
  expect((await lookupGuestOrder('LH-ORD-0000291', email)).state).toBe('error');
});
it('does not submit an invalid event email or retry a rejected inquiry as a success', async () => {
  expect(() => validateRegistrationInput({ customerName: 'User', email: 'invalid' })).toThrow(
    'invalid_registration_email',
  );
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ok: false })));
  localStorage.setItem('lha-formspree-retry-v3', '{');
  await retryPendingFormspree();
  await expect(sendFormspree({ email })).rejects.toThrow('provider_rejected');
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('reuses a volatile contact identity on browsers without digest storage', async () => {
  vi.stubGlobal('crypto', { randomUUID: vi.fn(() => 'volatile') });
  const key = await contactAttempt({ email });
  expect(await contactAttempt({ email })).toBe(key);
  expect(crypto.randomUUID).toHaveBeenCalledTimes(1);
  finishContactAttempt(key);
  vi.stubGlobal('crypto', {});
  expect(await contactAttempt({ email })).toBeNull();
});
it('sends only the chosen public route to the native share sheet', async () => {
  const native = vi.fn();
  vi.stubGlobal('navigator', { share: native });
  const fields = {
    title: 'Training',
    text: 'Academy',
    url: 'https://example.invalid/online-training',
  };
  expect(await share({ ...fields, method: 'native' })).toBe(true);
  expect(native).toHaveBeenCalledWith(fields);
});
it('does not report cut-off receipt bodies as successful deliveries', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => {
        throw new Error('offline');
      },
    })),
  );
  expect((await lookupGuestOrder(number, email)).state).toBe('error');
  await expect(sendFormspree({ email })).rejects.toThrow('provider_rejected');
});
it('maps a listed event slug to its canonical event identity', async () => {
  const { inquiryCatalogReference } = await import('../server/inquiry-catalog');
  expect(inquiryCatalogReference('event', null, 'fixture-event')).toEqual({
    eventPublicId: 'LHA-EVENT-EV11',
  });
});
