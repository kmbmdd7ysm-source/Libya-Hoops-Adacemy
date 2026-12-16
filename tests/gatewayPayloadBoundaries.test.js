import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import customer from '../api/customer.js';
import storefront from '../api/storefront.js';
import lookup from '../api/center-vision-order-lookup.js';
import { eventReceipt } from '../server/event-registration.js';

const token = 'lha_' + 'b'.repeat(43);
const proof = 'p'.repeat(43);
const user = {
  id: 'member',
  email: 'member@example.test',
  emailVerifiedAt: '2026-01-01T00:00:00Z',
  profile: { display_name: 'Fixture' },
};
const session = { user, token, expiresAt: '2099-01-01T00:00:00Z' };
const upstream = vi.fn();
beforeEach(() => {
  vi.stubGlobal('fetch', upstream.mockReset());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function request(handler, action, body = {}, options = {}) {
  const res = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.code = code;
      return this;
    },
    json(result) {
      this.body = result;
    },
  };
  await handler(
    {
      method:
        options.method ?? (['session', 'orders', 'profile'].includes(action) ? 'GET' : 'POST'),
      query: { action },
      headers: {
        host: 'store.example',
        origin: 'https://store.example',
        'content-type': 'application/json',
        cookie: '__Host-lha-session=' + token,
        ...options.headers,
      },
      body,
    },
    res,
  );
  return res;
}

it.each(['session', 'login', 'redeem', 'password'])(
  'only publishes the customer fields used by the app for %s',
  async (action) => {
    const extra = { ...user, token, passwordHash: 'internal', binding: proof };
    upstream.mockResolvedValueOnce(
      Response.json(action === 'session' ? extra : { ...session, user: extra }),
    );
    const res = await request(customer, action, { token: proof });
    expect(res.code).toBe(200);
    expect(res.body).toEqual({ user });
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    if (action !== 'session') expect(res.headers['Set-Cookie'][0]).toContain('HttpOnly; Secure');
  },
);

it.each([
  ['session', { ...user, id: [user.id] }],
  ['login', { ...session, token: [token] }],
  ['login', { ...session, expiresAt: [session.expiresAt] }],
  ['login', { ...session, user: { ...user, email: {} } }],
  ['login', { ...session, user: { ...user, profile: [] } }],
  ['redeem', { ...session, requiresPassword: 'true' }],
  ['redeem', { requiresPassword: true }],
  ['orders', {}],
  ['register', { accepted: false, binding: proof }],
  ['recover', {}],
  ['delete-account', { deleted: false }],
])(
  'does not commit cookies or report success for a malformed %s receipt',
  async (action, result) => {
    upstream.mockResolvedValueOnce(Response.json(result));
    const res = await request(customer, action);
    expect(res.code).toBeGreaterThanOrEqual(500);
    expect(res.headers['Set-Cookie']).toBeUndefined();
    expect(Object.keys(res.body)).toEqual(['error']);
  },
);

it.each([
  ['redeem', { requiresPassword: true }],
  ['resend', { accepted: true }],
  ['recover', { accepted: true }],
  ['change-email', { accepted: true }],
  ['delete-account', { deleted: true }],
])('does not echo provider credentials in the %s acknowledgement', async (action, ack) => {
  upstream.mockResolvedValueOnce(Response.json({ ...ack, token, binding: proof }));
  const res = await request(customer, action, { token: proof });
  expect(res.code).toBe(200);
  expect(res.body).toEqual(
    action === 'redeem' ? { ...ack, recoveryId: expect.stringMatching(/^[a-f0-9]{64}$/) } : ack,
  );
  if (action === 'redeem')
    expect(res.headers['Set-Cookie'][0]).toContain('__Host-lha-action=' + proof);
});

it('rejects an unexpected logout body without echoing provider credentials or expiring the cookie', async () => {
  upstream.mockResolvedValueOnce(Response.json({ token, binding: proof }));
  const res = await request(customer, 'logout', { token: proof });
  expect(res.code).toBe(502);
  expect(res.body).toEqual({ error: 'invalid_center_vision_response' });
  expect(res.headers['Set-Cookie']).toBeUndefined();
});

