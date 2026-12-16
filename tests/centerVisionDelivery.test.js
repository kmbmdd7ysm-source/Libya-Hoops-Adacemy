import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import storefront from '../api/storefront.js';
import customer from '../api/customer.js';
import cod from '../api/order-notification.js';
import orders from '../api/center-vision-order-lookup.js';
import retired from '../api/center-vision-order-export.js';
import settings from '../api/commerce-settings.js';
import inventory from '../api/center-vision-inventory.js';
import inquiry from '../api/formspree.js';
import health from '../api/order-sync-health.js';
import { eventReceipt } from '../server/event-registration.js';
import { publicOrderReceipt } from '../server/order-receipt.js';
import {
  matchesVerifiedTrainingSettlement,
  quoteTrainingCheckout,
} from '../server/trainingCheckout.mjs';
import { onlineTraining } from '../src/data/onlineTraining.js';

const headers = {
  host: 'store.example',
  origin: 'https://store.example',
  'content-type': 'application/json',
};
const session = '__Host-lha-session=lha_' + 'z'.repeat(43);
const email = 'store@example.invalid';
const publicId = 'LH-ORD-0000142';
const key = '12345678-1234-4123-8123-123456789abc';
const item = { id: 'tee', type: 'product', sku: 'LHA-TEE-001', quantity: 2 };
const order = (patch = {}) => ({
  orderNumber: 'LHA000123',
  paymentMethod: 'Cash on Delivery',
  message: 'Confirmation',
  syncPayload: { idempotencyKey: key, email, shipping: { country: 'LY' }, items: [item], ...patch },
});
const upstream = vi.fn();
async function send(handler, { action, body, method = 'POST', extra = {}, query = {} } = {}) {
  const response = {
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(n) {
      this.code = n;
      return this;
    },
    json(value) {
      this.body = value;
    },
    end() {},
  };
  await handler(
    { query: { action, ...query }, headers: { ...headers, ...extra }, body, method },
    response,
  );
  expect(response.headers['Cache-Control']).toContain('no-store');
  return response;
}
beforeEach(() => {
  vi.stubGlobal('fetch', upstream.mockReset().mockRejectedValue(new Error('service offline')));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it.each([cod, inquiry, orders, settings, customer])(
  'declines an unsupported request without contacting the center (%s)',
  async (handler) => {
    expect((await send(handler, { method: 'PUT', action: 'login' })).code).toBe(405);
    expect(upstream).not.toHaveBeenCalled();
  },
);
it('keeps the old order export retired', async () => {
  expect((await send(retired)).code).toBe(410);
  expect(upstream).not.toHaveBeenCalled();
});
it.each([inventory, health])('reports loss of upstream service (%s)', async (handler) => {
  expect((await send(handler, { method: 'GET' })).code).toBe(503);
});
it('confirms only approved payment methods', async () => {
  upstream.mockResolvedValueOnce(
    Response.json({
      currency: 'USD',
      shippingCountry: 'LY',
      shippingLyd: 20,
      freeShippingThresholdUsd: 70,
      usdToLydRate: 9,
      paymentMethods: ['cash_on_delivery', 'unrecognized'],
    }),
  );
  expect(
    (await send(settings, { method: 'GET', query: { view: 'payment-methods' } })).body.methods,
  ).toEqual(['cash_on_delivery']);
});
it('does not forward unconfirmed or expired account state', async () => {
  const get = (extra) => send(customer, { method: 'GET', action: 'session', extra });
  expect((await get({})).body.user).toBeNull();
  expect(upstream).not.toHaveBeenCalled();
  upstream.mockResolvedValueOnce(new Response('', { status: 401 }));
  const expired = await get({ cookie: session });
  expect(expired.body.user).toBeNull();
  expect(expired.headers['Set-Cookie']).toMatch(/Max-Age=0/);
  expect((await get({ cookie: session })).code).toBe(503);
});
it('protects account bindings, failed recovery and complete sign out', async () => {
  const token = 't'.repeat(43);
  upstream.mockResolvedValueOnce(Response.json({ binding: token, accepted: true }));
  const a = await send(customer, { action: 'register', body: { email } });
  expect(a.body).toEqual({ accepted: true });
  expect(a.headers['Set-Cookie'][0]).toContain('HttpOnly; Secure; SameSite=Lax; Max-Age=1800');
  upstream.mockResolvedValueOnce(new Response('', { status: 400 }));
  const b = await send(customer, { action: 'redeem', body: { token } });
  expect(b.code).toBe(400);
  expect(b.headers['Set-Cookie']).toContain('Max-Age=0');
  upstream.mockResolvedValueOnce(new Response(null, { status: 204 }));
  const out = await send(customer, {
    action: 'logout-all',
    extra: { cookie: session, 'x-lha-customer-id': 'member' },
  });
  expect(upstream.mock.lastCall[1].headers['x-lha-customer-id']).toBe('member');
  expect(out.headers['Set-Cookie']).toHaveLength(3);
  expect(out.headers['Set-Cookie'].every((s) => s.endsWith('Max-Age=0'))).toBe(true);
});
it('rejects an incomplete sign-in result and oversized input', async () => {
  expect((await send(customer, { action: 'login', body: { name: 'x'.repeat(90001) } })).code).toBe(
    413,
  );
  upstream.mockResolvedValueOnce(Response.json({ user: { id: 'member' } }));
  const result = await send(customer, { action: 'login', body: { email } });
  expect(result.code).toBe(503);
  expect(result.headers['Set-Cookie']).toBeUndefined();
});
it('forwards an allowed activity without its extra fields', async () => {
  upstream.mockResolvedValueOnce(Response.json({ recorded: true }));
  expect(
    (await send(storefront, { action: 'activity', body: { event: 'add_to_cart', email } })).code,
  ).toBe(204);
  expect(JSON.parse(upstream.mock.calls[0][1].body)).toEqual({ event: 'add_to_cart' });
});
it('only confirms a newsletter change on the matching central state', async () => {
  const request = {
    action: 'newsletter-action',
    body: { action: 'cancel', id: 'INQ-0000123', token: 'n'.repeat(43) },
  };
  upstream
    .mockResolvedValueOnce(Response.json({ state: 'WITHDRAWN' }))
    .mockResolvedValueOnce(Response.json({ state: 'ACTIVE' }));
  expect((await send(storefront, request)).body.state).toBe('WITHDRAWN');
  expect((await send(storefront, request)).code).toBe(502);
});
it.each([
  { body: [] },
  { action: 'unknown', body: {} },
  { action: 'event', body: { id: 'ev42', fullName: 'A', email } },
  {
    action: 'event',
    body: { id: 'ev42', fullName: 'Two', email },
    extra: { origin: 'https://elsewhere.example' },
  },
])('does not forward invalid storefront input', async (req) => {
  expect([400, 403]).toContain((await send(storefront, req)).code);
  expect(upstream).not.toHaveBeenCalled();
});
it.each([
  [true, 400],
  ['1e1', 400],
  [1.5, 400],
  [null, 400],
  [100, 400],
  [0, 400],
])('checks quantity %s before creating a payment session or order', async (quantity, code) => {
  const items = [{ ...item, quantity }];
  expect((await send(storefront, { action: 'payment', body: { items } })).code).toBe(code);
  expect((await send(cod, { body: order({ items }) })).code).toBe(code);
  expect(upstream).not.toHaveBeenCalled();
});
it.each([
  ['https://pay.example/session', 200],
  ['http://pay.example/session', 502],
  ['https://other.example/session', 502],
  ['https://a@pay.example/session', 502],
  ['invalid', 503],
])('checks the configured merchant before redirecting to %s', async (checkoutUrl, code) => {
  vi.stubEnv('CENTER_VISION_CHECKOUT_ORIGINS', ' https://pay.example ,https://second.example');
  upstream.mockResolvedValueOnce(Response.json({ checkoutUrl }));
  const result = await send(storefront, {
    action: 'payment',
    body: { customer: { email }, items: [{ ...item, price: 10 }], idempotencyKey: key },
  });
  expect(result.code).toBe(code);
  expect(result.body.url).toBe(code === 200 ? checkoutUrl : undefined);
  expect(JSON.parse(upstream.mock.calls[0][1].body).items).toEqual([
    { id: 'tee', sku: item.sku, quantity: 2 },
  ]);
});
it.each([
  { items: [] },
  { paymentMethod: 'wallet' },
  { idempotencyKey: 'missing' },
  { email: 'bad' },
])('declines incomplete cash requests before contacting the center', async (bad) => {
  expect((await send(cod, { body: order(bad) })).code).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});
it('refuses invalid origins, wrong content and invalid cash order envelopes', async () => {
  expect((await send(cod, { body: { syncPayload: '{' } })).code).toBe(400);
  expect((await send(cod, { body: order(), extra: { 'content-length': '66000' } })).code).toBe(413);
  for (const cookie of [session, ''])
    expect(
      (await send(cod, { body: order(), extra: { origin: 'https://elsewhere.example', cookie } }))
        .code,
    ).toBe(403);
  expect((await send(cod, { body: order(), extra: { 'content-type': 'text/plain' } })).code).toBe(
    415,
  );
  expect(upstream).not.toHaveBeenCalled();
});
it('reuses the same order key after a lost response and a missing receipt', async () => {
  vi.useFakeTimers();
  upstream
    .mockRejectedValueOnce(new Error('connection lost'))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ publicId, duplicate: true }));
  const reply = send(cod, { body: order() });
  await vi.runAllTimersAsync();
  expect((await reply).body).toMatchObject({ ok: true, orderNumber: publicId, duplicate: true });
  expect(upstream.mock.calls.map(([, args]) => JSON.parse(args.body).idempotencyKey)).toEqual([
    key,
    key,
    key,
  ]);
});
it('reports an unconfirmed cash order once and keeps service diagnostics private', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const reply = send(cod, { body: order() });
  await vi.runAllTimersAsync();
  const result = await reply;
  expect(result.code).toBe(502);
  expect(result.body.retryable).toBe(true);
  expect(upstream).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(result.body)).not.toContain('service offline');
});
it('distinguishes an invalid order number from an unavailable lookup', async () => {
  expect((await send(orders, { body: {} })).code).toBe(400);
  expect((await send(orders, { body: { email, orderNumber: publicId } })).code).toBe(503);
});
it('requires a valid receipt for inquiries and a valid optional attempt key', async () => {
  const body = {
    name: 'Test Buyer',
    email,
    message: 'Message for the academy',
    inquiryType: 'general',
  };
  expect((await send(inquiry, { body: { ...body, attemptId: 'invalid' } })).code).toBe(400);
  expect((await send(inquiry, { body })).code).toBe(502);
});
it('does not accept malformed event currency or receipt dates', async () => {
  expect(
    await eventReceipt(
      '',
      { status: 'CONFIRMED', registrationPublicId: 'LHA-EVR-0000001', currencyCode: 'bad' },
      email,
    ),
  ).toBeNull();
  expect(
    publicOrderReceipt({
      publicId,
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      fulfillmentStatus: 'PENDING',
      currencyCode: 'USD',
      orderDate: 'yesterday',
    }),
  ).toBeNull();
});
it('checks the training price and settlement identity again', () => {
  const p = onlineTraining.find((x) => x.available && !x.purchaseOptions?.length);
  const original = p.price;
  try {
    p.price = 1.111;
    expect(() =>
      quoteTrainingCheckout({
        currency: 'USD',
        items: [{ type: 'training', id: p.id, quantity: 1 }],
      }),
    ).toThrow('invalid_catalog_price');
  } finally {
    p.price = original;
  }
  const order = { amount: 100, currency: 'USD', paymentStatus: 'unpaid' };
  expect(matchesVerifiedTrainingSettlement(order, { status: 'settled' })).toBe(false);
  expect(matchesVerifiedTrainingSettlement({ ...order, amount: 0 }, { status: 'settled' })).toBe(
    false,
  );
});
it('keeps the quantity limit across multiple lines with the same canonical SKU', async () => {
  const items = [
    { ...item, sku: 'LHA-SOCK-PERF-WH-S/M', quantity: 80 },
    { ...item, sku: 'LHA-SOCK-PERF-WH-SM', quantity: 20 },
  ];
  expect((await send(cod, { body: order({ items }) })).code).toBe(400);
  expect((await send(storefront, { action: 'payment', body: { items } })).code).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
  items[0].quantity = 3;
  upstream.mockResolvedValueOnce(Response.json({ publicId }));
  expect((await send(cod, { body: order({ items }) })).code).toBe(200);
  expect(JSON.parse(upstream.mock.lastCall[1].body).lines).toEqual([
    { sku: 'LHA-SOCK-PERF-WH-SM', quantity: 23 },
  ]);
});
it('treats interrupted service responses as unconfirmed instead of success', async () => {
  // The inventory reader already took a slot on the monotonic clock. Resetting
  // that clock to zero here can queue the first read before we advance retries.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const broken = async () => {
    throw new Error('stream interrupted');
  };
  upstream.mockResolvedValue({ ok: true, status: 200, json: broken, text: broken });
  expect((await send(inventory, { method: 'GET' })).code).toBe(502);
  expect((await send(orders, { body: { email, orderNumber: publicId } })).code).toBe(502);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const reply = send(cod, { body: order() });
  await vi.runAllTimersAsync();
  expect((await reply).code).toBe(502);
});

