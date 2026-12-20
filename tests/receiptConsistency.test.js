import { afterEach, expect, it, vi } from 'vitest';
import { publicInventory } from '../src/utils/publicInventory.js';
import { publicOrderReceipt } from '../server/order-receipt.js';
import { receiptAmount, receiptField } from '../src/services/orderStatus.js';
import { getMyOrders, getOrderDetails, lookupGuestOrder } from '../src/services/orders.js';
import customer from '../api/customer.js';

const receipt = {
  publicId: 'LH-ORD-1234567',
  orderDate: '2026-12-01T00:00:00Z',
  currencyCode: 'USD',
  status: 'CONFIRMED',
  paymentMethod: 'cash_on_delivery',
  paymentStatus: 'UNPAID',
  fulfillmentStatus: 'UNFULFILLED',
  subtotal: '55',
  total: '55',
  shippingTotal: '0',
  cashTotalLyd: '505',
  shippingLyd: '0',
  lines: [
    {
      description: 'Training',
      sku: 'LHA-ONLINE-OT14:STANDARD',
      type: 'training',
      quantity: 1,
      unitPrice: '55',
      lineTotal: '55',
      unitLyd: '505',
      metadata: { private: true },
    },
  ],
};
afterEach(() => vi.unstubAllGlobals());
it('reads signed-in history beyond 50 with a stable cursor and original unit tender', async () => {
  const items = Array.from({ length: 101 }, (_, index) =>
    publicOrderReceipt({ ...receipt, publicId: 'LH-ORD-' + (2000000 - index) }),
  );
  let offset = 0;
  const fetch = vi.fn(async (_url, init) => {
    expect(init.headers['X-LHA-Customer-Id']).toBe('customer');
    if (offset) expect(init.headers['X-LHA-Orders-Page']).toBe(items[offset - 1].publicId);
    const batch = items.slice(offset, offset + 50);
    offset += 50;
    return Response.json(batch, {
      headers: offset < 101 ? { 'X-LHA-Orders-Next': batch.at(-1).publicId } : {},
    });
  });
  vi.stubGlobal('fetch', fetch);
  const { orders } = await getMyOrders('customer');
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(orders).toHaveLength(101);
  expect(orders.at(-1)).toMatchObject({
    paymentMethod: 'cash_on_delivery',
    displayCurrency: 'LYD',
    displayTotal: 505,
    total: 55,
    items: [{ type: 'training', displayUnitPrice: 505 }],
  });
  expect(JSON.stringify(orders)).not.toContain('private');
});
it('refuses repeating history cursors and mixed owner snapshots', async () => {
  const page = Array.from({ length: 50 }, (_, i) => ({
    ...receipt,
    publicId: 'LH-ORD-' + (1000000 + i),
  }));
  const fetch = vi.fn(async () =>
    Response.json(page, { headers: { 'X-LHA-Orders-Next': page.at(-1).publicId } }),
  );
  vi.stubGlobal('fetch', fetch);
  await expect(getMyOrders('customer')).rejects.toThrow('order_history_unavailable');
  expect(fetch).toHaveBeenCalledTimes(2);
});
it('keeps API history responses compatible and validates opaque continuation inputs', async () => {
  const list = Array.from({ length: 50 }, (_, i) => ({
    ...receipt,
    publicId: 'LH-ORD-' + (1000000 + i),
  }));
  const fetch = vi.fn(async () => Response.json({ orders: list, more: true }));
  vi.stubGlobal('fetch', fetch);
  const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
  const req = { method: 'GET', query: { action: 'orders' }, headers: {} };
  await customer(req, res);
  expect(res.setHeader).toHaveBeenCalledWith('X-LHA-Orders-Next', list[49].publicId);
  expect(res.json.mock.calls[0][0]).toHaveLength(50);
  await customer({ ...req, headers: { 'x-lha-orders-page': 'unrelated' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('allowlists shipment fields, payment method and physical and digital lines independently', () => {
  const row = publicOrderReceipt({
    ...receipt,
    paymentMethod: 'libyan_card',
    cashTotalLyd: undefined,
    shipment: { status: 'SHIPPED', trackingNumber: '001', secret: 'x' },
    lines: [{ ...receipt.lines[0], type: 'product' }],
  });
  expect(row.shipment).toEqual({ status: 'SHIPPED', trackingNumber: '001' });
  expect(row.lines[0].type).toBe('product');
  expect(row.paymentMethod).toBe('libyan_card');
  expect(
    publicOrderReceipt({ ...receipt, shipment: { status: 'DELIVERED' } }).shipment.trackingNumber,
  ).toBeNull();
  expect(publicOrderReceipt({ ...receipt, shipment: { status: 'bad status' } })).toBeNull();
  expect(publicOrderReceipt({ ...receipt, paymentMethod: 'unverified' })).toBeNull();
  expect(publicOrderReceipt({ ...receipt, cashTotalLyd: '495' })).toBeNull();
  expect(publicOrderReceipt({ ...receipt, cashTotalLyd: '-1' })).toBeNull();
  expect(
    publicOrderReceipt({ ...receipt, lines: [{ ...receipt.lines[0], unitLyd: undefined }] }),
  ).toBeNull();
});
it.each([null, 0, -1, '1.23', Infinity, NaN, 1.00001, 1e17])(
  'rejects invalid central inventory price %s',
  (price) => {
    const read = (price) =>
      publicInventory({
        authority: 'center-vision',
        variants: [{ sku: 'TEST', available: 2, price }],
      });
    expect(read(price)).toBeNull();
    expect(read(8.1234).variants[0]).toEqual({ sku: 'TEST', available: 2, price: 8.1234 });
  },
);

it.each([
  { orders: [], more: true },
  { orders: null, more: false },
])('does not publish malformed paged history', async (value) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(value)),
  );
  const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
  await customer({ method: 'GET', query: { action: 'orders' }, headers: {} }, res);
  expect(res.status).toHaveBeenCalledWith(502);
});
it('selects only configured hosted payment methods', async () => {
  const { hostedPaymentMethod } = await import('../src/utils/payments');
  expect(hostedPaymentMethod(['cash_on_delivery'], 'LY', 'USD')).toBeNull();
  expect(hostedPaymentMethod(['libyan_card'], 'GB', 'USD')).toBeNull();
  expect(hostedPaymentMethod(['digital_wallet'], 'LY', 'USD')).toBe('digital_wallet');
  expect(hostedPaymentMethod(['digital_wallet'], 'LY', 'LYD')).toBeNull();
});

it('preserves the historical training term, charge adjustments and refunded currency without mixing LYD or internal fields', async () => {
  const historical = {
    ...receipt,
    cashTotalLyd: undefined,
    shippingLyd: undefined,
    paymentMethod: 'international_card',
    paymentStatus: 'PARTIALLY_REFUNDED',
    discountTotal: '2.7777',
    taxTotal: '0.0001',
    refundTotal: '4.50',
    total: '52.2224',
    lines: [{ ...receipt.lines[0], period: 'standard', durationDays: 123 }],
  };
  const row = publicOrderReceipt(historical);
  expect(row).toMatchObject({
    discountTotal: '2.7777',
    taxTotal: '0.0001',
    refundTotal: '4.50',
    total: '52.2224',
    lines: [{ period: 'standard', durationDays: 123 }],
  });
  expect(JSON.stringify(row)).not.toContain('private');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json([row])),
  );
  const { orders } = await getMyOrders('customer');
  expect(orders[0]).toMatchObject({
    discountTotal: 2.7777,
    taxTotal: 0.0001,
    refundTotal: 4.5,
    total: 52.2224,
    displayCurrency: 'USD',
    items: [{ period: 'standard', durationDays: 123 }],
  });
  expect(orders[0].items[0].name).toBe('Training / standard');
  const legacy = publicOrderReceipt({ ...historical, paymentMethod: undefined });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json([legacy])),
  );
  expect((await getMyOrders('customer')).orders[0].paymentMethod).toBe('unknown');
});
it.each([
  { discountTotal: 'x' },
  { taxTotal: '-1' },
  { refundTotal: '55.0001' },
  { paymentStatus: 'PARTIALLY_REFUNDED', refundTotal: 'invalid' },
  { paymentStatus: 'REFUNDED', refundTotal: '1' },
  { paymentStatus: 'PARTIALLY_REFUNDED', refundTotal: '55' },
  { discountTotal: '0.01', total: '54.99' },
  { taxTotal: '2' },
  { refundTotal: '0.01' },
  { lines: [{ ...receipt.lines[0], period: 'three-months' }] },
  { lines: [{ ...receipt.lines[0], period: 'standard', durationDays: 0 }] },
  { lines: [{ ...receipt.lines[0], period: 'test here' }] },
  { lines: [{ ...receipt.lines[0], durationDays: 3651 }] },
])('rejects incoherent saved adjustments or training evidence %o', (fields) => {
  expect(publicOrderReceipt({ ...receipt, ...fields })).toBeNull();
});
it('retains the charge and divides nothing when a refund has a different display currency', async () => {
  const row = publicOrderReceipt({
    ...receipt,
    paymentStatus: 'PARTIALLY_REFUNDED',
    refundTotal: '25.01',
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json([row])),
  );
  const { orders } = await getMyOrders('customer');
  expect(orders[0]).toMatchObject({
    total: 55,
    displayTotal: 505,
    displayCurrency: 'LYD',
    refundTotal: 25.01,
    currency: 'USD',
  });
});

