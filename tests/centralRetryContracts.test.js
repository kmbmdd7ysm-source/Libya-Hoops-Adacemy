import { afterEach, expect, it, vi } from 'vitest';
import { cashOrderIdentity } from '../src/services/checkoutSession';
import settings from '../api/commerce-settings.js';
import storefront from '../api/storefront.js';
import inquiry from '../api/formspree.js';

afterEach(() => vi.unstubAllGlobals());

const line = { sku: 'LHA-SOCK-PERF-BL-S/M', quantity: 1, price: 20 };
const cart = {
  customer: { email: 'Buyer@example.invalid', name: 'Test Buyer', phone: '123' },
  shipping: {
    firstName: 'Test',
    lastName: 'Buyer',
    line1: 'Street',
    city: 'Tripoli',
    country: 'LY',
  },
  items: [line, { ...line, sku: 'LHA-TEE', quantity: 2 }],
};

it('identifies the same physical purchase across price, key, line order and historic SKU changes', () => {
  const split = { ...line, sku: 'lha-tee', quantity: '1', price: 12 };
  expect(cashOrderIdentity(cart)).toEqual(
    cashOrderIdentity({
      ...cart,
      customer: { ...cart.customer, email: ' buyer@Example.invalid ' },
      items: [split, { ...line, sku: 'LHA-SOCK-PERF-BL-SM', price: 23 }, split],
    }),
  );
});

it.each([
  { items: [{ ...line, quantity: 2 }] },
  { items: [{ ...line, sku: 'LHA-OTHER' }, cart.items[1]] },
  { shipping: { ...cart.shipping, apartment: '5' } },
  { customer: { ...cart.customer, phone: '456' } },
])('distinguishes changes to merchandise or its destination', (change) => {
  expect(cashOrderIdentity(cart)).not.toEqual(cashOrderIdentity({ ...cart, ...change }));
});

const offer = { publicId: 'LHA-ONLINE-OT01', currency: 'USD', price: 0, tiers: { standard: 0 } };
function response() {
  return {
    setHeader() {},
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}
async function catalog(offers) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ offers })));
  const res = response();
  await settings({ method: 'GET', query: { view: 'training-offers' } }, res);
  return res;
}

it('returns only public offer details and keeps a legitimate zero price', async () => {
  const res = await catalog([
    { ...offer, internalId: 'private', tiers: { standard: 0, internalEstimate: 5 } },
  ]);
  expect(res.code).toBe(200);
  expect(res.body).toEqual({ offers: [offer] });
  expect((await catalog([])).body).toEqual({ offers: [] });
});

it.each(
  [
    [offer, offer],
    [{ ...offer, publicId: 'OTHER-01' }],
    [{ ...offer, currency: 'LYD' }],
    [{ ...offer, price: -1 }],
    [{ ...offer, tiers: { monthly: '20' } }],
    [{ ...offer, tiers: { internalEstimate: 12 } }],
  ].map((offers) => ({ offers })),
)('rejects an ambiguous or invalid central catalog', async ({ offers }) => {
  expect((await catalog(offers)).code).toBe(503);
});

it.each([null, {}, 'buyer', 'a'.repeat(240) + '@test.invalid', 'a\0b@test.invalid'])(
  'both newsletter entry points reject an invalid address before contacting the center',
  async (email) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const req = {
      method: 'POST',
      query: { action: 'newsletter' },
      headers: {
        host: 'academy.example',
        origin: 'https://academy.example',
        'content-type': 'application/json',
      },
      body: { email, source: 'newsletter', consent: true },
    };
    for (const handler of [storefront, inquiry]) {
      const res = response();
      await handler(req, res);
      expect(res.code).toBe(400);
    }
    expect(fetch).not.toHaveBeenCalled();
  },
);
