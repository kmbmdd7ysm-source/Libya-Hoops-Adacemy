import { afterEach, expect, it, vi } from 'vitest';
import gateway from '../api/order-notification.js';

const gear = { type: 'product', sku: 'LHA-GEAR-M', quantity: 1 };
const training = {
  type: 'training',
  productId: 'ot12',
  purchaseOption: 'three-months',
  fulfillmentType: 'digital_training',
  quantity: 1,
  unitPrice: 40,
};
const header = 'x-lha-cash-total-lyd';
const send = async (items, currency, total) => {
  const res = {
    setHeader: vi.fn(),
    status(code) {
      this.code = code;
      return this;
    },
    json: vi.fn(),
  };
  const sync = {
    shipping: { country: 'LY', city: 'Tripoli', line1: 'Test' },
    email: 'test@example.invalid',
    accountScope: 'guest',
    idempotencyKey: '456789ab-1234-4abc-8123-456789abcdef',
    items,
  };
  await gateway(
    {
      method: 'POST',
      headers: { [header]: '1', 'x-lha-order-retry': 'client' },
      body: {
        customerName: 'Test Buyer',
        paymentMethod: 'Cash on Delivery',
        orderNumber: 'LHA00000000',
        message: 'Test',
        canonicalSubtotal: items.length === 1 ? 80 : 120,
        canonicalShippingTotal: 0,
        currency,
        total,
        syncPayload: JSON.stringify(sync),
      },
    },
    res,
  );
  return res.code;
};

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['LYD', 720],
  ['USD', 80],
])(
  'keeps %s product checkout compatible with the Center #81 strict cash DTO',
  async (currency, total) => {
    const post = vi.fn(async (_, init) => {
      const request = JSON.parse(init.body);
      // The current production contract rejects any extra field at either level.
      const fields = [
        'fullName',
        'email',
        'phone',
        'locale',
        'currencyCode',
        'idempotencyKey',
        'sourceOrderNumber',
        'shippingTotal',
        'expectedSubtotal',
        'shippingAddress',
        'lines',
      ];
      if (
        Object.keys(request).some((key) => !fields.includes(key)) ||
        request.lines.some((line) =>
          Object.keys(line).some((key) => !['sku', 'quantity'].includes(key)),
        )
      ) {
        return Response.json({}, { status: 400 });
      }
      return Response.json({
        publicId: 'LH-ORD-0000001',
        currencyCode: 'USD',
        subtotal: '80',
        shippingTotal: '0',
        total: '80',
      });
    });
    vi.stubGlobal('fetch', post);
    expect(await send([gear], currency, total)).toBe(200);
    expect(post).toHaveBeenCalledTimes(1);
    const { headers, body } = post.mock.calls[0][1];
    expect(JSON.parse(body)).toMatchObject({ expectedSubtotal: '80', shippingTotal: '0' });
    expect(headers[header]).toBe(currency === 'LYD' ? '720' : undefined);
  },
);

it('keeps the mixed basket LYD assertion in the training DTO only', async () => {
  const post = vi.fn(async () =>
    Response.json({
      publicId: 'LH-ORD-0000002',
      currencyCode: 'USD',
      subtotal: '120',
      shippingTotal: '0',
      total: '120',
      status: 'CONFIRMED',
      fulfillmentStatus: 'UNFULFILLED',
      paymentStatus: 'UNPAID',
      duplicate: false,
    }),
  );
  vi.stubGlobal('fetch', post);
  expect(await send([gear, training], 'LYD', 1080)).toBe(200);
  const { headers, body } = post.mock.calls[0][1];
  expect(JSON.parse(body).expectedCashTotalLyd).toBe('1080');
  expect(headers).not.toHaveProperty(header);
});

it('does not forward malformed product totals even to an older Center', async () => {
  const post = vi.fn();
  vi.stubGlobal('fetch', post);
  expect(await send([gear], 'LYD', '720.00001')).toBe(400);
  expect(post).not.toHaveBeenCalled();
});
