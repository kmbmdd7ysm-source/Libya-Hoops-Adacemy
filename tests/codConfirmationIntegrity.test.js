import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import gateway from '../api/order-notification.js';

const receipt = {
  publicId: 'LH-ORD-0000001',
  status: 'CONFIRMED',
  fulfillmentStatus: 'UNFULFILLED',
  paymentStatus: 'UNPAID',
  currencyCode: 'USD',
  subtotal: '20',
  shippingTotal: '2.22',
  total: '22.22',
  duplicate: false,
};
const attempt = {
  idempotencyKey: '456789ab-1234-4abc-8123-456789abcdef',
  email: 'guest@example.invalid',
  items: [{ sku: 'LHA-TEE', quantity: 1 }],
  shipping: { country: 'LY' },
};
const transport = vi.fn();
const call = async ({ payload, input, cookie } = {}) => {
  const res = {
    setHeader: vi.fn(),
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  await gateway(
    {
      method: 'POST',
      headers: {
        host: 'store.example',
        origin: 'https://store.example',
        'x-lha-order-retry': 'client',
        cookie,
      },
      body: {
        orderNumber: 'LHA12345678',
        message: 'Test order',
        paymentMethod: 'Cash on Delivery',
        canonicalSubtotal: 20,
        canonicalShippingTotal: '2.22',
        syncPayload: { ...attempt, ...payload },
        ...input,
      },
    },
    res,
  );
  return res;
};
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  transport.mockReset().mockImplementation(async () => Response.json(receipt));
  vi.stubGlobal('fetch', transport);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  { ok: false },
  { status: 'CANCELLED' },
  { status: 'DRAFT' },
  { paymentStatus: 'REFUNDED' },
  { fulfillmentStatus: 'CANCELLED' },
  { currencyCode: 'LYD' },
  { duplicate: 'false' },
  { subtotal: '19.99', total: '22.21' },
  { shippingTotal: '2.23', total: '22.23' },
  { total: '22.2201' },
  { total: '22.22001' },
  { total: null },
  { subtotal: undefined },
  { shippingTotal: [] },
  { duplicate: true, total: '22.21' },
  {
    duplicate: true,
    total: '9007199254740992.0002',
    subtotal: '9007199254740992.0001',
    shippingTotal: 0,
  },
])('does not confirm an inconsistent Center Vision order %#', async (patch) => {
  transport.mockResolvedValueOnce(Response.json({ ...receipt, ...patch }));
  const res = await call();
  expect(res.code).toBeGreaterThanOrEqual(400);
  expect(res.body.ok).toBe(false);
  expect(res.body).not.toHaveProperty('orderNumber');
  expect(transport).toHaveBeenCalledOnce();
});
it('does not mistake an explicitly pending HTTP operation for a completed save', async () => {
  transport.mockResolvedValueOnce(Response.json(receipt, { status: 202 }));
  expect((await call()).code).toBe(502);
});
it('preserves a saved receipt after repricing, including alternate decimal serialization', async () => {
  transport.mockResolvedValueOnce(
    Response.json({ ...receipt, duplicate: true, subtotal: '21.0000', total: 23.22 }),
  );
  expect((await call()).body).toMatchObject({
    ok: true,
    duplicate: true,
    orderNumber: receipt.publicId,
  });
});
it('normalizes legacy delivery country aliases before reaching the central contract', async () => {
  expect((await call({ payload: { shipping: { countryCode: 'ly' } } })).body.ok).toBe(true);
  expect(JSON.parse(transport.mock.calls[0][1].body).shippingAddress.country).toBe('LY');
});
it.each([
  { payload: { currency: 'LYD' } },
  { payload: { email: [attempt.email] } },
  { payload: { idempotencyKey: [attempt.idempotencyKey] } },
  { payload: { items: [{ sku: ['LHA-TEE'], quantity: 1 }] } },
  { payload: { shipping: { country: ['LY'] } } },
  { payload: { shipping: { country: 'LY', countryCode: 'US' } } },
  { payload: { shipping: { country: 'LY', phone: {} } } },
  { input: { canonicalSubtotal: '20.00001' } },
  { input: { canonicalShippingTotal: false } },
  { input: { canonicalShippingTotal: { toString: null } } },
  { input: { canonicalShippingTotal: '-1' } },
  { input: { customerEmail: 'another@example.invalid' } },
  { input: { paymentMethod: ['Cash on Delivery'] } },
])('rejects a contradictory order or non-scalar fields before posting %#', async (options) => {
  expect((await call(options)).code).toBe(400);
  expect(transport).not.toHaveBeenCalled();
});
it('retires a stale account context while a password action is pending', async () => {
  const cookie = '__Host-lha-action=' + 'a'.repeat(43);
  expect((await call({ cookie })).code).toBe(409);
  expect(transport).not.toHaveBeenCalled();
});
it('cleans binary floating point noise without rounding a changed price', async () => {
  transport.mockResolvedValueOnce(Response.json({ ...receipt, subtotal: '0.30', total: '2.52' }));
  expect((await call({ input: { canonicalSubtotal: String(0.1 + 0.2) } })).code).toBe(200);
  expect(Number(JSON.parse(transport.mock.calls[0][1].body).expectedSubtotal)).toBe(0.3);
});