it.each([
  [0.0001, '0.0001'],
  [1.005, '1.005'],
  [523.09, '523.09'],
  [5000, '5000.00'],
])('keeps saved decimal precision on receipts %s', (amount, label) => {
  expect(receiptAmount(amount)).toBe(label);
});

it('displays exact high-value Prisma decimals across the guest and account receipt paths', async () => {
  const subtotal = '9999999999999999.1234';
  const refundTotal = '8000000000000000.0099';
  const row = publicOrderReceipt({
    ...receipt,
    cashTotalLyd: undefined,
    shippingLyd: undefined,
    paymentMethod: 'international_card',
    paymentStatus: 'PARTIALLY_REFUNDED',
    subtotal,
    total: '9999999999999999.1200',
    discountTotal: '9000000000000000.0101',
    taxTotal: '9000000000000000.0067',
    refundTotal,
    lines: [{ ...receipt.lines[0], unitPrice: subtotal, lineTotal: subtotal }],
  });
  expect(row).not.toBeNull();
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json([row]))
      .mockResolvedValueOnce(Response.json({ order: row })),
  );
  const [account] = (await getMyOrders('customer')).orders;
  const guest = (await lookupGuestOrder(receipt.publicId, 'guest@example.invalid')).order;
  for (const order of [account, guest]) {
    expect(typeof order.displayTotal).toBe('number');
    expect(receiptField(order, 'displayTotal', 'total')).toBe('9999999999999999.12');
    expect(receiptField(order, 'displaySubtotal', 'subtotal')).toBe(subtotal);
    expect(receiptField(order, 'discountTotal')).toBe('9000000000000000.0101');
    expect(receiptField(order, 'taxTotal')).toBe('9000000000000000.0067');
    expect(receiptField(order, 'refundTotal')).toBe(refundTotal);
    expect(receiptField(order.items[0], 'displayUnitPrice', 'unitPrice')).toBe(subtotal);
    expect(receiptField(order.items[0], 'displayLineTotal', 'lineTotal')).toBe(subtotal);
  }
});

