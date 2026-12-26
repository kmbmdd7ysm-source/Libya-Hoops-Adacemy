import { act, renderHook } from '@testing-library/react';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CartProvider, useCart } from '../src/context/CartContext';
import { mergeCart } from '../src/services/sync/protocol';
import { writeScoped } from '../src/services/sync/storage';
const auth = vi.hoisted(() => ({ user: null, loading: false }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
const line = {
  type: 'product',
  key: 'product:tee:M',
  id: 'tee',
  quantity: 2,
  maxStock: 5,
  price: 20,
};
const mount = () => renderHook(useCart, { wrapper: CartProvider });
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  auth.user = null;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([-3, 0, NaN, Infinity, 0.25])(
  'ignores invalid quantity %s without losing an existing product',
  (qty) => {
    const { result: r } = mount();
    act(() => r.current.addItem(line, { openDrawer: false }));
    act(() => r.current.updateQuantity(line.key, qty));
    expect(r.current.count).toBe(2);
    act(() => r.current.addItem({ ...line, quantity: qty }));
    expect(r.current.items).toMatchObject([line]);
    expect(r.current.drawerOpen).toBe(false);
    expect(r.current.subtotal).toBe(40);
  },
);
it('skips zero-stock additions and never lets a corrupt quantity destroy a good line', () => {
  const { result: r } = mount();
  act(() => r.current.addItem({ ...line, maxStock: 0 }));
  expect(r.current.items).toEqual([]);
  act(() => r.current.addItem(line));
  act(() => r.current.addItem({ ...line, price: Number.MAX_SAFE_INTEGER }));
  expect(r.current.items).toMatchObject([line]);
  act(() => r.current.replaceItems([line, null, {}, { ...line, quantity: 0 }]));
  expect(r.current.items).toEqual([line]);
});
it('retains changes made after checkout and removes only the purchased quantities', () => {
  const { result: r } = mount();
  const other = { ...line, id: 'socks', key: 'socks:blue', quantity: 1 };
  act(() => {
    r.current.addItem(line);
    r.current.addItem(other);
    r.current.closeDrawer();
  });
  expect(r.current.drawerOpen).toBe(false);
  act(() => r.current.openDrawer());
  expect(r.current.drawerOpen).toBe(true);
  act(() => r.current.addItem(line));
  act(() => r.current.removePurchased([line]));
  expect(r.current.items).toMatchObject([line, other]);
  act(() => r.current.removePurchased([{ ...line, quantity: -3 }]));
  expect(r.current.count).toBe(3);
  act(() => r.current.removePurchased([line]));
  expect(r.current.items).toMatchObject([other]);
  act(() => r.current.removeItem(other.key));
  expect(r.current.count).toBe(0);
});
it('collapses old training tiers and preserves the rest of the bag', () => {
  const { result: r } = mount();
  const tier = { type: 'training', id: 'strength', key: 'strength:a', quantity: 1, price: 21 };
  act(() => r.current.addItem(tier));
  expect(r.current.digitalOnly).toBe(true);
  act(() => r.current.replaceItems([tier, line, { ...tier, key: 'strength:b' }]));
  const next = { ...tier, key: 'strength:c', price: 25 };
  act(() => r.current.addItem(next));
  expect(r.current.items).toMatchObject([next, line]);
  act(() => r.current.updateQuantity(next.key, 4));
  expect(r.current.subtotal).toBe(65);
  act(() => r.current.clearCart());
  expect(r.current.items).toEqual([]);
});
it('discards an old queued guest edit even if the visitor signs out again before the lock runs', async () => {
  const wait = Promise.withResolvers();
  vi.stubGlobal('navigator', { locks: { request: (_, run) => wait.promise.then(run) } });
  const { result: r, rerender } = mount();
  act(() => r.current.addItem(line));
  auth.user = { id: 'member' };
  rerender();
  auth.user = null;
  rerender();
  await act(async () => {
    wait.resolve();
    await wait.promise;
  });
  expect(r.current.items).toEqual([]);
  expect(localStorage.getItem('lha-cart:guest')).toBeNull();
});
it('rereads the latest guest bag when locking fails, and on return to the tab', async () => {
  vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new Error('no lock')) } });
  const { result: r } = mount();
  writeScoped('lha-cart', null, [line]);
  await act(async () => {
    r.current.addItem(line);
  });
  expect(r.current.count).toBe(4);
  writeScoped('lha-cart', null, [line]);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(r.current.count).toBe(2);
});
it('applies a guest cart notification once, ignores other scopes and rereads local state', () => {
  const { result: r } = mount();
  const send = (scope) =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:lha-cart',
        newValue: JSON.stringify({
          scope,
          type: 'cart',
          messageId: scope,
          originTabId: 'another',
          payload: [],
        }),
      }),
    );
  writeScoped('lha-cart', null, [line]);
  act(() => send('alice'));
  expect(r.current.count).toBe(0);
  act(() => send('guest'));
  expect(r.current.count).toBe(2);
});
it.each([
  [-4, 3, 4],
  ['2', '2', 4],
  [100, 98, 99],
  [99, 99, 99],
  [NaN, Infinity, 2],
  [3.7, 4, 5],
])('reconciles %s and %s using safe whole units', (a, b, expected) => {
  const row = { ...line, maxStock: 230 };
  expect(mergeCart([{ ...row, quantity: b }], [{ ...row, quantity: a }]).items[0].quantity).toBe(
    expected,
  );
});
it('handles corrupt saved stock without returning a non-finite subtotal', () => {
  const item = mergeCart([{ ...line, maxStock: 'unknown' }]).items[0];
  expect(item.quantity).toBe(1);
  expect(item.maxStock).toBe(1);
});