const training = { id: 'training', type: 'training', quantity: 1 };
const event = {
  id: 'ev01',
  email: user.email,
  fullName: 'Test Person',
  locale: 'en',
  accountScope: user.id,
};

it.each([
  [401, 409],
  [403, 409],
  [500, 503],
])('does not register a place after session status %i', async (status, expected) => {
  upstream.mockResolvedValueOnce(new Response(null, { status }));
  expect((await request(storefront, 'event', event)).code).toBe(expected);
  expect(upstream).toHaveBeenCalledTimes(1);
  expect(upstream.mock.lastCall[0]).toMatch(/\/session$/);
});
it('preserves a central registration conflict after verifying the session', async () => {
  upstream
    .mockResolvedValueOnce(Response.json(user))
    .mockResolvedValueOnce(new Response(null, { status: 409 }));
  expect((await request(storefront, 'event', event)).code).toBe(409);
  expect(JSON.parse(upstream.mock.lastCall[1].body).locale).toBe('en');
});
it.each([
  [{ fullName: null }, {}, 400],
  [{ phone: [] }, {}, 400],
  [{ notes: {} }, {}, 400],
  [{ notes: 'x'.repeat(32000) }, {}, 413],
  [{}, { method: 'GET' }, 405],
  [{}, { headers: { 'content-type': undefined } }, 403],
])('rejects invalid event requests locally', async (patch, options, expected) => {
  expect((await request(storefront, 'event', { ...event, ...patch }, options)).code).toBe(expected);
  expect(upstream).not.toHaveBeenCalled();
});
it('requires a tracking body before contacting the service', async () => {
  expect((await request(lookup, null, null)).code).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});
it('preserves Arabic newsletter consent without forwarding the customer cookie', async () => {
  upstream.mockResolvedValueOnce(Response.json({ accepted: true, publicId: 'INQ-0000001' }));
  const body = { email: user.email, locale: 'ar', consent: true };
  expect((await request(storefront, 'newsletter', body)).body).toEqual({ ok: true });
  expect(JSON.parse(upstream.mock.lastCall[1].body)).toEqual(body);
  expect(upstream.mock.lastCall[1].headers.authorization).toBeUndefined();
});
it('does not redirect when merchant origins are unconfigured', async () => {
  vi.stubEnv('CENTER_VISION_CHECKOUT_ORIGINS', undefined);
  upstream.mockResolvedValueOnce(Response.json({ checkoutUrl: 'https://pay.example/start' }));
  expect((await request(storefront, 'payment', { items: [training] })).code).toBe(502);
});
it('preserves profile data on an authenticated read without resetting the session', async () => {
  upstream.mockResolvedValueOnce(Response.json(user.profile));
  const res = await request(customer, 'profile');
  expect(res.body).toEqual(user.profile);
  expect(upstream.mock.lastCall[1].headers.authorization).toBe('Bearer ' + token);
  expect(res.headers['Set-Cookie']).toBeUndefined();
});

it.each([401, 409])('keeps %i account failures free of internal details', async (status) => {
  upstream.mockResolvedValueOnce(Response.json({ token }, { status }));
  const res = await request(customer, 'state');
  expect(res.code).toBe(status);
  expect(JSON.stringify(res.body)).not.toContain(token);
});

const registration = {
  status: 'PENDING',
  registrationPublicId: 'LHA-EVR-0000001',
  orderPublicId: 'LH-ORD-0000001',
};
it.each([
  { items: [{ ...training, purchaseOption: { other: 'not an identifier' } }] },
  { items: [{ ...training, purchaseOption: { id: ['monthly'] } }] },
  { items: [training], customer: { email: [user.email] } },
  { items: [training], idempotencyKey: {} },
  {
    items: [
      {
        type: 'event',
        id: {},
        eventPublicId: 'LHA-EV-000054',
        registrationId: registration.registrationPublicId,
        quantity: 1,
      },
    ],
  },
])('declines nested payment fields outside the central contract', async (body) => {
  expect((await request(storefront, 'payment', body)).code).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});

