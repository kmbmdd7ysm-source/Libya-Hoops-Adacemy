import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  createPreferenceSync,
  discardPreferenceEdits,
} from '../src/services/sync/commercePreferenceSync';
import { updateCommercePreferences } from '../src/services/sync/cloudState';
import {
  readPendingCommercePreference,
  writePendingCommercePreference,
} from '../src/services/commercePreferences';
import { createCheckoutSession, usePaymentMethods } from '../src/utils/payments';

vi.mock('../src/services/sync/cloudState', () => ({ updateCommercePreferences: vi.fn() }));
const receipt = (patch) => ({
  preferred_currency: patch.preferredCurrency,
  preferred_country: patch.preferredCountry,
});
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  localStorage.clear();
  updateCommercePreferences.mockReset().mockImplementation(async (_, patch) => receipt(patch));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('falls back on denied lock acquisition but never repeats a started save which failed', async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(Error('denied'))
    .mockImplementation(async (_key, _options, callback) => callback());
  vi.stubGlobal('navigator', { onLine: true, locks: { request } });
  const sync = createPreferenceSync('denied-guest', vi.fn());
  sync.stage({ preferredCurrency: 'LYD' });
  await sync.sync();
  expect(sync.pending()).toEqual({});
  sync.stage({ preferredCountry: 'TN' });
  updateCommercePreferences.mockRejectedValueOnce(Error('down'));
  await expect(sync.sync()).rejects.toThrow('down');
  expect(updateCommercePreferences).toHaveBeenCalledTimes(2);
  expect(sync.pending()).toEqual({ preferredCountry: 'TN' });
  discardPreferenceEdits('denied-guest');
});

it('does not replay a denied preference lock when the owner already changed', async () => {
  const wait = Promise.withResolvers();
  vi.stubGlobal('navigator', { onLine: true, locks: { request: () => wait.promise } });
  const sync = createPreferenceSync('closed-before-lock', vi.fn());
  sync.stage({ preferredCurrency: 'USD' });
  const work = sync.sync();
  sync.close();
  wait.reject(Error('closed'));
  await work;
  expect(updateCommercePreferences).not.toHaveBeenCalled();
});

it('drains a newer choice submitted in the gap between save completion and lock release', async () => {
  const release = Promise.withResolvers();
  const completed = Promise.withResolvers();
  const request = vi.fn(async (_name, _opts, run) => {
    await run();
    completed.resolve();
    await release.promise;
  });
  vi.stubGlobal('navigator', { onLine: true, locks: { request } });
  const sync = createPreferenceSync('while-releasing', vi.fn());
  sync.stage({ preferredCountry: 'LY' });
  const work = sync.sync();
  await completed.promise;
  sync.stage({ preferredCountry: 'TN' });
  expect(sync.sync()).toBe(work);
  release.resolve();
  await work;
  expect(updateCommercePreferences).toHaveBeenCalledTimes(2);
  expect(updateCommercePreferences.mock.lastCall[1]).toEqual({ preferredCountry: 'TN' });
  expect(sync.pending()).toEqual({});
});