it('replays a discarded guest lock once against the latest bag, preserving edits in other tabs', async () => {
  const wait = Promise.withResolvers();
  vi.stubGlobal('navigator', { locks: { request: vi.fn((_, run) => wait.promise.then(run)) } });
  const first = mount();
  act(() => first.result.current.addItem(line));
  expect(localStorage.getItem('lha-cart:guest')).toBeNull();
  first.unmount();
  writeScoped('lha-cart', null, [{ ...line, quantity: 1 }]);
  const current = mount();
  await act(async () => {
    wait.resolve();
    await wait.promise;
  });
  expect(current.result.current.count).toBe(3);
  expect(navigator.locks.request).toHaveBeenCalledTimes(2);
  expect(sessionStorage.getItem('lha-guest-adds')).toBeNull();
  current.unmount();
  expect(mount().result.current.count).toBe(3);
});

it('does not repeat a staged product when a cloned tab also gets the cart lock', async () => {
  const wait = Promise.withResolvers();
  vi.stubGlobal('navigator', { locks: { request: vi.fn((_, run) => wait.promise.then(run)) } });
  const first = mount();
  act(() => first.result.current.addItem(line));
  const duplicate = mount();
  expect(navigator.locks.request).toHaveBeenCalledTimes(2);
  await act(async () => {
    wait.resolve();
    await wait.promise;
  });
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(duplicate.result.current.count).toBe(2);
  expect(first.result.current.count).toBe(2);
  expect(JSON.parse(localStorage.getItem('lha-cart:guest'))).toMatchObject([line]);
});

it('acknowledges a saved addition only after the lock and never resurrects a removed variant', async () => {
  const gate = Promise.withResolvers();
  vi.stubGlobal('navigator', { locks: { request: (_, run) => gate.promise.then(run) } });
  const view = mount();
  const variant = { ...line, key: 'product:tee:red-L', size: 'L', color: 'red' };
  act(() => view.result.current.addItem(variant));
  const cloned = sessionStorage.getItem('lha-guest-adds');
  expect(cloned).not.toBeNull();
  expect(view.result.current.drawerOpen).toBe(false);
  await act(async () => gate.resolve());
  expect(view.result.current.drawerOpen).toBe(true);
  expect(view.result.current.items).toMatchObject([variant]);
  await act(async () => view.result.current.removeItem(variant.key));
  view.unmount();
  sessionStorage.setItem('lha-guest-adds', cloned);
  expect(mount().result.current.items).toEqual([]);
  expect(sessionStorage.getItem('lha-guest-adds')).toBeNull();
});

it('restores the selected training duration and approved revision after a suspended add', async () => {
  const gate = Promise.withResolvers();
  vi.stubGlobal('navigator', { locks: { request: (_, run) => gate.promise.then(run) } });
  const training = {
    type: 'training',
    fulfillmentType: 'digital_training',
    id: 'ot9000000000001',
    key: 'training:ot9000000000001:option-c',
    quantity: 1,
    purchaseOption: 'option-c',
    publicationRevision: 3,
    price: 39.95,
  };
  const first = mount();
  act(() => first.result.current.addItem(training));
  first.unmount();
  const second = mount();
  await act(async () => gate.resolve());
  expect(second.result.current.drawerOpen).toBe(false);
  expect(JSON.parse(localStorage.getItem('lha-cart:guest'))).toMatchObject([training]);
  expect(sessionStorage.getItem('lha-guest-adds')).toBeNull();
});

it('rebases an unsaved addition without showing the success drawer or repeating it', async () => {
  const first = mount();
  const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  act(() => first.result.current.addItem(line));
  expect(first.result.current.drawerOpen).toBe(false);
  expect(localStorage.getItem('lha-cart:guest')).toBeNull();
  quota.mockRestore();
  writeScoped('lha-cart', null, [{ ...line, quantity: 1 }]);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(first.result.current.count).toBe(3);
  first.unmount();
  expect(mount().result.current.count).toBe(3);
});
