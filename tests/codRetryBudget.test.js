import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import gateway from '../api/order-notification.js';
import { sendFormspree } from '../src/services/formspree';

const key = '12345678-1234-4123-8123-123456789abc';
const order = {
  formType: 'order',
  orderNumber: 'LHA000123',
  paymentMethod: 'Cash on Delivery',
  message: 'Test order',
  syncPayload: {
    accountScope: 'guest',
    idempotencyKey: key,
    email: 'guest@example.invalid',
    shipping: { country: 'LY' },
    items: [{ sku: 'LHA-TEE', quantity: 1 }],
  },
};
const receipt = { publicId: 'LH-ORD-0000001', duplicate: true };

async function forward(body, headers = {}) {
  const res = {
    headers: new Headers(),
    setHeader(key, value) {
      this.headers.set(key, value);
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      return Response.json(data, { status: this.statusCode, headers: this.headers });
    },
  };
  return gateway({ method: 'POST', headers, body }, res);
}

// Exercise the client and gateway together, with no network or real timers.
const center = vi.fn();
const browser = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  center.mockReset().mockRejectedValue(new Error('connection lost'));
  browser
    .mockReset()
    .mockImplementation((request) => forward(JSON.parse(request.body), request.headers));
  vi.stubGlobal('fetch', (url, request) =>
    url === '/api/order-notification' ? browser(request) : center(url, request),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('bounds a prolonged outage to three central writes across both layers', async () => {
  const result = expect(sendFormspree(order)).rejects.toThrow('order-notification:502');
  await vi.runAllTimersAsync();
  await result;
  expect(browser).toHaveBeenCalledTimes(3);
  expect(center).toHaveBeenCalledTimes(3);
  for (const [url, request] of center.mock.calls) {
    expect(url).toMatch(/\/store\/lha\/cod-order$/);
    expect(JSON.parse(request.body).idempotencyKey).toBe(key);
    expect(request.headers).not.toHaveProperty('x-lha-order-retry');
  }
});

it('recovers the same receipt after a lost gateway reply and a malformed upstream receipt', async () => {
  center
    .mockResolvedValueOnce(Response.json(receipt))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json(receipt));
  browser.mockImplementationOnce(async (request) => {
    await forward(JSON.parse(request.body), request.headers);
    throw new Error('reply lost');
  });
  const pending = sendFormspree(order);
  await vi.runAllTimersAsync();
  await expect(pending).resolves.toMatchObject({ orderNumber: receipt.publicId, duplicate: true });
  expect(center.mock.calls.map(([, request]) => JSON.parse(request.body).idempotencyKey)).toEqual([
    key,
    key,
    key,
  ]);
});

it('rechecks ownership before writing again if a session changes during recovery', async () => {
  browser.mockImplementation((request) =>
    forward(JSON.parse(request.body), {
      ...request.headers,
      host: 'store.example',
      origin: 'https://store.example',
      cookie: '__Host-lha-session=lha_' + (browser.mock.calls.length === 1 ? 'a' : 'b').repeat(43),
    }),
  );
  center
    .mockResolvedValueOnce(Response.json({ id: 'first' }))
    .mockResolvedValueOnce(new Response(null, { status: 408 }))
    .mockResolvedValueOnce(Response.json({ id: 'second' }));
  const result = expect(
    sendFormspree({ ...order, syncPayload: { ...order.syncPayload, accountScope: 'first' } }),
  ).rejects.toThrow('order-notification:409');
  await vi.runAllTimersAsync();
  await result;
  expect(browser).toHaveBeenCalledTimes(2);
  expect(center.mock.calls.map(([url]) => url.split('/').pop())).toEqual([
    'session',
    'cod-order',
    'session',
  ]);
});

it.each([
  [429, '24', 24000],
  [429, 'Tue, 01 Jan 2030 00:00:33 GMT', 33000],
  [429, 'unparseable', 60000],
  [429, null, 60000],
  [503, '8', 8000],
])('returns %s backpressure (%s) without starting another write', async (status, header, delay) => {
  center.mockResolvedValueOnce(
    new Response('private diagnostic', {
      status,
      headers: header ? { 'retry-after': header } : {},
    }),
  );
  const result = expect(sendFormspree(order)).rejects.toMatchObject({
    message: '/api/order-notification:' + status,
    retryable: false,
    retryAfterMs: delay,
  });
  await vi.runAllTimersAsync();
  await result;
  expect(browser).toHaveBeenCalledTimes(1);
  expect(center).toHaveBeenCalledTimes(1);
});

it('does not create an order when the owner check is throttled', async () => {
  center.mockResolvedValueOnce(
    new Response('private diagnostic', {
      status: 429,
      headers: { 'Retry-After': '9' },
    }),
  );
  const response = await forward(
    { ...order, syncPayload: { ...order.syncPayload, accountScope: 'customer' } },
    {
      host: 'store.example',
      origin: 'https://store.example',
      cookie: '__Host-lha-session=lha_' + 'z'.repeat(43),
    },
  );
  expect(response.status).toBe(429);
  expect(response.headers.get('retry-after')).toBe('9');
  expect(await response.json()).toEqual({ ok: false, error: 'order_busy', retryable: false });
  expect(center).toHaveBeenCalledTimes(1);
  expect(center.mock.calls[0][0]).toMatch(/\/customer\/session$/);
});

it('retains gateway recovery for a client without the retry header', async () => {
  center
    .mockRejectedValueOnce(new Error('lost'))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json(receipt));
  const pending = forward(order);
  await vi.runAllTimersAsync();
  expect(await (await pending).json()).toMatchObject({ orderNumber: receipt.publicId });
  expect(center).toHaveBeenCalledTimes(3);
});

it('preserves throttling even if the upstream body can no longer be cancelled', async () => {
  const cancel = vi.fn().mockRejectedValue(new Error('Stream already closed'));
  center.mockResolvedValueOnce({ status: 429, headers: new Headers(), body: { cancel } });
  const response = await forward(order);
  expect(cancel).toHaveBeenCalledOnce();
  expect(response.status).toBe(429);
  expect(response.headers.get('retry-after')).toBe('60');
  expect(center).toHaveBeenCalledOnce();
});

it('recovers an unavailable upstream without a retry hint for legacy callers', async () => {
  center
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(receipt));
  const pending = forward(order);
  await vi.runAllTimersAsync();
  expect(await (await pending).json()).toMatchObject({ orderNumber: receipt.publicId });
  expect(center).toHaveBeenCalledTimes(2);
});
