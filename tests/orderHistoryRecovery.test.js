import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useOrderHistory } from '../src/hooks/useOrderHistory';
import {
  getMyOrders,
  getOrderDetails,
  lookupGuestOrder,
  normalizeOrder,
  readLocalOrders,
  writeLocalOrders,
} from '../src/services/orders';
import { presentOrderStatus } from '../src/services/orderStatus';

const email = 'buyer@example.invalid';
const number = 'LH-ORD-0000042';
const receipt = {
  publicId: number,
  status: 'IN_DELIVERY_PROCESS',
  paymentStatus: 'UNPAID',
  fulfillmentStatus: 'PARTIAL',
  currencyCode: 'LYD',
  orderDate: '2026-12-13T08:00:00.000Z',
  subtotal: '90',
  shippingTotal: '20',
  total: '110',
  lines: [{ sku: 'LHA-001', description: 'Ball', quantity: '2', unitPrice: '45', lineTotal: '90' }],
};
const archive = 'lha-orders-v3';
const session = 'lha-tracking-session-v1';
const request = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

it('never reports a receipt from an empty order number or from a local snapshot alone', async () => {
  localStorage.setItem(archive, JSON.stringify([{ orderNumber: number, email }]));
  expect(await getOrderDetails({ orderNumber: ' ', userId: 'owner', email })).toMatchObject({
    state: 'not-found',
    order: null,
  });
  expect(await getOrderDetails({ orderNumber: number })).toMatchObject({
    state: 'verification-required',
    order: null,
  });
  expect(await lookupGuestOrder(number, ' ')).toMatchObject({ state: 'invalid', order: null });
  expect(await getMyOrders(null)).toMatchObject({ orders: [], source: 'none' });
  expect(request).not.toHaveBeenCalled();
});

it('prioritizes a verified live receipt and keeps the email and number out of the request URL', async () => {
  request.mockResolvedValueOnce(Response.json({ ok: true, order: receipt }));
  const result = await getOrderDetails({
    orderNumber: ' ' + number.toLowerCase(),
    email: ' ' + email.toUpperCase() + ' ',
    userId: 'owner',
  });
  expect(result).toMatchObject({
    state: 'success',
    source: 'center-vision',
    verifiedEmail: email,
    order: {
      orderNumber: number,
      email,
      currency: 'LYD',
      total: 110,
      orderStatus: 'in_delivery_process',
      paymentStatus: 'unpaid',
      fulfillmentStatus: 'partial',
      items: [{ id: 'LHA-001', quantity: 2, unitPrice: 45, lineTotal: 90 }],
    },
  });
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(
    '/api/center-vision-order-lookup',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    }),
  );
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ orderNumber: number, email });
});

it.each([
  ['empty reply', () => new Response(null, { status: 204 })],
  [
    'interrupted stream',
    () => ({
      ok: true,
      status: 200,
      text: async () => {
        throw Error('offline');
      },
    }),
  ],
  ['invalid JSON', () => new Response('{"order":')],
  ['unrelated receipt', () => Response.json({ order: { ...receipt, publicId: 'LH-ORD-0000043' } })],
])(
  'does not mistake an %s for a verified order or a confirmed absence',
  async (_condition, response) => {
    request.mockResolvedValueOnce(response());
    const result = await getOrderDetails({ orderNumber: number, email });
    expect(result).toMatchObject({ state: 'error', order: null, source: 'center-vision' });
    expect(result).not.toHaveProperty('verifiedEmail');
    expect(request).toHaveBeenCalledOnce();
  },
);

it('rejects an object in place of account history instead of presenting an empty account', async () => {
  request.mockResolvedValueOnce(Response.json({ orders: [receipt] }));
  await expect(getMyOrders('owner')).rejects.toThrow('order_history_unavailable');
  expect(request).toHaveBeenCalledWith(
    '/api/customer?action=orders',
    expect.objectContaining({
      credentials: 'same-origin',
      cache: 'no-store',
      method: 'GET',
      headers: expect.objectContaining({ 'X-LHA-Customer-Id': 'owner' }),
    }),
  );
});

it('recovers a versioned archive including older Arabic and bilingual product names', () => {
  localStorage.setItem(
    archive,
    JSON.stringify({
      schemaVersion: 3,
      orders: [
        null,
        {
          order_number: number,
          customer_email: ' BUYER@example.invalid ',
          idempotency_key: 'saved',
          items_snapshot: [
            { name: { ar: 'كرة' }, quantity: 2, unit_price: '5' },
            { name: { en: 'Shirt', ar: 'قميص' }, quantity: 1, price: 15 },
            { name: {}, sku: 'LHA-3', quantity: 1, price: 1 },
          ],
        },
      ],
    }),
  );
  localStorage.setItem('lha-orders-v2', JSON.stringify([{ orderNumber: 'old' }]));
  const result = readLocalOrders();
  expect(result.error).toBeNull();
  expect(result.orders).toMatchObject([
    {
      orderNumber: number,
      email,
      idempotencyKey: 'saved',
      items: [
        { name: 'كرة', lineTotal: 10 },
        { name: 'Shirt', lineTotal: 15 },
        { name: '', sku: 'LHA-3', lineTotal: 1 },
      ],
    },
  ]);
  expect(request).not.toHaveBeenCalled();
});

