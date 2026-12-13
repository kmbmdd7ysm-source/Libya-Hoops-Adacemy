import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { cartKey, CartProvider, useCart } from '../src/context/CartContext';
import { CompareProvider, useCompare } from '../src/context/CompareContext';
import { UserDataProvider, useUserData } from '../src/context/UserDataContext';
import { customerRequest } from '../src/services/customer';
import { readScoped, writeScoped } from '../src/services/sync/storage';
import { pendingCustomerEdits } from '../src/services/sync/customerEdits';

vi.mock('../src/services/customer', () => ({ customerRequest: vi.fn() }));

const shirt = {
  type: 'product',
  id: 'shirt',
  key: cartKey('product', 'shirt', 'white-M'),
  quantity: 1,
  price: 20,
};
const state = { version: 1, wishlist: [], cart: [], recentlyViewed: [], compare: [] };
const account = (id) => ({ id, email: id + '@example.test' });

function Providers({ children }) {
  return (
    <AuthProvider>
      <CompareProvider>
        <CartProvider>
          <UserDataProvider>{children}</UserDataProvider>
        </CartProvider>
      </CompareProvider>
    </AuthProvider>
  );
}

function start() {
  return renderHook(
    () => ({ auth: useAuth(), cart: useCart(), compare: useCompare(), data: useUserData() }),
    { wrapper: Providers },
  ).result;
}

function storageEvent(key, storageArea = localStorage, newValue = null) {
  window.dispatchEvent(new StorageEvent('storage', { key, storageArea, newValue }));
}

function comparisonEvent(scope, payload) {
  storageEvent(
    '__bc__:lha-compare',
    localStorage,
    JSON.stringify({
      messageId: crypto.randomUUID(),
      type: 'compare',
      scope,
      payload,
      originTabId: 'other',
    }),
  );
}

