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

it('rejects stale preference broadcasts, resamples on visibility and isolates old setters', async () => {
  const hook = shop();
  const send = (type, payload, version) =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:lha-commerce',
        newValue: JSON.stringify({
          messageId: crypto.randomUUID(),
          originTabId: 'other',
          scope: 'guest',
          type,
          payload,
          version,
        }),
      }),
    );
  await act(async () => {
    send('currency', 'bad', 999);
    send('country', 'XXYY', 999);
    send('country', 'TN', 300);
    send('country', 'LY', 200);
    send('currency', 'LYD', 500);
    send('currency', 'USD', 100);
  });
  expect(hook.result.current).toMatchObject({ countryCode: 'TN', currency: 'LYD' });
  localStorage.setItem('lha-commerce-version-country:guest', '600');
  localStorage.setItem('lha-commerce-version-currency:guest', '610');
  localStorage.setItem('lha-display-currency:guest', '"USD"');
  act(() => send('currency', 'LYD', 550));
  localStorage.setItem('lha-checkout-country:guest', '"EG"');
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(hook.result.current.countryCode).toBe('EG');
  expect(hook.result.current.currency).toBe('USD');
  const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  act(() => hook.result.current.setCurrency('LYD'));
  expect(hook.result.current.currency).toBe('LYD');
  quota.mockRestore();
  const old = hook.result.current;
  auth.user = { id: 'alice' };
  auth.profile.mockResolvedValue({ preferred_currency: 'USD', preferred_country: 'LY' });
  hook.rerender();
  await waitFor(() => expect(hook.result.current.preferenceStatus).toBe('synced'));
  act(() => {
    old.setCurrency('LYD');
    old.setCountryCode('TN');
  });
  expect(hook.result.current).toMatchObject({ countryCode: 'LY', currency: 'USD' });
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

it.each(['LY', 'gb', 'TN'])(
  'resolves %s without mixing detected shipping with saved display currency',
  async (code) => {
    localStorage.setItem('lha-display-currency:guest', '"USD"');
    const pending = Promise.withResolvers();
    const transport = fetch.getMockImplementation();
    fetch.mockImplementation((url, options) =>
      url === '/api/geo' ? pending.promise : transport(url, options),
    );
    const hook = shop();
    act(() => window.dispatchEvent(new Event('pointerdown')));
    expect(hook.result.current.countryCode).toBe('');
    await act(async () => pending.resolve(Response.json({ country: code })));
    expect(hook.result.current).toMatchObject({
      countryCode: code.toUpperCase(),
      detectedCountry: code.toUpperCase(),
      preferredCountry: '',
      currency: 'USD',
    });
    expect(localStorage.getItem('lha-checkout-country:guest')).toBeNull();
    act(() => hook.result.current.setCurrency('LYD'));
    expect(hook.result.current.countryCode).toBe(code.toUpperCase());
    const manual = code === 'LY' ? 'DE' : 'LY';
    act(() => hook.result.current.setCountryCode(manual));
    expect(hook.result.current).toMatchObject({
      countryCode: manual,
      preferredCountry: manual,
      currency: 'LYD',
    });
    act(() => hook.result.current.setCountryCode('ZZZ'));
    expect(hook.result.current.countryCode).toBe(manual);
    hook.unmount();
    const restored = shop();
    await act(async () => window.dispatchEvent(new Event('keydown')));
    expect(restored.result.current.countryCode).toBe(manual);
    expect(geoCalls()).toHaveLength(1);
  },
);

it.each([null, {}, { country: 'XX' }, { country: 'LY', status: 503 }])(
  'never charges shipping from the old unversioned Libya estimate on bad geo %j',
  async (geo) => {
    localStorage.setItem('lha-checkout-country:guest', '"LY"');
    localStorage.setItem('lha-display-currency:guest', '"LYD"');
    const transport = fetch.getMockImplementation();
    fetch.mockImplementation((url, options) =>
      url === '/api/geo'
        ? geo
          ? Response.json(geo, { status: geo.status || 200 })
          : Promise.reject(new TypeError('offline'))
        : transport(url, options),
    );
    const hook = shop();
    await act(async () => window.dispatchEvent(new Event('pointerdown')));
    expect(hook.result.current).toMatchObject({
      currency: 'LYD',
      countryCode: '',
      preferredCountry: '',
    });
    expect(geoCalls()).toHaveLength(1);
  },
);

it('bounds a stalled estimate and ignores its eventual reply', async () => {
  vi.useFakeTimers();
  try {
    const pending = Promise.withResolvers();
    const transport = fetch.getMockImplementation();
    fetch.mockImplementation((url, options) =>
      url === '/api/geo' ? pending.promise : transport(url, options),
    );
    const hook = shop();
    act(() => window.dispatchEvent(new Event('pointerdown')));
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(geoCalls()[0][1].signal.aborted).toBe(true);
    await act(async () => pending.resolve(Response.json({ country: 'LY' })));
    expect(hook.result.current.countryCode).toBe('');
  } finally {
    vi.useRealTimers();
  }
});
