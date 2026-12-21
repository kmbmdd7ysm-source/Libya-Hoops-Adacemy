import { renderToStaticMarkup } from 'react-dom/server';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  inventoryState,
  stockOf,
  useCatalogInventory,
  useInventoryPending,
} from '../src/hooks/useCatalogInventory';

afterEach(() => vi.unstubAllGlobals());

it('reports an outstanding stock check independently of an unconfirmed or confirmed empty response', async () => {
  const slow = Promise.withResolvers();
  const fetch = vi
    .fn()
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(
      Response.json({ authority: 'center-vision', variants: [{ sku: 'LHA-TEST', available: 0 }] }),
    );
  vi.stubGlobal('fetch', fetch);
  const { result, unmount } = renderHook(() => ({
    stock: useCatalogInventory(),
    pending: useInventoryPending(),
  }));
  expect(result.current.pending).toBe(true);
  expect(inventoryState(result.current.stock)).toBe('unknown');
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => slow.reject(new TypeError('offline')));
  await waitFor(() => expect(result.current.pending).toBe(false));
  expect(inventoryState(result.current.stock)).toBe('unknown');
  await act(async () => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(inventoryState(result.current.stock)).toBe('fresh'));
  expect(result.current.pending).toBe(false);
  expect(stockOf({ sku: 'LHA-TEST', stock: 3 }, result.current.stock)).toBe(0);
  expect(fetch).toHaveBeenCalledTimes(2);
  unmount();
});

it('prerenders unknown stock as pending without reading inventory or promising availability', () => {
  vi.stubGlobal('fetch', vi.fn());
  function Stock() {
    const inventory = useCatalogInventory();
    const pending = useInventoryPending();
    return pending && !inventory ? 'Checking stock' : 'Resolved';
  }
  expect(renderToStaticMarkup(<Stock />)).toBe('Checking stock');
  expect(fetch).not.toHaveBeenCalled();
});