function writes() {
  return customerRequest.mock.calls.filter(([, options]) => options?.body !== undefined);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  customerRequest.mockReset().mockImplementation(async (action, { userId } = {}) => {
    if (action === 'session') return { user: null };
    if (action === 'profile') return { display_name: userId };
    if (action === 'state') return state;
    throw new Error('Unexpected action ' + action);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

it('waits for session discovery and excludes guest storage changes from a signed-in snapshot', async () => {
  const session = Promise.withResolvers();
  customerRequest.mockReturnValueOnce(session.promise);
  writeScoped('lha-cart', null, [shirt]);
  writeScoped('lha-compare', null, ['shirt']);
  const view = start();
  act(() => {
    writeScoped('lha-wishlist', null, ['new-guest-favorite']);
    storageEvent('lha-wishlist:guest');
  });
  expect(view.current.auth.loading).toBe(true);
  expect(view.current.cart.hydratedFor).toBeUndefined();
  expect(view.current.compare.hydratedFor).toBeUndefined();
  expect(view.current.data.wishlist).toEqual([]);
  expect(customerRequest).toHaveBeenCalledTimes(1);

  await act(async () => session.resolve({ user: account('alice') }));
  await waitFor(() => expect(view.current.data.status).toBe('synced'));
  expect(view.current.cart.hydratedFor).toBe('alice');
  expect(view.current.compare.hydratedFor).toBe('alice');
  act(() => {
    comparisonEvent('guest', ['shirt']);
    comparisonEvent('another-account', ['private']);
  });
  expect(view.current.compare.ids).toEqual([]);
  expect(view.current.cart.items).toEqual([]);
  expect(view.current.data.wishlist).toEqual([]);
  expect(view.current.data.profile).toEqual({ display_name: 'alice' });
  expect(readScoped('lha-cart', null, [])).toEqual([shirt]);
  expect(readScoped('lha-wishlist', null, [])).toEqual(['new-guest-favorite']);
  expect(pendingCustomerEdits('alice').edits).toEqual([]);
  expect(writes()).toEqual([]);
});

it('retains the new account bag when old checkout and queued profile callbacks settle', async () => {
  const gate = Promise.withResolvers();
  customerRequest.mockImplementation(async (action, { userId, body } = {}) => {
    if (action === 'session') return { user: account('alice') };
    if (action === 'login') return { user: account('bob') };
    if (action === 'profile') return body ? gate.promise : { display_name: userId };
    if (action === 'state') return { ...state, cart: [shirt], compare: [userId + '-choice'] };
    throw new Error('Unexpected action ' + action);
  });
  const view = start();
  await waitFor(() => expect(view.current.data.status).toBe('synced'));
  expect(view.current.cart.items).toEqual([shirt]);
  const { cart, data } = view.current;
  const saves = Promise.allSettled([
    data.saveProfile({ phone: 'old' }),
    data.saveProfile({ firstName: 'queued' }),
  ]);
  await waitFor(() => expect(writes()).toHaveLength(1));
  await act(async () => {
    await view.current.auth.signIn(account('bob').email, 'test-password');
  });
  await waitFor(() => expect(view.current.compare.ids).toEqual(['bob-choice']));
  expect(writes()[0][1].signal.aborted).toBe(true);
  act(() => cart.removePurchased([shirt]));
  gate.resolve({ phone: 'old' });
  const results = await saves;
  for (const result of results) {
    expect(result.status).toBe('rejected');
    expect(result.reason.message).toBe('Account changed');
  }
  await expect(data.saveProfile({ phone: 'late' })).rejects.toThrow('Account changed');
  expect(data.flush()).toBeUndefined();
  expect(view.current.cart.items).toEqual([shirt]);
  expect(view.current.data.profile).toEqual({ display_name: 'bob' });
  expect(pendingCustomerEdits('bob').edits).toEqual([]);
  expect(writes().map(([action]) => action)).toEqual(['profile', 'login']);
});

it('recovers independent guest lists when browser storage contains obsolete objects', async () => {
  writeScoped('lha-compare', null, { ids: ['legacy'] });
  writeScoped('lha-wishlist', null, { id: 'legacy' });
  writeScoped('lha-recently-viewed', null, [{ id: 'ball' }]);
  writeScoped('lha-cart', null, [{ ...shirt, price: null }]);
  const view = start();
  await waitFor(() => expect(view.current.compare.hydratedFor).toBeNull());
  expect(view.current.compare.ids).toEqual([]);
  expect(view.current.data.wishlist).toEqual([]);
  expect(view.current.data.recentlyViewed).toEqual(['ball']);
  expect(view.current.cart.count).toBe(1);
  expect(view.current.cart.subtotal).toBe(0);
  act(() => {
    view.current.compare.toggle('shirt');
    view.current.data.toggleWishlist('shirt');
    window.dispatchEvent(new Event('offline'));
  });
  expect(view.current.data.status).toBe('local');
  expect(readScoped('lha-compare', null, [])).toEqual(['shirt']);
  expect(readScoped('lha-wishlist', null, [])).toMatchObject([{ id: 'shirt' }]);
  expect(writes()).toEqual([]);
});

it('does not let a delayed storage signal or a hidden tab override an unsaved guest edit', async () => {
  writeScoped('lha-cart', null, [shirt]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(1));
  writeScoped('lha-cart', null, [{ ...shirt, quantity: 2 }]);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  act(() => {
    storageEvent('lha-cart:guest', sessionStorage);
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(view.current.cart.count).toBe(1);
  const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota', 'QuotaExceededError');
  });
  act(() => view.current.cart.updateQuantity(shirt.key, 3));
  expect(view.current.cart.count).toBe(3);
  expect(readScoped('lha-cart', null, [])[0].quantity).toBe(2);
  quota.mockRestore();
  visibility.mockReturnValue('visible');
  await act(async () => {
    storageEvent('lha-cart:guest');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(view.current.cart.count).toBe(3);
  act(() => view.current.cart.addItem(shirt));
  expect(readScoped('lha-cart', null, [])[0].quantity).toBe(4);
  expect(writes()).toEqual([]);
});

it('never deducts a confirmed purchase twice when a browser lock is lost after the edit', async () => {
  writeScoped('lha-cart', null, [{ ...shirt, quantity: 3 }]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(3));
  const lost = new DOMException('Lock was taken over by another tab', 'AbortError');
  const request = vi.fn(async (_key, commit) => {
    commit();
    throw lost;
  });
  vi.stubGlobal('navigator', { onLine: true, locks: { request } });

  await act(async () => {
    await expect(view.current.cart.removePurchased([shirt])).rejects.toBe(lost);
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(view.current.cart.count).toBe(2);
  expect(readScoped('lha-cart', null, [])).toEqual([{ ...shirt, quantity: 2 }]);
});

it('preserves the rest of the guest bag when a damaged saved price would overflow the line total', async () => {
  const damaged = {
    ...shirt,
    id: 'old',
    key: cartKey('product', 'old', 'red-S'),
    price: Math.floor(Number.MAX_SAFE_INTEGER / 100),
  };
  writeScoped('lha-cart', null, [shirt, damaged]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(2));
  act(() => view.current.cart.updateQuantity(damaged.key, 2));
  expect(view.current.cart.items).toEqual([shirt, damaged]);
  expect(readScoped('lha-cart', null, [])).toEqual([shirt, damaged]);
  act(() => view.current.cart.removeItem(damaged.key));
  expect(view.current.cart.subtotal).toBe(20);
  expect(readScoped('lha-cart', null, [])).toEqual([shirt]);
});
