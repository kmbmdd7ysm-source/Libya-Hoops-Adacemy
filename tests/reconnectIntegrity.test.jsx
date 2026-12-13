import { beforeEach, afterEach, expect, vi, it } from 'vitest';
import { renderHook, act, waitFor, cleanup } from '@testing-library/react';
import { CommerceProvider, useCommerce } from '../src/context/CommerceContext';
import { validateUsdToLydRate } from '../src/services/commerceSettings';
import {
  enqueueMutation,
  queueRead,
  queueKey,
  replayQueue,
} from '../src/services/sync/offlineQueue';
import { readCartLines } from '../src/utils/cartLines';
import { useReducedMotion } from '../src/hooks/useReducedMotion';

const auth = vi.hoisted(() => ({ user: null, profile: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/services/sync/cloudState', () => ({
  fetchProfile: auth.profile,
  updateCommercePreferences: vi.fn(),
}));
const shop = () => renderHook(useCommerce, { wrapper: CommerceProvider });
const online = () => window.dispatchEvent(new Event('online'));
const rate = (n) => Response.json({ ok: true, usdToLydRate: n });
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('lha-display-currency:guest', '"LYD"');
  auth.user = null;
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async () => rate(10)),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it.each([true, ['9'], '0x10', '7e3', {}])('rejects a non-decimal exchange rate %j', (invalid) => {
  expect(() => validateUsdToLydRate(invalid)).toThrow('invalid_exchange_rate');
});
it('recovers the exchange rate after offline startup without reopening checkout', async () => {
  fetch.mockRejectedValueOnce(new Error('offline'));
  const h = shop();
  await waitFor(() => expect(h.result.current.rateStatus).toBe('fallback'));
  await act(async () => {
    online();
  });
  expect(h.result.current.usdToLydRate).toBe(10);
  expect(h.result.current.rateStatus).toBe('ready');
});
it('cancels stale currency reads and preserves the last confirmed rate across an outage', async () => {
  const slow = Promise.withResolvers();
  fetch
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(rate(11))
    .mockRejectedValueOnce(new Error('network'));
  const h = shop();
  await act(async () => {
    online();
  });
  await act(async () => {
    slow.resolve(rate(8));
  });
  expect(h.result.current.usdToLydRate).toBe(11);
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => {
    online();
  });
  expect(h.result.current.usdToLydRate).toBe(11);
  expect(h.result.current.rateStatus).toBe('fallback');
  h.unmount();
  online();
  expect(fetch).toHaveBeenCalledTimes(3);
});
it('ignores stale currency and delivery preferences after a second refresh', async () => {
  auth.user = { id: 'customer' };
  const slow = Promise.withResolvers();
  auth.profile
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValue({ preferred_currency: 'LYD', preferred_country: 'LY' });
  const h = shop();
  await act(async () => {
    online();
  });
  expect(h.result.current.currency).toBe('LYD');
  await act(async () => slow.resolve({ preferred_currency: 'USD', preferred_country: 'US' }));
  expect(h.result.current.currency).toBe('LYD');
  expect(h.result.current.countryCode).toBe('LY');
  expect(JSON.parse(localStorage.getItem('lha-display-currency:user:customer'))).toBe('LYD');
});
it('revalidates a visible quote without waking a hidden page', async () => {
  const h = shop();
  await waitFor(() => expect(h.result.current.rateStatus).toBe('ready'));
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(fetch).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue('visible');
  fetch.mockResolvedValueOnce(rate(12));
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(h.result.current.usdToLydRate).toBe(12);
});
it('isolates an obsolete offline queue without losing valid pending operations', async () => {
  const user = 'customer';
  localStorage.setItem(queueKey(user), JSON.stringify({ old: true }));
  expect(queueRead(user)).toEqual([]);
  const valid = { id: 'valid', userId: user, attempts: 0, type: 'state' };
  localStorage.setItem(queueKey(user), JSON.stringify([null, false, {}, valid]));
  enqueueMutation(user, { id: 'next', type: 'state' });
  const deliver = vi.fn();
  await replayQueue(user, deliver);
  expect(deliver.mock.calls.map(([op]) => op.id)).toEqual(['valid', 'next']);
  expect(queueRead(user)).toEqual([]);
});
it('prevents obsolete cart amounts from overflowing money arithmetic', () => {
  const line = { key: 'product:a', id: 'a', type: 'product', quantity: 1, price: 20 };
  const saved = [{ ...line, price: 1e25 }, { ...line, quantity: Number.MAX_SAFE_INTEGER }, line];
  expect(readCartLines(saved)).toEqual([line]);
});
it.each(['modern', 'legacy'])('updates reduced motion and releases the %s listener', (mode) => {
  const add = vi.fn(),
    remove = vi.fn();
  const list =
    mode === 'legacy'
      ? { addListener: add, removeListener: remove }
      : { addEventListener: add, removeEventListener: remove };
  vi.stubGlobal('matchMedia', () => ({ matches: false, ...list }));
  const h = renderHook(useReducedMotion);
  expect(h.result.current).toBe(false);
  const handler = add.mock.calls[0].at(-1);
  act(() => handler({ matches: true }));
  expect(h.result.current).toBe(true);
  h.unmount();
  expect(remove.mock.calls[0].at(-1)).toBe(handler);
});
it('finishes a stalled quote and ignores its reply if the transport does not cancel', async () => {
  vi.useFakeTimers();
  const slow = Promise.withResolvers();
  fetch.mockReturnValueOnce(slow.promise);
  try {
    const h = shop();
    await act(async () => vi.advanceTimersByTimeAsync(8000));
    expect(h.result.current.rateStatus).toBe('fallback');
    await act(async () => {
      slow.resolve(rate(14));
    });
    expect(h.result.current.usdToLydRate).toBe(9);
    await act(async () => {
      online();
    });
    expect(h.result.current.usdToLydRate).toBe(10);
  } finally {
    vi.useRealTimers();
  }
});
