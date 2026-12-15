import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CommerceProvider, useCommerce } from '../src/context/CommerceContext';

const auth = vi.hoisted(() => ({ user: null, profile: vi.fn(), save: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/services/sync/cloudState', () => ({
  fetchProfile: auth.profile,
  updateCommercePreferences: auth.save,
}));

const shop = () => renderHook(useCommerce, { wrapper: CommerceProvider });
const geoCalls = () => fetch.mock.calls.filter(([url]) => url === '/api/geo');

beforeEach(() => {
  localStorage.clear();
  auth.user = null;
  auth.profile.mockReset();
  auth.save.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      if (url === '/api/geo') return Response.json({ country: 'LY' });
      if (url === '/api/commerce-settings') return Response.json({ ok: true, usdToLydRate: 10 });
      throw Error('Unexpected request');
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

// Model a deferred event bridge that has already captured the callback before
// cleanup. Use the real subscriptions and verify that future events detach too.
function queuedDelivery(subscriptions, type) {
  const listeners = subscriptions.mock.calls.filter(([name]) => name === type);
  expect(listeners.length).toBeGreaterThan(0);
  return () => Promise.all(listeners.map(([, receive]) => receive(new Event(type))));
}

it('prevents a deferred reconnect for a previous account from replacing the active sync status', async () => {
  auth.user = { id: 'first' };
  auth.profile
    .mockResolvedValueOnce({ preferred_country: 'LY' })
    .mockResolvedValueOnce({ preferred_country: 'TN' });
  const subscriptions = vi.spyOn(window, 'addEventListener');
  const hook = shop();
  await waitFor(() => expect(hook.result.current.preferenceStatus).toBe('synced'));
  const previousReconnect = queuedDelivery(subscriptions, 'online');
  const previousSignal = auth.profile.mock.calls[0][1];
  auth.user = { id: 'second' };
  hook.rerender();
  await waitFor(() => expect(hook.result.current.countryCode).toBe('TN'));
  expect(previousSignal.aborted).toBe(true);
  // The device lost connectivity again while the tab was in the background.
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(previousReconnect);
  expect(hook.result.current.preferenceStatus).toBe('synced');
  expect(hook.result.current.countryCode).toBe('TN');
  expect(auth.profile.mock.calls.map(([id]) => id)).toEqual(['first', 'second']);
  expect(auth.save).not.toHaveBeenCalled();
  hook.unmount();
  window.dispatchEvent(new Event('online'));
  expect(auth.profile).toHaveBeenCalledTimes(2);
});

it('ignores queued geolocation triggers after a guest session ends', async () => {
  const subscriptions = vi.spyOn(globalThis, 'addEventListener');
  const hook = shop();
  await waitFor(() => expect(hook.result.current.rateStatus).toBe('ready'));
  const keydown = queuedDelivery(subscriptions, 'keydown');
  hook.unmount();
  await act(keydown);
  window.dispatchEvent(new Event('pointerdown'));
  expect(geoCalls()).toHaveLength(0);
  expect(localStorage.getItem('lha-display-currency:guest')).toBeNull();
});

it('coalesces overlapping first interactions and keeps an explicit guest country scoped to the guest', async () => {
  const pending = Promise.withResolvers();
  const transport = fetch.getMockImplementation();
  fetch.mockImplementation((url, options) =>
    url === '/api/geo' ? pending.promise : transport(url, options),
  );
  const subscriptions = vi.spyOn(globalThis, 'addEventListener');
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  const hook = shop();
  await waitFor(() => expect(hook.result.current.rateStatus).toBe('ready'));
  const deferredTouch = queuedDelivery(subscriptions, 'touchstart');
  act(() => window.dispatchEvent(new Event('pointerdown')));
  await act(deferredTouch);
  expect(geoCalls()).toHaveLength(1);
  act(() => hook.result.current.setCountryCode('tn'));
  await act(async () => pending.resolve(Response.json({ country: 'LY' })));
  expect(hook.result.current.countryCode).toBe('TN');
  expect(hook.result.current.currency).toBe('USD');
  expect(localStorage.getItem('lha-checkout-country:guest')).toBe('"TN"');
  const broadcasts = storage.mock.calls.filter(([key]) => key === '__bc__:lha-commerce');
  expect(broadcasts).toHaveLength(1);
  expect(JSON.parse(broadcasts[0][1])).toMatchObject({
    type: 'country',
    scope: 'guest',
    payload: 'TN',
  });
  expect(auth.save).not.toHaveBeenCalled();
});
