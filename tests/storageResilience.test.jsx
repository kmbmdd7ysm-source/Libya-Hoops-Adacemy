import { webcrypto } from 'node:crypto';
import { renderToString } from 'react-dom/server';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkoutAttempt } from '../src/services/checkoutSession';
import { cartKey } from '../src/context/CartContext';
import { useCatalogInventory } from '../src/hooks/useCatalogInventory';
import { CommerceProvider, useCommerce } from '../src/context/CommerceContext';
import { CookieProvider, useCookies } from '../src/context/CookieContext';
const fx = vi.hoisted(() => ({ user: null, update: vi.fn(), rate: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: fx.user }) }));
vi.mock('../src/services/sync/cloudState', () => ({
  fetchProfile: async () => ({}),
  updateCommercePreferences: fx.update,
}));
vi.mock('../src/services/commerceSettings', () => ({ fetchUsdToLydRate: fx.rate }));
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  fx.user = null;
  fx.rate.mockResolvedValue(9);
  fx.update.mockReset();
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it.each(['onerror', 'onblocked', 'timeout', 'abort'])(
  'reuses the checkout key if local storage fails with %s',
  async (mode) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const close = vi.fn();
    const tx = { objectStore: () => ({ get: () => ({}) }) };
    const opening = {
      result: {
        close,
        transaction: () => {
          queueMicrotask(() => tx.onabort());
          return tx;
        },
      },
    };
    let opened;
    vi.stubGlobal('indexedDB', {
      open: () => {
        opened.resolve();
        if (mode !== 'timeout')
          queueMicrotask(() => opening[mode === 'abort' ? 'onsuccess' : mode]());
        return opening;
      },
    });
    const request = { sku: 'test', quantity: 1 };
    const attempt = async () => {
      opened = Promise.withResolvers();
      const result = checkoutAttempt(request, null);
      if (mode === 'timeout') {
        await opened.promise;
        await vi.advanceTimersByTimeAsync(4001);
      }
      const receipt = await result;
      if (mode === 'timeout' || mode === 'onblocked') opening.onsuccess();
      delete opening.onsuccess;
      return receipt;
    };
    const first = await attempt();
    expect((await attempt()).id).toBe(first.id);
    if (mode !== 'onerror') expect(close).toHaveBeenCalledTimes(2);
  },
);
it('avoids inventory requests during server rendering and disabled subscriptions', () => {
  function Catalog() {
    return useCatalogInventory() === null ? 'unavailable' : 'ready';
  }
  expect(renderToString(<Catalog />)).toBe('unavailable');
  const { unmount } = renderHook(() => useCatalogInventory(false));
  unmount();
  expect(fetch).not.toHaveBeenCalled();
  expect(cartKey('product', 'shirt', 'XL')).toBe('product:shirt:XL');
});
it('aborts a stalled inventory read without inventing a quantity', async () => {
  vi.useFakeTimers();
  let signal;
  fetch.mockImplementationOnce(
    (_, options) =>
      new Promise((resolve, reject) => {
        signal = options.signal;
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  );
  const { result } = renderHook(() => useCatalogInventory());
  await act(async () => vi.advanceTimersByTimeAsync(15001));
  expect(signal.aborted).toBe(true);
  expect(result.current).toBeNull();
});
it('can close cookie settings without granting analytics', () => {
  const { result: r } = renderHook(useCookies, { wrapper: CookieProvider });
  act(() => r.current.openPreferences());
  expect(r.current.preferencesOpen).toBe(true);
  act(() => r.current.closePreferences());
  expect(r.current.preferencesOpen).toBe(false);
  expect(r.current.analyticsAllowed).toBe(false);
});
it('renders neither a false zero conversion nor a new country on a failed geo request', async () => {
  fx.rate.mockResolvedValueOnce(null);
  localStorage.setItem('lha-display-currency:guest', '"LYD"');
  const { result: r, unmount } = renderHook(useCommerce, { wrapper: CommerceProvider });
  await waitFor(() => expect(r.current.usdToLydRate).toBeNull());
  expect(r.current.convert(10)).toBeNull();
  expect(r.current.format(10, 'ar')).toBe('السعر غير متاح');
  expect(r.current.format(10, 'en')).toBe('Price unavailable');
  unmount();
  localStorage.clear();
  const next = renderHook(useCommerce, { wrapper: CommerceProvider }).result;
  const before = next.current.countryCode;
  await act(async () => window.dispatchEvent(new Event('pointerdown')));
  expect(fetch).toHaveBeenCalled();
  expect(next.current.countryCode).toBe(before);
});
it('keeps a local preference when delayed cloud persistence fails', async () => {
  fx.user = { id: 'fixture' };
  fx.update.mockRejectedValue(new Error('offline'));
  const { result: r } = renderHook(useCommerce, { wrapper: CommerceProvider });
  await waitFor(() => expect(r.current.preferenceStatus).toBe('synced'));
  act(() => r.current.setCurrency('USD'));
  await waitFor(() => expect(fx.update).toHaveBeenCalled(), { timeout: 2500 });
  expect(r.current.currency).toBe('USD');
  expect(r.current.preferenceStatus).toBe('error');
});
