import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CommerceProvider, isCheckoutRoute, useCommerce } from '../src/context/CommerceContext';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const shop = () => renderHook(useCommerce, { wrapper: CommerceProvider });
const advance = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const signal = (name) => act(async () => window.dispatchEvent(new Event(name)));
const visible = () => act(async () => document.dispatchEvent(new Event('visibilitychange')));
const rate = (usdToLydRate) => Response.json({ ok: true, usdToLydRate });
const busy = (status = 503, seconds = '2') =>
  new Response(null, { status, headers: { 'Retry-After': seconds } });
const transport = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', transport.mockReset());
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});

it('recovers a throttled startup rate once at the deadline without interaction', async () => {
  transport.mockResolvedValueOnce(busy()).mockResolvedValueOnce(rate(11));
  const { result } = shop();
  await advance(2499);
  expect(result.current).toMatchObject({ rateStatus: 'fallback', usdToLydRate: 9 });
  expect(transport).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(result.current).toMatchObject({ rateStatus: 'ready', usdToLydRate: 11 });
  await advance(120_000);
  expect(transport).toHaveBeenCalledTimes(2);
});

it('applies the same checkout route boundary to the rate and geo readers', () => {
  expect(isCheckoutRoute(undefined)).toBe(false);
  expect(isCheckoutRoute('/checkout-other')).toBe(false);
  expect(isCheckoutRoute('/checkout')).toBe(true);
  expect(isCheckoutRoute('/checkout/success')).toBe(true);
});

it('ignores a queued timeout from the rate request superseded by a visibility refresh', async () => {
  const first = Promise.withResolvers();
  const next = Promise.withResolvers();
  const timers = vi.spyOn(globalThis, 'setTimeout');
  transport.mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise);
  const { result } = shop();
  const firstTimeout = timers.mock.calls.find(([, delay]) => delay === 8000)[0];
  timers.mockRestore();
  await visible();
  act(() => firstTimeout());
  expect(transport.mock.lastCall[1].signal.aborted).toBe(false);
  await act(async () => {
    first.resolve(rate(7));
    next.resolve(rate(12));
  });
  expect(result.current).toMatchObject({ rateStatus: 'ready', usdToLydRate: 12 });
});

it('honors a rate cooldown through reconnects and display currency changes', async () => {
  transport
    .mockResolvedValueOnce(rate(11))
    .mockResolvedValueOnce(busy(429))
    .mockResolvedValueOnce(rate(12));
  const { result } = shop();
  await advance();
  await visible();
  await advance(1000);
  await signal('online');
  await visible();
  await act(async () => result.current.setCurrency('LYD'));
  expect(result.current).toMatchObject({ rateStatus: 'fallback', usdToLydRate: 11 });
  expect(transport).toHaveBeenCalledTimes(2);
  await advance(1500);
  expect(transport).toHaveBeenCalledTimes(3);
  expect(result.current).toMatchObject({ rateStatus: 'ready', usdToLydRate: 12 });
});

it('does not chain a second 429 retry or ignore its pause for a manual refresh', async () => {
  transport
    .mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(rate(11));
  const { result } = shop();
  await advance(2500);
  await signal('online');
  await advance(120_000);
  expect(transport).toHaveBeenCalledTimes(2);
  expect(result.current.rateStatus).toBe('fallback');
  await visible();
  expect(result.current.usdToLydRate).toBe(11);
});

it('cancels offline reads and ignores a late rate before reconnecting', async () => {
  const pending = Promise.withResolvers();
  transport
    .mockResolvedValueOnce(rate(11))
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(rate(12));
  const { result } = shop();
  await advance();
  await visible();
  const signalBeforeOffline = transport.mock.lastCall[1].signal;
  await signal('offline');
  await act(async () => pending.resolve(rate(13)));
  expect(signalBeforeOffline.aborted).toBe(true);
  expect(result.current).toMatchObject({ rateStatus: 'fallback', usdToLydRate: 11 });
  await visible();
  expect(transport).toHaveBeenCalledTimes(2);
  await signal('online');
  expect(result.current.usdToLydRate).toBe(12);
});

it('never defers the latest rate based on a superseded busy reply', async () => {
  const late = Promise.withResolvers();
  transport
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(rate(10))
    .mockResolvedValueOnce(rate(11));
  const { result } = shop();
  await visible();
  await act(async () => late.resolve(busy()));
  await visible();
  expect(result.current.usdToLydRate).toBe(11);
  await advance(3000);
  expect(transport).toHaveBeenCalledTimes(3);
});

it('does not retry a malformed 503 deadline or a timed out rate', async () => {
  const late = Promise.withResolvers();
  transport.mockResolvedValueOnce(busy(503, 'bad')).mockReturnValueOnce(late.promise);
  const { result } = shop();
  await advance(60_000);
  expect(transport).toHaveBeenCalledTimes(1);
  await visible();
  await advance(8000);
  await act(async () => late.resolve(busy()));
  await advance(60_000);
  expect(transport).toHaveBeenCalledTimes(2);
  expect(result.current).toMatchObject({ rateStatus: 'fallback', usdToLydRate: 9 });
});

it('does not retry while hidden or offline, and releases a pending timer after unmount', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  transport
    .mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(busy());
  const { unmount } = shop();
  await advance();
  visibility.mockReturnValue('hidden');
  await advance(3000);
  expect(transport).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue('visible');
  await visible();
  await signal('offline');
  await advance(3000);
  expect(transport).toHaveBeenCalledTimes(2);
  await signal('online');
  expect(transport).toHaveBeenCalledTimes(3);
  unmount();
  await advance(3000);
  expect(transport).toHaveBeenCalledTimes(3);
});

it.each(['hidden', 'offline'])(
  'waits for a visible connected window on a %s startup',
  async (cause) => {
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue(cause === 'hidden' ? 'hidden' : 'visible');
    const connectivity = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(cause !== 'offline');
    transport.mockResolvedValueOnce(rate(12));
    const { result } = shop();
    await advance();
    expect(transport).not.toHaveBeenCalled();
    expect(result.current.rateStatus).toBe('fallback');
    if (cause === 'hidden') {
      visibility.mockReturnValue('visible');
      await visible();
    } else {
      connectivity.mockReturnValue(true);
      await signal('online');
    }
    expect(result.current).toMatchObject({ rateStatus: 'ready', usdToLydRate: 12 });
    expect(transport).toHaveBeenCalledTimes(1);
  },
);

it('keeps one rate reader through a currency change and refreshes on reconnect', async () => {
  const events = vi.spyOn(window, 'addEventListener');
  transport
    .mockResolvedValueOnce(rate(10))
    .mockResolvedValueOnce(rate(11))
    .mockResolvedValueOnce(rate(12));
  const { result, unmount } = shop();
  await advance();
  const oldReaders = events.mock.calls.filter(([name]) => name === 'online');
  expect(oldReaders.length).toBeGreaterThan(0);
  await act(async () => result.current.setCurrency('LYD'));
  expect(transport).toHaveBeenCalledTimes(1);
  await signal('online');
  expect(transport).toHaveBeenCalledTimes(2);
  expect(result.current.usdToLydRate).toBe(11);

  unmount();
  await act(async () => {
    for (const [, read] of oldReaders) read(new Event('online'));
  });
  expect(transport).toHaveBeenCalledTimes(2);
});
