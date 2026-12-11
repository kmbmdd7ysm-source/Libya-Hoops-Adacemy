import { afterEach, expect, it, vi } from 'vitest';
import inquiry from '../api/formspree.js';
import storefront from '../api/storefront.js';
import lookup from '../api/center-vision-order-lookup.js';
import customer from '../api/customer.js';
import { products } from '../src/data/products.js';
import { canonicalVariantSku } from '../src/utils/variantSku.js';
import { canSubmitCodCart } from '../src/utils/commerceGuard.js';
import { sendFormspree } from '../src/services/formspree.js';

const request = (action, body) => ({
  method: 'POST',
  query: { action },
  body,
  headers: {
    host: 'academy.example',
    origin: 'https://academy.example',
    'content-type': 'application/json',
  },
});
const response = () => ({
  statusCode: 200,
  setHeader() {},
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});
const upstream = (result) => {
  const fetch = vi.fn().mockResolvedValue(Response.json(result));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
afterEach(() => vi.unstubAllGlobals());

it.each([
  'general',
  'program',
  'event',
  'order',
  'coaching',
  'partnership',
  'sponsorship',
  'media',
])('sends the selected %s category with only its associated reference', async (type) => {
  const send = upstream({ publicId: 'INQ-0000001', inboxThreadPublicId: 'COMM-00000001' });
  const res = response();
  await inquiry(
    request(null, {
      email: 'demo@example.test',
      fullName: 'Fixture',
      message: 'Test',
      inquiryType: type,
      program: 'Program A',
      event: 'Event A',
      orderNumber: 'LH-ORD-0000001',
      language: 'ar',
    }),
    res,
  );
  expect(res.statusCode).toBe(200);
  expect(JSON.parse(send.mock.calls[0][1].body)).toMatchObject({
    siteKey: 'LHA',
    locale: 'ar',
    inquiryType: type,
    metadata: {
      category: 'contact',
      program: type === 'program' ? 'Program A' : null,
      event: type === 'event' ? 'Event A' : null,
      orderNumber: type === 'order' ? 'LH-ORD-0000001' : null,
    },
  });
});

it('preserves display sizes and reads previously saved Court Socks lines', () => {
  const socks = products.find((p) => p.sku === 'LHA-SOCK-PERF');
  for (const color of ['BL', 'WH'])
    for (const size of ['S/M', 'L/XL']) {
      const old = 'LHA-SOCK-PERF-' + color + '-' + size;
      const sku = canonicalVariantSku(old);
      expect(socks.variants.find((v) => v.sku === sku)).toMatchObject({ size });
      expect(canSubmitCodCart([{ type: 'product', quantity: 1, sku: old }], 'LY')).toBe(true);
    }
  expect(canonicalVariantSku('OTHER-S/M')).toBe('OTHER-S/M');
});

it('keeps a rejected order out of the automatic retry loop', async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ ok: false }, { status: 409 }));
  vi.stubGlobal('fetch', send);
  await expect(sendFormspree({ formType: 'order' })).rejects.toThrow('409');
  expect(send).toHaveBeenCalledTimes(1);
});

it('returns only the public event receipt fields', async () => {
  upstream({
    registrationPublicId: 'LHA-EVR-0000010',
    status: 'CONFIRMED',
    price: 0,
    currencyCode: 'USD',
    internalNotes: 'fixture',
  });
  const res = response();
  await storefront(
    request('event', { id: 'LHA-EVENT-EV01', fullName: 'Fixture', email: 'demo@example.test' }),
    res,
  );
  expect(res.body).toEqual({
    ok: true,
    registrationPublicId: 'LHA-EVR-0000010',
    status: 'CONFIRMED',
    price: 0,
    currencyCode: 'USD',
  });
});

it('requires a usable product list before forwarding payment', async () => {
  const send = upstream({});
  const res = response();
  await storefront(request('payment', { items: [null] }), res);
  expect(res.statusCode).toBe(400);
  expect(send).not.toHaveBeenCalled();
});

it('rejects a central tracking receipt for a different order', async () => {
  const send = upstream({ publicId: 'LH-ORD-0000002' });
  const res = response();
  await lookup(request(null, { orderNumber: 'LH-ORD-0000001', email: 'demo@example.test' }), res);
  expect(res.statusCode).toBe(502);
  expect(res.body.order).toBeUndefined();
  expect(send.mock.calls[0][1].redirect).toBe('error');
});

it.each([
  ['/checkout', '1'],
  ['/shop', undefined],
  ['https://example.test', undefined],
])(
  'translates the enrollment destination %s to a fixed checkout flag',
  async (returnTo, expected) => {
    const send = upstream({ accepted: true });
    const res = response();
    await customer(
      request('register', { email: 'demo@example.test', password: 'FixtureOnly', returnTo }),
      res,
    );
    expect(send.mock.calls[0][1].headers['x-lha-checkout-return']).toBe(expected);
    expect(JSON.parse(send.mock.calls[0][1].body)).not.toHaveProperty('returnTo');
  },
);

it('returns only public tracking fields and line totals', async () => {
  upstream({
    publicId: 'LH-ORD-0000001',
    orderDate: '2026-12-01T12:00:00Z',
    currencyCode: 'USD',
    status: 'CONFIRMED',
    paymentStatus: 'UNPAID',
    fulfillmentStatus: 'UNFULFILLED',
    subtotal: 10,
    shippingTotal: 0,
    total: 10,
    internalNote: 'private',
    lines: [
      {
        description: 'Tee',
        sku: 'LHA-TEE',
        quantity: 1,
        unitPrice: 10,
        lineTotal: 10,
        unitCost: 5,
      },
    ],
  });
  const res = response();
  await lookup(request(null, { orderNumber: 'LH-ORD-0000001', email: 'demo@example.test' }), res);
  expect(res.statusCode).toBe(200);
  expect(res.body.order).not.toHaveProperty('internalNote');
  expect(res.body.order.lines[0]).toMatchObject({ sku: 'LHA-TEE', lineTotal: 10 });
  expect(res.body.order.lines[0]).not.toHaveProperty('unitCost');
});