it('forwards only the option identifier and rejects a coerced checkout link', async () => {
  vi.stubEnv('CENTER_VISION_CHECKOUT_ORIGINS', 'https://pay.example');
  upstream.mockResolvedValueOnce(Response.json({ checkoutUrl: ['https://pay.example/start'] }));
  const res = await request(storefront, 'payment', {
    items: [{ ...training, purchaseOption: { id: 'monthly', internal: true } }],
  });
  expect(JSON.parse(upstream.mock.lastCall[1].body).items).toEqual([
    { id: 'training', quantity: 1, purchaseOption: 'monthly' },
  ]);
  expect(res.code).toBe(502);
  expect(res.body).not.toHaveProperty('url');
});

const line = { description: 'Place', quantity: '1.000', unitPrice: 18.5, lineTotal: '18.5000' };
const order = {
  publicId: registration.orderPublicId,
  currencyCode: 'USD',
  status: 'CONFIRMED',
  paymentStatus: 'UNPAID',
  fulfillmentStatus: 'UNFULFILLED',
  orderDate: '2026-12-01T10:00:00Z',
  lines: [line],
  subtotal: '18.50',
  shippingTotal: '0.00',
  total: '18.5',
};
it.each([
  { subtotal: '18.51' },
  { total: 19 },
  { lines: [{ ...line, unitPrice: 0 }] },
  { lines: [{ ...line, lineTotal: 18.49 }] },
  {
    total: '10000000000000.0001',
    subtotal: '10000000000000.0002',
    lines: [{ ...line, unitPrice: '10000000000000.0001', lineTotal: '10000000000000.0001' }],
  },
])('keeps inconsistent single-place receipts out of payment', async (patch) => {
  upstream.mockResolvedValueOnce(Response.json({ ...order, ...patch }));
  expect(await eventReceipt('', registration, user.email)).toBeNull();
});

it('compares equivalent decimal representations without changing the original receipt', async () => {
  upstream.mockResolvedValueOnce(Response.json(order));
  expect(await eventReceipt('', registration, user.email)).toEqual({
    ...registration,
    currencyCode: 'USD',
    price: order.total,
  });
});

it('classifies malformed tracking JSON as an invalid receipt', async () => {
  upstream.mockResolvedValueOnce(new Response('{"publicId":'));
  const res = await request(lookup, null, { orderNumber: order.publicId, email: user.email });
  expect(res.code).toBe(502);
  expect(res.body).toEqual({ ok: false, error: 'invalid_center_vision_response' });
  expect(upstream.mock.lastCall[1].cache).toBe('no-store');
});

it.each([404, 500])('keeps lookup status %i distinct from malformed data', async (status) => {
  upstream.mockResolvedValueOnce(new Response('unavailable', { status }));
  const res = await request(lookup, null, { orderNumber: order.publicId, email: user.email });
  expect(res.code).toBe(status === 404 ? 404 : 503);
  expect(res.body).not.toHaveProperty('order');
});

it.each([
  { total: '0.00001' },
  { shippingTotal: '0.' + '0'.repeat(350) + '1' },
  { subtotal: '10000000000000000' },
  { lines: [{ ...line, unitPrice: 1.23456 }] },
  { lines: [{ ...line, quantity: '1.0001' }] },
  { lines: [{ ...line, quantity: '1000000000' }] },
])('rejects decimals outside the central schema in both receipt paths', async (patch) => {
  const invalid = { ...order, ...patch };
  upstream
    .mockResolvedValueOnce(Response.json(invalid))
    .mockResolvedValueOnce(Response.json([invalid]));
  const receipt = await request(lookup, null, { orderNumber: order.publicId, email: user.email });
  expect(receipt.code).toBe(502);
  expect((await request(customer, 'orders')).code).toBe(502);
});

it.each([
  { registrationPublicId: ['invalid'] },
  { orderPublicId: ['invalid'] },
  { status: 'CONFIRMED', price: -1 },
])('does not request an order for an invalid registration', async (patch) => {
  expect(await eventReceipt('', { ...registration, ...patch }, user.email)).toBeNull();
  expect(upstream).not.toHaveBeenCalled();
});

it('does not fall back to the current price when the original order is unavailable', async () => {
  upstream.mockResolvedValueOnce(new Response(null, { status: 503 }));
  expect(await eventReceipt('', { ...registration, price: 100 }, user.email)).toBeNull();
});