it('keeps unknown archive formats intact if there are no older orders to migrate', () => {
  const unknown = JSON.stringify({ schemaVersion: 4, history: [{ orderNumber: number }] });
  localStorage.setItem(archive, unknown);
  expect(readLocalOrders()).toEqual({ orders: [], error: null });
  expect(localStorage.getItem(archive)).toBe(unknown);
});

it('reports blocked and quota-limited writes without replacing a saved receipt', () => {
  localStorage.setItem(archive, JSON.stringify([{ orderNumber: number }]));
  const setItem = Storage.prototype.setItem;
  const unavailable = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
  expect(writeLocalOrders([])).toMatchObject({
    ok: false,
    error: expect.objectContaining({ message: 'storage_unavailable' }),
  });
  const quota = new DOMException('full', 'QuotaExceededError');
  unavailable.mockImplementation(function (key, value) {
    if (key === archive) throw quota;
    return setItem.call(this, key, value);
  });
  expect(writeLocalOrders([])).toEqual({ ok: false, error: quota });
  expect(readLocalOrders().orders[0].orderNumber).toBe(number);
});

it('keeps local IDs stable on a legacy archive round trip without randomUUID', () => {
  vi.stubGlobal('crypto', {});
  const saved = [
    normalizeOrder({ orderNumber: number }),
    normalizeOrder({ orderNumber: 'LH-ORD-0000043' }),
  ];
  expect(saved[0].idempotencyKey).not.toBe(saved[1].idempotencyKey);
  expect(writeLocalOrders(saved).ok).toBe(true);
  const { orders } = readLocalOrders();
  expect(orders.map((order) => order.idempotencyKey)).toEqual(
    saved.map((order) => order.idempotencyKey),
  );
  expect(orders.map((order) => order.id)).toEqual(saved.map((order) => order.id));
});

it.each([
  ['payment', 'constructor', 'en', 'Status unavailable'],
  ['unknown', 'paid', 'ar', 'الحالة غير متاحة'],
  ['shipment', 'unknown_shipment_state', 'ar', 'الحالة غير متاحة'],
  ['order', null, 'en', 'Status unavailable'],
  ['fulfillment', '  ', 'ar', 'الحالة غير متاحة'],
])('returns a neutral accessible fallback for %s status %s', (kind, status, lang, label) => {
  expect(presentOrderStatus(kind, status, lang)).toMatchObject({
    known: false,
    category: 'neutral',
    label,
    accessibleLabel: label,
  });
});

it('normalizes delivery status and falls back to English for an unsupported locale', () => {
  const expected = {
    known: true,
    value: 'out_for_delivery',
    category: 'pending',
    label: 'Out for Delivery',
    accessibleLabel: 'Out for Delivery',
  };
  expect(presentOrderStatus('shipment', ' OUT_FOR_DELIVERY ')).toEqual(expected);
  expect(presentOrderStatus('shipment', 'out_for_delivery', 'fr')).toEqual(expected);
  expect(presentOrderStatus('shipment', 'out_for_delivery', 'constructor')).toEqual(expected);
  expect(presentOrderStatus('shipment', 'out_for_delivery', 'ar')).toEqual({
    ...expected,
    label: 'خرج للتوصيل',
    accessibleLabel: 'خرج للتوصيل',
  });
});

// Each tracking test starts a new document to exercise the sessionStorage restore path.
async function newTrackingDocument() {
  vi.resetModules();
  return import('../src/services/orderVerification');
}

it('restores only fresh scoped entries after a reload and keeps unrelated tab preferences', async () => {
  vi.useFakeTimers();
  const now = Date.now();
  const valid = { number, email, expires: now + 1800000 };
  const entries = [
    valid,
    { ...valid, expires: now },
    { ...valid, number: 'LH-ORD-0000043', expires: now + 1800001 },
    { ...valid, number: 'old-format' },
    { ...valid, email: null },
    { ...valid, expires: String(now + 10000) },
    null,
  ];
  sessionStorage.setItem('language', 'ar');
  sessionStorage.setItem('lha-order-verification:' + number, email);
  sessionStorage.setItem(session, JSON.stringify({ scope: 'alice', entries }));
  const tracking = await newTrackingDocument();
  expect(tracking.trackingEmail('alice', number)).toBe(email);
  expect(sessionStorage.getItem('lha-order-verification:' + number)).toBeNull();
  expect(JSON.parse(sessionStorage.getItem(session))).toEqual({ scope: 'alice', entries: [valid] });
  vi.advanceTimersByTime(1800000);
  expect(tracking.trackingEmail('alice', number)).toBe('');
  expect(sessionStorage.getItem('language')).toBe('ar');
});