it('does not report order readiness when the configured target is whitespace', async () => {
  vi.stubEnv('CENTER_VISION_API_BASE_URL', '  ');
  upstream.mockResolvedValue(
    Response.json({ status: 'ready', database: 'ok', storage: { status: 'ok' } }),
  );
  const result = await send(health, { method: 'GET' });
  expect(result.code).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});

it('fails closed if a legacy order transport rejects without an error object', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  upstream.mockRejectedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const result = send(cod, { body: order() });
  await vi.runAllTimersAsync();
  const reply = await result;
  expect(reply.code).toBe(502);
  expect(reply.body).toMatchObject({ ok: false, error: 'order_sync_failed' });
  expect(upstream).toHaveBeenCalledTimes(3);
  expect(
    new Set(upstream.mock.calls.map(([, options]) => JSON.parse(options.body).idempotencyKey)),
  ).toEqual(new Set([key]));
});

it('correlates a lost response and delayed confirmation without recording customer or order data', async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  upstream
    .mockRejectedValueOnce(new Error(email))
    .mockResolvedValueOnce(Response.json({ publicId, duplicate: true }));
  const reply = send(cod, { body: order(), extra: { 'x-request-id': 'unsafe-caller-reference' } });
  await vi.runAllTimersAsync();
  const response = await reply;
  expect(response.code).toBe(200);
  const requestId = response.headers['X-Request-Id'];
  expect(requestId).toMatch(/^[a-f\d-]{36}$/);
  expect(upstream.mock.calls.map(([, args]) => args.headers['x-request-id'])).toEqual([
    requestId,
    requestId,
  ]);
  expect(log).toHaveBeenCalledWith('LHA_ORDER_CONFIRMED', {
    requestId,
    duplicate: true,
    recovery: false,
    durationMs: expect.any(Number),
  });
  for (const sensitive of [key, email, publicId, 'unsafe-caller-reference'])
    expect(JSON.stringify(log.mock.calls)).not.toContain(sensitive);
});
