import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import settings from '../api/commerce-settings';
import inventory from '../api/center-vision-inventory';
import { stockOf, useCatalogInventory } from '../src/hooks/useCatalogInventory';
import { usePaymentMethods } from '../src/utils/payments';
import { retryAfterMs } from '../src/utils/retryAfter';

const now = Date.UTC(2030, 0, 1);
const busy = (status = 503, seconds = '2') =>
  new Response('internal diagnostics', { status, headers: { 'Retry-After': seconds } });
const methods = () => Response.json({ methods: ['libyan_card'] });
const stock = (available) =>
  Response.json({ authority: 'center-vision', variants: [{ sku: 'A', available }] });
const advance = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const signal = (name) => act(async () => window.dispatchEvent(new Event(name)));
const visible = () => act(async () => document.dispatchEvent(new Event('visibilitychange')));
const transport = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal('fetch', transport.mockReset());
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('bounds valid retry delays and refuses ambiguous dates, signs and fractions', () => {
  for (const invalid of [null, undefined, 5, '', '1.5', '-5', '1e5', '2028-12-31', '12, 15']) {
    expect(retryAfterMs(invalid, now)).toBeNull();
  }
  expect(retryAfterMs(' 012 ', now)).toBe(12_000);
  expect(retryAfterMs('0', now)).toBe(1000);
  expect(retryAfterMs('9'.repeat(400), now)).toBe(3_600_000);
  expect(retryAfterMs(new Date(now - 2000).toUTCString(), now)).toBe(1000);
  expect(retryAfterMs(new Date(now + 8000).toUTCString(), now)).toBe(8000);
});

async function read(view, handler = settings) {
  const headers = {};
  return handler(
    { method: 'GET', query: { view }, headers: { cookie: 'fixture=private' } },
    {
      setHeader(name, value) {
        headers[name] = value;
      },
      status(code) {
        return { json: (body) => ({ code, headers, body }) };
      },
    },
  );
}

it('handles a broken error stream without disclosing data or retaining a failed snapshot', async () => {
  const error = busy(500);
  vi.spyOn(error.body, 'cancel').mockRejectedValue(new Error('stream closed'));
  transport
    .mockResolvedValueOnce(error)
    .mockResolvedValueOnce(new Response('{'))
    .mockResolvedValueOnce(stock(1));
  expect(await read(undefined, inventory)).toMatchObject({
    code: 503,
    body: { ok: false, error: 'inventory_unavailable' },
  });
  expect(await read(undefined, inventory)).toMatchObject({
    code: 502,
    body: { ok: false, error: 'invalid_inventory_response' },
  });
  expect(await read(undefined, inventory)).toMatchObject({
    code: 200,
    body: { ok: true, variants: [{ sku: 'A', available: 1 }] },
  });
});

it('shares a 503 pause across payment and rate reads but keeps training independent', async () => {
  const unavailable = busy();
  const cancel = vi.spyOn(unavailable.body, 'cancel');
  transport
    .mockResolvedValueOnce(unavailable)
    .mockResolvedValueOnce(Response.json({ offers: [] }))
    .mockResolvedValueOnce(
      Response.json({
        currency: 'USD',
        shippingCountry: 'LY',
        usdToLydRate: 12,
        shippingLyd: 20,
        freeShippingThresholdUsd: 70,
      }),
    );
  const result = await read('payment-methods');
  expect(result).toEqual({
    code: 503,
    headers: { 'Retry-After': '2', 'Cache-Control': 'no-store' },
    body: { ok: false, error: 'commerce_settings_unavailable' },
  });
  expect(cancel).toHaveBeenCalledOnce();
  await advance(1000);
  expect((await read()).headers['Retry-After']).toBe('1');
  expect((await read('training-offers')).body).toEqual({ offers: [] });
  expect(transport).toHaveBeenCalledTimes(2);
  await advance(1000);
  expect((await read()).body).toEqual({ ok: true, usdToLydRate: 12 });
  for (const [, options] of transport.mock.calls) {
    expect(options).toMatchObject({ credentials: 'omit', cache: 'no-store', redirect: 'error' });
    expect(new Headers(options.headers).has('cookie')).toBe(false);
  }
});