it('does not replace remembered guest details with a malformed number or empty email', async () => {
  const { rememberTrackingEmail, trackingEmail } = await newTrackingDocument();
  rememberTrackingEmail(null, number, ' ' + email.toUpperCase() + ' ');
  rememberTrackingEmail(null, number, '  ');
  rememberTrackingEmail(null, number, null);
  rememberTrackingEmail(null, 'LH-ORD-123', email);
  expect(trackingEmail(null, number)).toBe(email);
  expect(JSON.parse(sessionStorage.getItem(session)).entries).toHaveLength(1);
  expect(localStorage.getItem(session)).toBeNull();
});

it('limits remembered lookups to the 16 newest entries and forgets them on account change', async () => {
  const { rememberTrackingEmail, trackingEmail, forgetTrackingEmail } = await newTrackingDocument();
  const ids = Array.from({ length: 17 }, (_, i) => 'LH-ORD-' + String(i + 1).padStart(7, '0'));
  for (const id of ids) rememberTrackingEmail('a', id, email);
  expect(trackingEmail('a', ids[0])).toBe('');
  expect(trackingEmail('a', ids[1])).toBe(email);
  forgetTrackingEmail('a', ids[1]);
  const reloaded = await newTrackingDocument();
  expect(reloaded.trackingEmail('a', ids[1])).toBe('');
  expect(reloaded.trackingEmail('a', ids[16])).toBe(email);
  expect(reloaded.trackingEmail('b', ids[16])).toBe('');
  expect(reloaded.trackingEmail('a', ids[16])).toBe('');
});

it('discards a malformed stored scope and still isolates memory when storage becomes inaccessible', async () => {
  sessionStorage.setItem(session, '{');
  const { rememberTrackingEmail, trackingEmail } = await newTrackingDocument();
  expect(trackingEmail(null, number)).toBe('');
  const unavailable = () => {
    throw new DOMException('blocked', 'SecurityError');
  };
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(unavailable);
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(unavailable);
  rememberTrackingEmail(null, number, email);
  expect(trackingEmail(null, number)).toBe(email);
  expect(trackingEmail('signed-in', number)).toBe('');
});

it('ignores reconnects while hidden, refreshes when visible, and stops observing after unmount', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  request
    .mockResolvedValueOnce(Response.json([receipt]))
    .mockResolvedValueOnce(Response.json([{ ...receipt, status: 'DELIVERED' }]));
  const view = renderHook(() => useOrderHistory('owner'));
  await waitFor(() =>
    expect(view.result.current[0].orders[0]?.orderStatus).toBe('in_delivery_process'),
  );
  visibility.mockReturnValue('hidden');
  act(() => {
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(request).toHaveBeenCalledOnce();
  visibility.mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await waitFor(() => expect(view.result.current[0].orders[0]?.orderStatus).toBe('delivered'));
  view.unmount();
  act(() => {
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(request).toHaveBeenCalledTimes(2);
});

it('does not retain a former account history on a temporary failure for the next account', async () => {
  request
    .mockResolvedValueOnce(Response.json([receipt]))
    .mockResolvedValueOnce(new Response('offline', { status: 503 }))
    .mockResolvedValueOnce(Response.json([]));
  const view = renderHook((userId) => useOrderHistory(userId), { initialProps: 'alice' });
  await waitFor(() => expect(view.result.current[0].orders[0]?.id).toBe(number));
  view.rerender('bob');
  expect(view.result.current[0]).toMatchObject({ userId: 'bob', state: 'loading', orders: [] });
  await waitFor(() =>
    expect(view.result.current[0]).toMatchObject({ userId: 'bob', state: 'error', orders: [] }),
  );
  act(() => view.result.current[1]());
  expect(view.result.current[0]).toMatchObject({ userId: 'bob', state: 'retrying', orders: [] });
  await waitFor(() =>
    expect(view.result.current[0]).toMatchObject({ userId: 'bob', state: 'success', orders: [] }),
  );
});

it('isolates a manual retry after an account change from the interrupted request', async () => {
  const stale = Promise.withResolvers();
  const retry = Promise.withResolvers();
  request
    .mockResolvedValueOnce(Response.json([receipt]))
    .mockReturnValueOnce(stale.promise)
    .mockReturnValueOnce(retry.promise);
  const view = renderHook((userId) => useOrderHistory(userId), { initialProps: 'alice' });
  await waitFor(() => expect(view.result.current[0].orders[0]?.id).toBe(number));
  view.rerender('bob');
  act(() => view.result.current[1]());
  expect(view.result.current[0]).toMatchObject({ userId: 'bob', state: 'retrying', orders: [] });
  await act(async () => retry.resolve(Response.json([])));
  await act(async () => stale.resolve(new Response(null, { status: 401 })));
  expect(view.result.current[0]).toMatchObject({ userId: 'bob', state: 'success', orders: [] });
  expect(request.mock.calls.map(([, init]) => init.headers['X-LHA-Customer-Id'])).toEqual([
    'alice',
    'bob',
    'bob',
  ]);
});
