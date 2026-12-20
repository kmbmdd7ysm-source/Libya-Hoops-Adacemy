import { afterEach, expect, it, vi } from 'vitest';
import lookup from '../api/center-vision-order-lookup.js';
import customer from '../api/customer.js';
import { getOrderDetails } from '../src/services/orders';
import { presentOrderStatus } from '../src/services/orderStatus';

const row = {
  publicId: 'LH-ORD-0000003',
  orderDate: '2026-12-01T00:00:00Z',
  currencyCode: 'USD',
  status: 'CONFIRMED',
  fulfillmentStatus: 'UNFULFILLED',
  paymentStatus: 'PARTIALLY_PAID',
  subtotal: '2.50',
  shippingTotal: '0',
  total: '2.50',
  lines: [{ description: 'Item', sku: null, quantity: '1.25', unitPrice: '2', lineTotal: '2.50' }],
};
const email = 'buyer@example.invalid';
async function read(mode, value, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(value, { status })),
  );
  const res = {
    setHeader() {},
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
    },
  };
  if (mode === 'guest')
    await lookup({ method: 'POST', body: { orderNumber: row.publicId, email } }, res);
  else await customer({ method: 'GET', query: { action: 'orders' }, headers: {} }, res);
  return res;
}
afterEach(() => vi.unstubAllGlobals());

it.each(['guest', 'account'])(
  '%s publishes verified decimal amounts and omits internal fields',
  async (mode) => {
    const internal = { ...row, notes: 'internal', lines: [{ ...row.lines[0], metadata: {} }] };
    const res = await read(mode, mode === 'guest' ? internal : [internal]);
    expect(res.code).toBe(200);
    expect(mode === 'guest' ? res.body.order : res.body[0]).toEqual(row);
  },
);
it.each([
  ['missing totals', { total: null }],
  ['invalid price', { total: 'nan' }],
  ['invalid date', { orderDate: '2026-02-30' }],
  ['unknown currency format', { currencyCode: '?' }],
  ['missing status', { paymentStatus: '' }],
  ['truncated line', { lines: [{ ...row.lines[0], unitPrice: null }] }],
  ['invalid quantity', { lines: [{ ...row.lines[0], quantity: 0 }] }],
])('both gateways fail closed for %s', async (_label, changes) => {
  const invalid = { ...row, ...changes };
  for (const [mode, body] of [
    ['account', [row, invalid]],
    ['guest', invalid],
  ]) {
    const result = await read(mode, body);
    expect(result.code).toBe(502);
    expect(result.body).not.toHaveProperty('order');
  }
});
it('distinguishes an empty history from a duplicate receipt', async () => {
  expect((await read('account', [])).body).toEqual([]);
  expect((await read('account', [row, row])).code).toBe(502);
});
it('recovers an owned order from the authenticated route during a guest lookup outage', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json([row]));
  vi.stubGlobal('fetch', fetch);
  const receipt = await getOrderDetails({ orderNumber: row.publicId, userId: 'customer', email });
  expect(receipt.order).toMatchObject({
    id: row.publicId,
    orderNumber: row.publicId,
    total: 2.5,
    items: [{ quantity: 1.25 }],
  });
  expect(receipt.verifiedEmail).toBeUndefined();
  expect(fetch.mock.calls[1][1].headers['X-LHA-Customer-Id']).toBe('customer');
});
it('preserves the temporary failure when the account does not contain this receipt', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json([])),
  );
  expect(
    await getOrderDetails({ orderNumber: row.publicId, userId: 'customer', email }),
  ).toMatchObject({ state: 'error', order: null });
});
it.each([
  ['PARTIALLY_PAID', 'Partially Paid', 'مدفوع جزئياً'],
  ['PARTIALLY_REFUNDED', 'Partially Refunded', 'تم رد جزء من المبلغ'],
])('maps the central %s status in both languages', (status, english, arabic) => {
  expect(presentOrderStatus('payment', status, 'en')).toMatchObject({
    known: true,
    label: english,
  });
  expect(presentOrderStatus('payment', status, 'ar')).toMatchObject({ known: true, label: arabic });
});

it.each([202, 206])(
  'rejects incomplete HTTP %i responses at both receipt boundaries',
  async (status) => {
    expect((await read('guest', row, status)).code).toBe(502);
    expect((await read('account', [row], status)).code).toBe(502);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ok: true, order: row }, { status })),
    );
    expect((await getOrderDetails({ orderNumber: row.publicId, email })).state).toBe('error');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json([row], { status })),
    );
    await expect(getOrderDetails({ orderNumber: row.publicId, userId: 'owner' })).rejects.toThrow(
      'order_history_unavailable',
    );
  },
);
