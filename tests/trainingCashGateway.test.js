import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import gateway from '../api/order-notification.js';
import { cashOrderIdentity } from '../src/services/checkoutSession.js';
import { trainingOrderLine } from '../src/utils/trainingLine.js';

const course = {
  type: 'training',
  productId: 'ot12',
  purchaseOption: 'one-month',
  quantity: 1,
  unitPrice: 15,
  fulfillmentType: 'digital_training',
};
const physical = { type: 'product', sku: 'TEE', quantity: 1 };
const saved = {
  publicId: 'LH-ORD-0000910',
  status: 'CONFIRMED',
  fulfillmentStatus: 'UNFULFILLED',
  paymentStatus: 'UNPAID',
  currencyCode: 'USD',
  subtotal: '15',
  shippingTotal: '0',
  total: '15',
  duplicate: false,
};
const shipping = { country: 'LY', line1: 'Delivery', city: 'Tripoli' };
const request = {
  accountScope: 'guest',
  email: 'guest@example.invalid',
  idempotencyKey: '456789ab-1234-4abc-8123-456789abcdef',
  items: [course],
  shipping,
};
const send = async (data = {}, fields = {}) => {
  const res = {
    setHeader: vi.fn(),
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.data = body;
      return this;
    },
  };
  await gateway(
    {
      method: 'POST',
      headers: { 'x-lha-order-retry': 'client' },
      body: {
        orderNumber: 'LHA00000000',
        message: 'Training order',
        paymentMethod: 'Cash on Delivery',
        customerName: 'Test Buyer',
        canonicalSubtotal: 15,
        canonicalShippingTotal: 0,
        currency: 'LYD',
        total: 135,
        syncPayload: JSON.stringify({ ...request, ...data }),
        ...fields,
      },
    },
    res,
  );
  return res;
};
const post = vi.fn();
beforeEach(() => {
  post.mockReset().mockImplementation(async () => Response.json(saved));
  vi.stubGlobal('fetch', post);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('sends only central selection, stable attempt and both quotes for a Libyan course', async () => {
  const result = await send();
  expect(result.code).toBe(200);
  expect(result.data).toMatchObject({
    ok: true,
    orderNumber: saved.publicId,
    notification: 'not_sent',
  });
  expect(post.mock.calls[0][0]).toMatch(/\/v1\/public\/store\/lha\/cod-order$/);
  expect(JSON.parse(post.mock.calls[0][1].body)).toMatchObject({
    idempotencyKey: request.idempotencyKey,
    currencyCode: 'USD',
    expectedSubtotal: '15',
    shippingTotal: '0',
    expectedCashTotalLyd: '135',
    lines: [
      {
        sku: 'LHA-ONLINE-OT12:ONE-MONTH',
        programPublicId: 'LHA-ONLINE-OT12',
        period: 'one-month',
        quantity: 1,
        expectedUnitPrice: '15',
      },
    ],
  });
});
it('keeps physical variants and training separate, including when recovering after a price change', async () => {
  post.mockResolvedValueOnce(
    Response.json({
      ...saved,
      duplicate: true,
      subtotal: '35',
      shippingTotal: '2.22',
      total: '37.22',
    }),
  );
  const result = await send(
    { items: [physical, course, physical] },
    { currency: 'USD', canonicalSubtotal: 48, canonicalShippingTotal: 2.22 },
  );
  expect(result.code).toBe(200);
  expect(result.data.duplicate).toBe(true);
  const sent = JSON.parse(post.mock.calls[0][1].body);
  expect(sent.lines).toEqual([{ sku: 'TEE', quantity: 2 }, trainingOrderLine(course)]);
  expect(sent).not.toHaveProperty('expectedCashTotalLyd');
});
it.each([
  { quantity: 2 },
  { quantity: '1' },
  { sku: 'TEE' },
  { registrationId: 'evt' },
  { eventPublicId: 'evt' },
  { id: 'ot13' },
  { productId: 'xx' },
  { productId: 14 },
  { unitPrice: '15.00001' },
  { unitPrice: 0 },
  { unitPrice: null },
  { purchaseOption: '' },
  { purchaseOption: 42 },
  { purchaseOption: 'a'.repeat(80) },
  { fulfillmentType: 'physical' },
  { fulfillment_type: 'physical' },
])('rejects a malformed training line %j', async (patch) => {
  expect((await send({ items: [{ ...course, ...patch }] })).code).toBe(400);
  expect(post).not.toHaveBeenCalled();
});
it.each([
  [{ items: [course, { ...course, purchaseOption: 'three-months' }] }],
  [{ items: [{ ...physical, sku: 'lha-online-ot12:standard' }] }],
  [{ items: [{ ...physical, programPublicId: 'LHA-ONLINE-OT12' }] }],
  [{ items: [{ ...physical, fulfillment_type: 'digital_training' }] }],
  [{ items: Array(26).fill(physical) }],
  [{ shipping: { ...shipping, country: 'TN' } }],
  [{ shipping: { ...shipping, countryCode: 'FR' } }],
  [{ shipping: { ...shipping, city: '' } }],
  [{ shipping: { ...shipping, line1: '' } }],
  [{ accountScope: null }],
  [{}, { canonicalSubtotal: undefined }],
  [{}, { canonicalShippingTotal: undefined }],
  [{}, { canonicalShippingTotal: 1 }],
  [{}, { customerName: '' }],
  [{}, { total: '135.12345' }],
])('does not forward unverifiable cash request %#', async (patch, fields) => {
  expect((await send(patch, fields)).code).toBe(400);
  expect(post).not.toHaveBeenCalled();
});
it.each([
  'paymentStatus',
  'status',
  'fulfillmentStatus',
  'total',
  'currencyCode',
  'subtotal',
  'duplicate',
])('requires a detailed central %s for training', async (key) => {
  post.mockResolvedValueOnce(Response.json({ ...saved, [key]: undefined }));
  expect((await send()).code).toBe(502);
});
it('separates attempts by program and period, never price or line order', () => {
  const identity = (patch = {}, swap = false) => {
    const items = [physical, { ...course, ...patch }];
    return cashOrderIdentity({
      customer: { email: request.email },
      shipping,
      items: swap ? items.reverse() : items,
    });
  };
  expect(identity()).toEqual(identity({ unitPrice: 16 }, true));
  expect(identity()).not.toEqual(identity({ purchaseOption: 'six-months' }));
  expect(identity()).not.toEqual(identity({ productId: 'ot13' }));
  expect(identity({ productId: 'ot1', purchaseOption: null }).lines).toContainEqual([
    'LHA-ONLINE-OT1:STANDARD',
    1,
  ]);
  expect(() => identity({ quantity: 2 })).toThrow('invalid_training_identity');
  expect(trainingOrderLine(physical)).toBeNull();
});

it.each([{ paymentStatus: 'PAID' }, { status: 'COMPLETED' }, { fulfillmentStatus: 'FULFILLED' }])(
  'refuses a first cash acknowledgement claiming premature settlement or fulfillment %#',
  async (patch) => {
    post.mockResolvedValueOnce(Response.json({ ...saved, ...patch }));
    expect((await send()).code).toBe(502);
  },
);
it('recovers a paid training order without collecting again', async () => {
  post.mockResolvedValueOnce(
    Response.json({ ...saved, status: 'COMPLETED', paymentStatus: 'PAID', duplicate: true }),
  );
  expect((await send()).code).toBe(200);
  expect(post).toHaveBeenCalledTimes(1);
});