it('preserves decimal digits when formatting strings and still uses the original cash tender', async () => {
  expect(receiptAmount('9999999999999999.1234')).toBe('9999999999999999.1234');
  expect(receiptAmount('0000000000000098.0100')).toBe('98.01');
  expect(receiptAmount('9007199254740993')).toBe('9007199254740993.00');
  expect(receiptAmount('0000.0000')).toBe('0.00');
  const row = publicOrderReceipt(receipt);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json([row])),
  );
  const [order] = (await getMyOrders('customer')).orders;
  expect(receiptField(order, 'displayTotal', 'total')).toBe('505.00');
  expect(receiptField(order, 'displayShippingTotal', 'shippingTotal')).toBe('0.00');
  expect(receiptField(order.items[0], 'displayUnitPrice', 'unitPrice')).toBe('505.00');
});

it('loads only the required history pages for a mixed cash receipt and projects no unrelated records', async () => {
  const mixed = publicOrderReceipt({
    ...receipt,
    shippingTotal: '2.2222',
    subtotal: '59.0002',
    total: '61.2224',
    paymentStatus: 'PARTIALLY_REFUNDED',
    refundTotal: '1.2345',
    shipment: { status: 'IN_TRANSIT', trackingNumber: '009' },
    shippingLyd: '20',
    cashTotalLyd: '563',
    lines: [
      { ...receipt.lines[0], period: 'standard', durationDays: 28 },
      {
        type: 'product',
        description: 'Shirt',
        sku: 'LHA-B',
        unitLyd: '19',
        quantity: 2,
        unitPrice: '2.0001',
        lineTotal: '4.0002',
      },
    ],
  });
  const page = (start) =>
    Array.from({ length: 50 }, (_, i) => ({
      ...receipt,
      publicId: 'LH-ORD-' + (2000000 + start + i),
      lines: [{ ...receipt.lines[0], description: 'unrelated' }],
    }));
  const first = page(0),
    second = page(50);
  second[6] = {
    ...mixed,
    shippingAddress: 'private',
    shipment: { ...mixed.shipment, internal: 'private' },
  };
  const reply = (rows) =>
    Response.json(rows, { headers: { 'X-LHA-Orders-Next': rows.at(-1).publicId } });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(reply(first))
    .mockResolvedValueOnce(reply(second))
    .mockResolvedValueOnce(Response.json({ order: mixed }));
  vi.stubGlobal('fetch', fetch);
  const result = await getOrderDetails({ orderNumber: receipt.publicId, userId: 'customer' });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(result).not.toHaveProperty('orders');
  expect(JSON.stringify(result)).not.toMatch(/private|unrelated/);
  const guest = await lookupGuestOrder(receipt.publicId, 'buyer@example.test');
  for (const { order } of [result, guest]) {
    expect(order).toMatchObject({
      displayCurrency: 'LYD',
      displaySubtotal: 543,
      displayShippingTotal: 20,
      displayTotal: 563,
      currency: 'USD',
      refundTotal: 1.2345,
      total: 61.2224,
      shipment: { status: 'IN_TRANSIT', trackingNumber: '009' },
      items: [
        { durationDays: 28, displayLineTotal: 505 },
        { quantity: 2, displayUnitPrice: 19, displayLineTotal: 38 },
      ],
    });
  }
});
it('rejects ambiguous history before displaying the first matching order', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  for (const rows of [
    [receipt, receipt],
    [receipt, null],
    [receipt, { publicId: 'unrelated' }],
  ]) {
    fetch.mockResolvedValueOnce(Response.json(rows));
    await expect(
      getOrderDetails({ orderNumber: receipt.publicId, userId: 'customer' }),
    ).rejects.toThrow('order_history_unavailable');
  }
  fetch.mockClear();
  expect(
    (
      await getOrderDetails({
        orderNumber: 'LH-ORD-bad',
        userId: 'customer',
        email: 'buyer@example.test',
      })
    ).order,
  ).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps unpaged legacy history readable but refuses an oversized continuation', async () => {
  const rows = Array.from({ length: 51 }, (_, i) => ({
    ...receipt,
    publicId: 'LH-ORD-' + (1234567 + i),
  }));
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(rows, { headers: { 'X-LHA-Orders-Next': rows.at(-1).publicId } }),
      )
      .mockResolvedValueOnce(Response.json(rows)),
  );
  await expect(getMyOrders('customer')).rejects.toThrow('order_history_unavailable');
  expect((await getMyOrders('customer')).orders).toHaveLength(51);
});

it('keeps the guest email gate for unverified links and preserves shipments without a tracking number', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  for (const orderNumber of [receipt.publicId, 'LHA-NOT-VERIFIED']) {
    expect(await getOrderDetails({ orderNumber })).toEqual({
      state: 'verification-required',
      order: null,
      error: null,
    });
  }
  expect(network).not.toHaveBeenCalled();
  network.mockResolvedValueOnce(
    Response.json([{ ...receipt, shipment: { status: 'PROCESSING' } }]),
  );
  const result = await getOrderDetails({ orderNumber: receipt.publicId, userId: 'customer' });
  expect(result.order.shipment).toEqual({ status: 'PROCESSING', trackingNumber: null });
});
