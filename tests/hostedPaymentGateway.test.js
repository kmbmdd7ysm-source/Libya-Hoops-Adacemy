import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import storefront from '../api/storefront.js';

const orderNumber = 'LH-ORD-0000037';
const checkoutUrl = 'https://merchant.example/checkout';
const statusToken = 'b'.repeat(43);
const proof = '__Host-lha-pay-' + orderNumber + '=' + statusToken;
const session = '__Host-lha-session=lha_' + 'a'.repeat(43);
const guest = { accountScope: 'guest', orderNumber };
const amount = { amountMinor: 1500, currencyCode: 'USD' };
const plan = {
  id: 'ot12',
  quantity: 1,
  type: 'training',
  purchaseOption: { id: 'one-month' },
  fulfillmentType: 'digital_training',
  unitPrice: 15,
};
const product = {
  id: 'socks',
  quantity: 2,
  type: 'product',
  sku: 'lha-sock-perf-wh-s/m',
  unitPrice: 12.5,
};
const shipping = {
  firstName: 'Test',
  lastName: 'Owner',
  line1: 'Test road',
  city: 'Tripoli',
  country: 'LY',
};
const payment = {
  customer: { email: 'Test@EXAMPLE.invalid', name: '', phone: '' },
  accountScope: 'guest',
  idempotencyKey: '1592d7d5-b95d-4434-858d-123456789abc',
  country: 'LY',
  currency: 'USD',
  displayCurrency: 'USD',
  method: 'libyan_card',
  expectedSubtotal: 15,
  shippingTotal: 0,
  quotedTotal: 15,
  locale: 'ar',
  items: [plan],
  shipping: null,
};
const mixed = {
  ...payment,
  customer: { ...payment.customer, name: 'Test Owner', phone: '12345' },
  expectedSubtotal: 40,
  shippingTotal: 2.22,
  quotedTotal: 42.22,
  shipping,
  items: [product, plan],
};
const upstream = vi.fn();
beforeEach(() => {
  vi.stubEnv('CENTER_VISION_CHECKOUT_ORIGINS', ' https://merchant.example ');
  vi.stubGlobal('fetch', upstream.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function send(body, cookie = '', action = 'payment') {
  const req = {
    headers: {
      host: 'store.example',
      origin: 'https://store.example',
      'content-type': 'application/json',
      cookie,
    },
    method: 'POST',
    query: { action },
    body,
  };
  const res = {
    headers: {},
    status(code) {
      this.code = code;
      return this;
    },
    setHeader(key, value) {
      this.headers[key] = value;
    },
    json(data) {
      this.body = data;
    },
  };
  await storefront(req, res);
  return res;
}

it('binds a hosted training order to its country, price, period, and a per-order HttpOnly proof', async () => {
  upstream.mockResolvedValueOnce(Response.json({ orderNumber, checkoutUrl, statusToken }));
  const res = await send({
    ...payment,
    method: 'international_card',
    country: 'FR',
    statusToken: 'input',
    customer: { ...payment.customer, extra: 'private' },
  });
  expect(res.code).toBe(200);
  expect(res.headers['Cache-Control']).toBe('no-store');
  expect(res.headers['Set-Cookie']).toBe(
    proof + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400',
  );
  expect(res.body).toEqual({ ok: true, url: checkoutUrl, sessionId: orderNumber });
  const [url, init] = upstream.mock.lastCall;
  expect(url).toMatch(/\/v1\/public\/store\/lha\/payment-session$/);
  expect(init.headers).not.toHaveProperty('authorization');
  expect(JSON.parse(init.body)).toEqual({
    fullName: 'LHA customer',
    email: 'test@example.invalid',
    idempotencyKey: payment.idempotencyKey,
    locale: 'ar',
    currencyCode: 'USD',
    method: 'international_card',
    expectedSubtotal: '15.00',
    shippingTotal: '0.00',
    shippingAddress: { country: 'FR' },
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

it('forwards a verified member and only canonical product, program and delivery fields', async () => {
  upstream
    .mockResolvedValueOnce(Response.json({ id: 'member' }))
    .mockResolvedValueOnce(Response.json({ orderNumber, checkoutUrl, statusToken }));
  const res = await send(
    {
      ...mixed,
      accountScope: 'member',
      shipping: { ...shipping, privateNote: 'private', apartment: ' B ' },
    },
    session,
  );
  expect(res.code).toBe(200);
  expect(upstream.mock.calls[0][0]).toMatch(/\/customer\/session$/);
  const init = upstream.mock.lastCall[1];
  expect(init.headers.authorization).toBe('Bearer lha_' + 'a'.repeat(43));
  const body = JSON.parse(init.body);
  expect(body.shippingAddress).toEqual({ ...shipping, apartment: 'B' });
  expect(body.lines[0]).toEqual({ sku: 'LHA-SOCK-PERF-WH-SM', quantity: 2 });
  expect(body).toMatchObject({
    expectedSubtotal: '40.00',
    shippingTotal: '2.22',
    phone: '12345',
    method: 'libyan_card',
  });
});

it.each([
  { method: undefined },
  { method: 'digital_wallet' },
  { idempotencyKey: {} },
  { idempotencyKey: 'invalid' },
  { accountScope: null },
  { locale: 'fr' },
  { country: ['LY'] },
  { country: 'ly' },
  { country: 'US' },
  { customer: { ...payment.customer, phone: ['12345'] } },
  { customer: { ...payment.customer, name: 'abc\n' } },
  { currency: 'LYD' },
  { displayCurrency: 'LYD' },
  { quotedTotal: 15.1 },
  { expectedSubtotal: '15' },
  { expectedCashTotalLyd: 150 },
  { shippingTotal: 1, quotedTotal: 16 },
  { shipping },
  { items: [{ ...plan, unitPrice: 15.001 }] },
  { items: [{ ...plan, id: 'other' }] },
  { items: [{ ...plan, unitPrice: 0 }] },
  {
    items: [
      { id: 'ev54', type: 'event', registrationId: 'LHA-EVR-0000002', quantity: 1, unitPrice: 15 },
    ],
  },
  { ...mixed, items: [{ ...product, sku: 'LHA-ONLINE-OT12' }, plan] },
  { ...mixed, items: [{ ...product, purchaseOption: 'annual' }, plan] },
  { ...mixed, shipping: null },
  { ...mixed, shipping: { ...shipping, countryCode: 'DE' } },
  { ...mixed, shipping: { ...shipping, address: 'another street' } },
  { ...mixed, shipping: { ...shipping, postal: 12345 } },
  { ...mixed, shipping: { ...shipping, firstName: '' } },
  { ...mixed, customer: payment.customer },
])(
  'fails closed before issuing a payment with a conflicting quote or identity %#',
  async (patch) => {
    expect((await send({ ...payment, ...patch })).code).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  },
);

it('cannot create a merchant order without trusted checkout origins', async () => {
  vi.stubEnv(
    'CENTER_VISION_CHECKOUT_ORIGINS',
    'http://merchant.example, https://merchant.example/path',
  );
  expect((await send(payment)).code).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});
it.each([
  { checkoutUrl, statusToken },
  { checkoutUrl, orderNumber },
  { checkoutUrl, orderNumber, statusToken: statusToken + ';' },
  { checkoutUrl: 'https://other.example', orderNumber, statusToken },
])('refuses incomplete or untrusted merchant receipts %#', async (reply) => {
  upstream.mockResolvedValueOnce(Response.json(reply));
  const res = await send(payment);
  expect(res.code).toBe(502);
  expect(res.body).toEqual({ ok: false });
  expect(res.headers).not.toHaveProperty('Set-Cookie');
});

it('binds a status read to both the expected owner and the proof for this exact order', async () => {
  for (const [body, cookie, code] of [
    [{ ...guest, statusToken }, '', 403],
    [{ ...guest, orderNumber: 'LH-ORD-0000038' }, proof, 403],
    [{ ...guest, accountScope: null }, proof, 403],
    [{ ...guest, orderNumber: 'invalid' }, proof, 403],
    [guest, proof + '; ' + session, 409],
    [{ ...guest, accountScope: 'member' }, proof, 409],
  ])
    expect((await send(body, cookie, 'payment-status')).code).toBe(code);
  expect(upstream).not.toHaveBeenCalled();
  upstream.mockResolvedValueOnce(
    Response.json({ orderNumber, status: 'paid', ...amount, statusToken, private: 'extra' }),
  );
  const res = await send({ ...guest, statusToken: 'input' }, proof, 'payment-status');
  expect(res.code).toBe(200);
  expect(res.body).toEqual({ ok: true, orderNumber, status: 'paid', ...amount });
  const [url, init] = upstream.mock.lastCall;
  expect(url).toMatch(/\/v1\/public\/store\/lha\/payment-status$/);
  expect(JSON.parse(init.body)).toEqual({ orderNumber, statusToken });
  expect(init.headers).not.toHaveProperty('authorization');
});

it.each([
  { orderNumber: 'LH-ORD-0000001' },
  { status: 'success' },
  { currencyCode: 'LYD' },
  { amountMinor: '1500' },
  { amountMinor: 0 },
])('does not expose an ambiguous status receipt %#', async (patch) => {
  upstream.mockResolvedValueOnce(
    Response.json({ orderNumber, status: 'paid', ...amount, ...patch }),
  );
  const res = await send(guest, proof, 'payment-status');
  expect(res.code).toBe(502);
  expect(res.body).toEqual({ ok: false });
});

it('requires a completed session creation and an exact 200 status receipt from Center', async () => {
  const created = { checkoutUrl, orderNumber, statusToken };
  const settled = { orderNumber, status: 'paid', ...amount };
  upstream
    .mockResolvedValueOnce(Response.json(created, { status: 201 }))
    .mockResolvedValueOnce(Response.json(created, { status: 202 }))
    .mockResolvedValueOnce(Response.json(settled, { status: 201 }))
    .mockResolvedValueOnce(Response.json(settled, { status: 202 }));
  expect((await send(payment)).code).toBe(200);
  const provisional = await send(payment);
  expect(provisional.code).toBe(502);
  expect(provisional.headers).not.toHaveProperty('Set-Cookie');
  expect(provisional.body).toEqual({ ok: false });
  for (let i = 0; i < 2; i++) {
    const unconfirmed = await send(guest, proof, 'payment-status');
    expect(unconfirmed.code).toBe(502);
    expect(unconfirmed.body).toEqual({ ok: false });
  }
});

it.each([429, 503])(
  'relays a bounded wait without leaking the upstream payment error on %i',
  async (status) => {
    upstream.mockResolvedValueOnce(
      new Response('private', { status, headers: { 'retry-after': '12' } }),
    );
    const res = await send(guest, proof, 'payment-status');
    expect(res.code).toBe(status);
    expect(res.body).toEqual({ ok: false });
    expect(res.headers['Retry-After']).toBe('12');
    expect(upstream).toHaveBeenCalledTimes(1);
  },
);

it('does not relay arbitrary status headers or apply waits to a payment creation', async () => {
  upstream
    .mockResolvedValueOnce(
      new Response('private', { status: 429, headers: { 'retry-after': 'invalid' } }),
    )
    .mockResolvedValueOnce(
      new Response('private', { status: 503, headers: { 'retry-after': '120' } }),
    );
  const status = await send(guest, proof, 'payment-status');
  expect(status.headers).not.toHaveProperty('Retry-After');
  const started = await send(payment);
  expect(started.headers).not.toHaveProperty('Retry-After');
  expect(upstream).toHaveBeenCalledTimes(2);
});

it('requires a dedicated approved origin for a centrally enabled hosted wallet', async () => {
  vi.stubEnv('CENTER_VISION_WALLET_ORIGINS', 'https://wallet.example');
  const checkoutUrl = 'https://wallet.example/checkout';
  upstream.mockResolvedValueOnce(Response.json({ orderNumber, checkoutUrl, statusToken }));
  const res = await send({ ...payment, method: 'digital_wallet' });
  expect(res.code).toBe(200);
  expect(res.body).toEqual({ ok: true, url: checkoutUrl, sessionId: orderNumber });
  expect(JSON.parse(upstream.mock.calls[0][1].body).method).toBe('digital_wallet');
});