it('replays both fields across closing the account before the debounce, including the previous storage format', async () => {
  writePendingCommercePreference('legacy', { preferredCountry: 'LY' });
  const first = createPreferenceSync('legacy', vi.fn());
  first.stage({ preferredCurrency: 'LYD' });
  first.close();
  const second = createPreferenceSync('legacy', vi.fn());
  expect(readPendingCommercePreference('legacy')).toBeNull();
  expect(second.pending()).toEqual({ preferredCountry: 'LY', preferredCurrency: 'LYD' });
  await second.sync();
  expect(updateCommercePreferences).toHaveBeenCalledTimes(1);
  expect(second.pending()).toEqual({});
  second.close();
});
it('saves the latest value in a second pass if another edit arrives during a slow central save', async () => {
  const slow = deferred();
  updateCommercePreferences.mockImplementationOnce(() => slow.promise);
  const sync = createPreferenceSync('racing', vi.fn());
  sync.stage({ preferredCountry: 'US' });
  const run = sync.sync();
  sync.stage({ preferredCurrency: 'LYD', preferredCountry: 'LY' });
  slow.resolve({ preferred_country: 'US' });
  await run;
  expect(updateCommercePreferences.mock.calls.map(([, patch]) => patch)).toEqual([
    { preferredCountry: 'US' },
    { preferredCountry: 'LY', preferredCurrency: 'LYD' },
  ]);
  expect(sync.pending()).toEqual({});
  sync.close();
});
it('retains an unconfirmed field and a blocked-storage edit until the center returns the correct saved value', async () => {
  const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('unavailable');
  });
  updateCommercePreferences.mockResolvedValueOnce({ preferred_currency: 'USD' });
  const sync = createPreferenceSync('quota', vi.fn());
  sync.stage({ preferredCurrency: 'LYD' });
  await expect(sync.sync()).rejects.toThrow('not confirmed');
  expect(sync.pending()).toEqual({ preferredCurrency: 'LYD' });
  quota.mockRestore();
  await sync.sync();
  expect(sync.pending()).toEqual({});
  sync.close();
});
it('keeps outstanding preferences with their owner when an earlier account response arrives late', async () => {
  const slow = deferred();
  updateCommercePreferences.mockImplementationOnce(() => slow.promise);
  const old = createPreferenceSync('old', vi.fn());
  old.stage({ preferredCountry: 'US' });
  const saving = old.sync();
  old.close();
  const next = createPreferenceSync('next', vi.fn());
  expect(next.pending()).toEqual({});
  next.stage({ preferredCurrency: 'USD' });
  await next.sync();
  slow.resolve({ preferred_country: 'US' });
  await saving;
  expect(old.pending()).toEqual({ preferredCountry: 'US' });
  expect(next.pending()).toEqual({});
  expect(updateCommercePreferences.mock.calls[0][2].aborted).toBe(true);
  next.close();
});
it('revalidates payment methods after reconnection and ignores a superseded reply', async () => {
  const stale = deferred();
  const fetch = vi
    .fn()
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(Response.json({ methods: ['libyan_card'] }));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => usePaymentMethods());
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(result.current).toEqual(['libyan_card']));
  await act(async () => stale.resolve(Response.json({ methods: [] })));
  expect(result.current).toEqual(['libyan_card']);
  act(() => window.dispatchEvent(new Event('offline')));
  expect(result.current).toEqual([]);
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
});
it('withdraws stale payment availability when a refreshed setting exceeds its deadline', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ methods: ['libyan_card'] }))
      .mockReturnValueOnce(new Promise(() => {})),
  );
  const { result } = renderHook(() => usePaymentMethods());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(result.current).toEqual(['libyan_card']);
  act(() => window.dispatchEvent(new Event('online')));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10001);
  });
  expect(result.current).toEqual([]);
});
it.each([
  '/checkout',
  'http://checkout.example.invalid/pay',
  'https://checkout.example.invalid/pay',
])('validates a payment destination before forwarding the browser (%s)', async (url) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ok: true, url })));
  if (url.startsWith('https://'))
    await expect(createCheckoutSession({}, ['libyan_card'])).resolves.toEqual({ url });
  else
    await expect(createCheckoutSession({}, ['libyan_card'])).rejects.toMatchObject({
      code: 'session_failed',
    });
});

it('keeps a pending country during offline, lock and retry transitions', async () => {
  const status = vi.fn();
  const client = createPreferenceSync('reconnect-final', status);
  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  client.stage({ preferredCountry: 'LY' });
  await client.sync();
  expect(status).toHaveBeenLastCalledWith('offline');
  expect(updateCommercePreferences).not.toHaveBeenCalled();
  connection.mockReturnValue(true);
  updateCommercePreferences.mockImplementationOnce(async () => {
    connection.mockReturnValue(false);
    throw Error('connection lost');
  });
  await expect(client.sync()).rejects.toThrow();
  expect(status).toHaveBeenLastCalledWith('offline');
  expect(client.pending()).toEqual({ preferredCountry: 'LY' });
  connection.mockReturnValue(true);
  await client.sync();
  expect(client.pending()).toEqual({});
  client.close();
  client.stage({ preferredCountry: 'US' });
  await client.sync();
  expect(client.pending()).toEqual({});
  connection.mockRestore();
});