const recovery = '__Host-lha-action=' + 'a'.repeat(43);
const login = '__Host-lha-session=lha_' + 'b'.repeat(43);
it('keeps an explicit guest order independent of an unfinished password action', async () => {
  expect((await call({ cookie: recovery, payload: { accountScope: 'guest' } })).code).toBe(200);
  expect(transport.mock.calls[0][1].headers).not.toHaveProperty('authorization');
  expect(
    (await call({ cookie: recovery + '; ' + login, payload: { accountScope: 'guest' } })).code,
  ).toBe(409);
  expect(transport).toHaveBeenCalledOnce();
});
it.each([401, 403, 500])(
  'preserves the bag on a failed customer scope check %i',
  async (status) => {
    transport.mockResolvedValueOnce(new Response(null, { status }));
    const response = await call({ cookie: login, payload: { accountScope: 'buyer' } });
    expect(response.code).toBe(status === 500 ? 502 : 409);
    expect(response.body).not.toHaveProperty('retiredAttempt');
    expect(transport).toHaveBeenCalledOnce();
  },
);
it.each([
  { customerPhone: {} },
  { customerName: ' ' },
  { canonicalCurrency: 'LYD' },
  { syncPayload: '' },
  { syncPayload: '["test"]' },
  { orderNumber: '  ' },
  { orderNumber: ['LHA12345678'] },
])('refuses ambiguous identity or order metadata %j', async (input) => {
  expect((await call({ input })).code).toBe(400);
  expect(transport).not.toHaveBeenCalled();
});
it('forwards a persisted receipt state and historical integer quantities', async () => {
  transport.mockResolvedValueOnce(Response.json({ ...receipt, notification: 'pending' }));
  const result = await call({ payload: { items: [{ sku: 'LHA-TEE', quantity: '1' }] } });
  expect(result.body.notification).toBe('pending');
  expect(JSON.parse(transport.mock.calls[0][1].body).lines[0].quantity).toBe(1);
});
it('keeps a timed out checkout recoverable and excludes diagnostics', async () => {
  transport.mockRejectedValueOnce(new DOMException('private detail', 'TimeoutError'));
  const response = await call();
  expect(response.body).toMatchObject({ ok: false, retryable: true });
  expect(JSON.stringify(response.body)).not.toContain('private');
});
it.each([
  { status: 'CANCELLED' },
  { fulfillmentStatus: 'CANCELLED' },
  { paymentStatus: 'REFUNDED' },
])('retires only a verified previously recorded inactive attempt %j', async (patch) => {
  transport.mockResolvedValueOnce(Response.json({ ...receipt, ...patch, duplicate: true }));
  const response = await call();
  expect(response.code).toBe(409);
  expect(response.body).toEqual({
    ok: false,
    error: 'inactive_order',
    retryable: false,
    retiredAttempt: attempt.idempotencyKey,
  });
  expect(transport).toHaveBeenCalledOnce();
});
it.each([
  { duplicate: false },
  { total: '1' },
  { subtotal: null },
  { status: 'DRAFT' },
  { paymentStatus: 'unknown' },
  { currencyCode: 'LYD' },
  { ok: false },
])('does not retire the key on contradictory receipt %j', async (patch) => {
  transport.mockResolvedValueOnce(
    Response.json({ ...receipt, status: 'CANCELLED', duplicate: true, ...patch }),
  );
  const response = await call();
  expect(response.body.ok).toBe(false);
  expect(response.body).not.toHaveProperty('retiredAttempt');
});

it('accepts the canonical currency on the standard checkout payload', async () => {
  const response = await call({
    payload: { currency: 'USD' },
    input: { canonicalCurrency: 'USD' },
  });
  expect(response.body.ok).toBe(true);
});