it('withdraws payment availability during a pause and recovers once without an event storm', async () => {
  transport
    .mockResolvedValueOnce(methods())
    .mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(methods());
  const { result } = renderHook(usePaymentMethods);
  await advance();
  expect(result.current).toEqual(['libyan_card']);
  await signal('online');
  expect(result.current).toEqual([]);
  await advance(2499);
  await visible();
  await signal('online');
  expect(transport).toHaveBeenCalledTimes(2);
  await advance(1);
  expect(result.current).toEqual(['libyan_card']);
  await advance(120_000);
  expect(transport).toHaveBeenCalledTimes(3);
  expect(transport.mock.lastCall[1]).toMatchObject({
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
});

it('allows one retry on missing Retry-After for 429 and stops when still busy', async () => {
  transport
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(busy(429));
  const { result } = renderHook(usePaymentMethods);
  await advance(60_499);
  expect(transport).toHaveBeenCalledTimes(1);
  await advance(1);
  await signal('online');
  await advance(120_000);
  expect(result.current).toEqual([]);
  expect(transport).toHaveBeenCalledTimes(2);
  transport.mockResolvedValueOnce(methods());
  await visible();
  expect(result.current).toEqual(['libyan_card']);
});

it('does not schedule retries for malformed 503 hints, superseded replies or unmounted settings', async () => {
  const late = Promise.withResolvers();
  transport
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(busy(503, '-1'))
    .mockResolvedValueOnce(busy());
  const { unmount } = renderHook(usePaymentMethods);
  await signal('online');
  await act(async () => late.resolve(busy()));
  await advance(70_000);
  expect(transport).toHaveBeenCalledTimes(2);
  await visible();
  unmount();
  await advance(5000);
  expect(transport).toHaveBeenCalledTimes(3);
});

it('does not fetch while offline or hidden when a recovery timer expires', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  transport
    .mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(methods());
  const { result } = renderHook(usePaymentMethods);
  await advance();
  await signal('offline');
  await advance(3000);
  expect(transport).toHaveBeenCalledTimes(1);
  await signal('online');
  visibility.mockReturnValue('hidden');
  await advance(3000);
  expect(transport).toHaveBeenCalledTimes(2);
  visibility.mockReturnValue('visible');
  await visible();
  expect(result.current).toEqual(['libyan_card']);
});

it('shares stock recovery, retains verified zeroes and cancels rechecks after the last listener', async () => {
  transport
    .mockResolvedValueOnce(stock(0))
    .mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(stock(8))
    .mockResolvedValueOnce(busy());
  const first = renderHook(useCatalogInventory);
  const second = renderHook(useCatalogInventory);
  await advance();
  await signal('online');
  await visible();
  first.unmount();
  await advance(2499);
  expect(second.result.current).toEqual({ A: 0 });
  expect(transport).toHaveBeenCalledTimes(2);
  await advance(1);
  expect(second.result.current).toEqual({ A: 8 });
  expect(transport.mock.lastCall[1]).toMatchObject({
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  await signal('online');
  second.unmount();
  await advance(240_000);
  expect(transport).toHaveBeenCalledTimes(4);
});

it('ignores late offline stock and does not let polling supersede an active request', async () => {
  const late = Promise.withResolvers();
  const pending = Promise.withResolvers();
  transport
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(stock(1))
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(stock(3));
  const { result } = renderHook(useCatalogInventory);
  await signal('offline');
  await act(async () => late.resolve(busy()));
  await advance(120_000);
  expect(transport).toHaveBeenCalledTimes(1);
  await signal('online');
  expect(result.current).toEqual({ A: 1 });
  await advance(119_999);
  await visible();
  await advance(1);
  expect(transport).toHaveBeenCalledTimes(3);
  await act(async () => pending.resolve(stock(2)));
  expect(result.current).toEqual({ A: 2 });
  await advance(120_000);
  expect(result.current).toEqual({ A: 3 });
});

it('never treats inherited keys as real inventory', () => {
  expect(stockOf({ sku: 'constructor' }, {})).toBe(0);
  expect(stockOf({ sku: '__proto__' }, {})).toBe(0);
  expect(stockOf({ sku: 'A' }, { A: undefined })).toBe(0);
  expect(stockOf({ sku: 'A' }, { A: 8 })).toBe(8);
  expect(stockOf({ stock: 2 }, null)).toBe(2);
  expect(stockOf({}, null)).toBe(0);
});

it('cannot roll back verified state when superseded stock and payment bodies finish late', async () => {
  const staleStock = Promise.withResolvers();
  const stalePayment = Promise.withResolvers();
  const staleError = Promise.withResolvers();
  transport
    .mockResolvedValueOnce({ ok: true, json: () => staleStock.promise })
    .mockResolvedValueOnce({ ok: true, json: () => stalePayment.promise })
    .mockResolvedValueOnce(stock(2))
    .mockReturnValueOnce(staleError.promise)
    .mockResolvedValueOnce(stock(3))
    .mockResolvedValueOnce(methods());
  const stockHook = renderHook(useCatalogInventory);
  const paymentHook = renderHook(usePaymentMethods);
  await advance();
  await visible();
  await visible();
  await act(async () => {
    staleStock.resolve(await stock(8).json());
    stalePayment.resolve({ methods: [] });
    staleError.reject(new Error('obsolete'));
  });
  expect(stockHook.result.current).toEqual({ A: 3 });
  expect(paymentHook.result.current).toEqual(['libyan_card']);
});
