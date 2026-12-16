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

it.each([null, 'alice'])(
  'carries explicit startup gestures to the resolved %s session only',
  async (uid) => {
    const session = Promise.withResolvers();
    let central = { ...state };
    customerRequest.mockImplementation(async (action, { body } = {}) => {
      if (action === 'session') return session.promise;
      if (action === 'profile') return {};
      if (body) central = structuredClone(body);
      return central;
    });
    writeScoped('lha-wishlist', null, ['existing']);
    writeScoped('lha-compare', null, ['existing']);
    const view = start();
    act(() => {
      view.current.cart.addItem(shirt);
      view.current.data.toggleWishlist('tee');
      view.current.compare.toggle('tee');
    });
    expect(readScoped('lha-cart', null, [])).toEqual([]);
    await act(async () => session.resolve({ user: uid && account(uid) }));
    await waitFor(() => expect(view.current.cart.count).toBe(1));
    await act(async () => {
      await view.current.data.flush();
    });
    expect(view.current.data.wishlist).toEqual(uid ? ['tee'] : ['tee', 'existing']);
    expect(view.current.compare.ids).toEqual(uid ? ['tee'] : ['existing', 'tee']);
    if (uid) {
      expect(central.cart).toMatchObject([shirt]);
      expect(central.compare).toEqual(['tee']);
      expect(central.wishlist).toMatchObject([{ id: 'tee' }]);
      expect(readScoped('lha-wishlist', null, [])).toEqual(['existing']);
    } else expect(writes()).toEqual([]);
  },
);

it('rebases the unsaved guest quantity on a newer bag when storage recovers', async () => {
  writeScoped('lha-cart', null, [shirt]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(1));
  const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  act(() => view.current.cart.updateQuantity(shirt.key, 3));
  quota.mockRestore();
  const other = { ...shirt, key: 'socks', id: 'socks' };
  writeScoped('lha-cart', null, [shirt, other]);
  act(() => view.current.cart.addItem(shirt));
  expect(readScoped('lha-cart', null, [])).toMatchObject([{ ...shirt, quantity: 4 }, other]);
});

it('journalizes the purchase delta, not an absolute cart deletion, across a remote increment', async () => {
  let central = { ...state, cart: [shirt] };
  customerRequest.mockImplementation(async (action, { body } = {}) => {
    if (action === 'session') return { user: account('alice') };
    if (action === 'profile') return {};
    if (body) central = structuredClone(body);
    return central;
  });
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(1));
  central = { ...central, version: 2, cart: [{ ...shirt, quantity: 2 }] };
  await act(async () => {
    await view.current.cart.removePurchased([shirt], 'LH-ORD-2000000');
  });
  await act(async () => {
    await view.current.data.flush();
  });
  expect(central.cart).toEqual([shirt]);
  expect(central.purchaseReceipts).toEqual(['LH-ORD-2000000']);
  await act(async () => {
    await view.current.cart.removePurchased([shirt], 'LH-ORD-2000000');
  });
  expect(view.current.cart.items).toEqual([shirt]);
});

it('keeps a durable guest cleanup intent if the receipt write fails after subtraction', async () => {
  writeScoped('lha-cart', null, [{ ...shirt, quantity: 3 }]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(3));
  const set = Storage.prototype.setItem;
  const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key === 'lha-purchased:guest') throw Error('full');
    return set.call(this, key, value);
  });
  await act(async () => {
    await view.current.cart.removePurchased([shirt], 'LH-ORD-2000001');
  });
  quota.mockRestore();
  expect(view.current.cart.count).toBe(2);
  await act(async () => {
    await view.current.cart.removePurchased([shirt], 'LH-ORD-2000001');
  });
  expect(view.current.cart.count).toBe(2);
  expect(readScoped('lha-purchased', null, [])).toEqual(['LH-ORD-2000001']);
});

it.each([true, false])(
  'deducts after interruption before the cart commit despite edits elsewhere (legacy %s)',
  async (legacy) => {
    const number = 'LH-ORD-2013001';
    const line = { ...shirt, cartGeneration: 'first' };
    const second = { ...shirt, key: 'other', id: 'other' };
    writeScoped('lha-cart', null, [line, second]);
    writeScoped(
      'lha-cart-cleanup-' + number,
      null,
      legacy
        ? [
            [line.key, 1, null, 'first'],
            [second.key, 1, null, null],
          ]
        : true,
    );
    const view = start();
    await waitFor(() => expect(view.current.cart.count).toBe(2));
    act(() => view.current.cart.updateQuantity(second.key, 2));
    await act(async () => {
      expect(await view.current.cart.removePurchased([line], number)).not.toBe(false);
    });
    expect(view.current.cart.items).toEqual([
      expect.objectContaining({ key: second.key, quantity: 2 }),
    ]);
    expect(readScoped('lha-purchased', null, [])).toEqual([number]);
  },
);

it('honors an old partially applied guest debit without repeating it', async () => {
  const number = 'LH-ORD-2013002';
  writeScoped('lha-cart', null, [shirt]);
  writeScoped('lha-cart-cleanup-' + number, null, [[shirt.key, 2, null, null]]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(1));
  await act(async () => {
    expect(await view.current.cart.removePurchased([shirt], number)).not.toBe(false);
  });
  expect(view.current.cart.items).toEqual([shirt]);
  expect(readScoped('lha-purchased', null, [])).toEqual([number]);
});

it('refuses malformed legacy debit markers without changing the cart or acknowledging payment', async () => {
  const number = 'LH-ORD-2013005';
  writeScoped('lha-cart', null, [shirt]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(1));
  for (const bad of [
    null,
    [],
    [3, 1, null, null],
    ['', 1, null, null],
    ['x', 0, null, null],
    ['x', 1, [], null],
    ['x', 1, 'stamp', {}],
  ]) {
    writeScoped('lha-cart-cleanup-' + number, null, [bad]);
    expect(await view.current.cart.removePurchased([shirt], number)).toBe(false);
  }
  expect(readScoped('lha-purchased', null, [])).toEqual([]);
  expect(view.current.cart.items).toEqual([shirt]);
});

it('keeps the paired guest debit across an acknowledgement failure, further edits and remount', async () => {
  const number = 'LH-ORD-2013003';
  const second = { ...shirt, key: 'other', id: 'other' };
  writeScoped('lha-cart', null, [second, { ...shirt, quantity: 3 }]);
  const first = renderHook(useCart, { wrapper: Providers });
  await waitFor(() => expect(first.result.current.count).toBe(4));
  const set = Storage.prototype.setItem;
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key === 'lha-purchased:guest') throw Error('full');
    return set.call(this, key, value);
  });
  await act(async () => {
    expect(await first.result.current.removePurchased([shirt], number)).toBe(false);
  });
  expect(first.result.current.count).toBe(3);
  act(() => {
    first.result.current.removeItem(second.key);
    first.result.current.addItem(shirt);
  });
  expect(first.result.current.items[0]).not.toHaveProperty('guestDebits');
  expect(first.result.current.count).toBe(3);
  first.unmount();
  const restarted = start();
  await waitFor(() => expect(restarted.current.cart.count).toBe(3));
  expect(restarted.current.cart.rawItems[0]).not.toHaveProperty('guestDebits');
  expect(await restarted.current.cart.removePurchased([shirt], number)).toBe(false);
  full.mockRestore();
  expect(await restarted.current.cart.removePurchased([shirt], number)).not.toBe(false);
  expect(restarted.current.cart.count).toBe(3);
  expect(readScoped('lha-purchased', null, [])).toEqual([number]);
  act(() => restarted.current.cart.updateQuantity(shirt.key, 4));
  expect(JSON.parse(localStorage.getItem('lha-cart:guest'))[0]).not.toHaveProperty('guestDebits');
});

it('defers a guest write if its paired proof is unreadable or more than 128 are still pending', () => {
  const raw = (value) => localStorage.setItem('lha-cart:guest', JSON.stringify(value));
  for (const value of [{}, [{ ...shirt, guestDebits: [123] }]]) {
    raw(value);
    expect(writeScoped('lha-cart', null, [shirt])).toBe(false);
  }
  const pending = Array.from({ length: 128 }, (_, index) => 'LH-ORD-' + (2014000 + index));
  raw([{ ...shirt, guestDebits: pending }]);
  expect(writeScoped('lha-cart', null, [shirt], 'LH-ORD-2015000')).toBe(false);
  writeScoped('lha-purchased', null, {});
  expect(writeScoped('lha-cart', null, [shirt])).toBe(false);
  expect(JSON.parse(localStorage.getItem('lha-cart:guest'))[0].guestDebits).toEqual(pending);
});

it.each([false, true])(
  'does not consume a newly re-added guest variant for a replaced generation (legacy %s)',
  async (legacy) => {
    if (legacy) writeScoped('lha-cart', null, [shirt]);
    const view = start();
    await waitFor(() => expect(view.current.cart.hydratedFor).toBeNull());
    if (!legacy) act(() => view.current.cart.addItem(shirt));
    const submitted = view.current.cart.items[0];
    if (legacy) expect(submitted.cartGeneration).toBeUndefined();
    else expect(submitted.cartGeneration).toMatch(/^[a-zA-Z0-9_:-]{1,128}$/);
    act(() => view.current.cart.addItem(shirt));
    expect(view.current.cart.items[0].cartGeneration).toBe(submitted.cartGeneration);
    act(() => view.current.cart.removePurchased([submitted], 'LH-ORD-0000721'));
    expect(view.current.cart.count).toBe(1);
    const second = view.current.cart.items[0];
    act(() => {
      view.current.cart.removeItem(shirt.key);
      view.current.cart.addItem(shirt);
    });
    const readded = view.current.cart.items[0];
    expect(readded.cartGeneration).not.toBe(second.cartGeneration);
    act(() => view.current.cart.removePurchased([second], 'LH-ORD-0000722'));
    expect(view.current.cart.items).toEqual([readded]);
    expect(readScoped('lha-cart', null, [])).toEqual([readded]);
  },
);

it('recovers a pending purchase from its journal even if the local receipt index failed', async () => {
  customerRequest.mockResolvedValueOnce({ user: account('alice') });
  const view = start();
  await waitFor(() => expect(view.current.data.status).toBe('synced'));
  act(() => view.current.cart.addItem({ ...shirt, quantity: 3 }));
  const line = { ...view.current.cart.items[0], quantity: 1 };
  const set = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key === 'lha-purchased:user:alice') throw Error('full');
    return set.call(this, key, value);
  });
  for (let i = 0; i < 2; i++)
    await act(async () => {
      await view.current.cart.removePurchased([line], 'LH-ORD-0000723');
    });
  expect(view.current.cart.count).toBe(2);
  const receipts = pendingCustomerEdits('alice').edits.filter((edit) => edit.purchase);
  expect(receipts).toHaveLength(1);
  expect(receipts[0].purchase.lines[0].cartGeneration).toBe(line.cartGeneration);
});

it('awaits central acknowledgement of a clear while hydration is pending', async () => {
  const first = Promise.withResolvers();
  let remote = { ...state, wishlist: ['old'], recentlyViewed: [{ id: 'item' }] };
  customerRequest.mockImplementation(async (action, { body } = {}) => {
    if (action === 'session') return { user: account('alice') };
    if (action === 'profile') return {};
    if (body) remote = structuredClone(body);
    await first.promise;
    return remote;
  });
  const view = start();
  await waitFor(() => expect(view.current.data.status).toBe('syncing'));
  let pending;
  act(() => {
    pending = view.current.data.clearPersonalization();
  });
  await act(async () => {
    first.resolve();
    expect(await pending).toBe(true);
  });
  expect(remote).toMatchObject({ wishlist: [], recentlyViewed: [], version: 2 });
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
  const { cart, data, compare } = view.current;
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
  act(() => compare.replace(['alice-choice']));
  expect(view.current.compare.ids).toEqual(['bob-choice']);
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
  expect(view.current.cart.subtotal).toBeNull();
  expect(view.current.cart.items).toEqual([{ ...shirt, price: null }]);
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

it('keeps a startup edit through denied reads, full storage and reconnect', async () => {
  const session = Promise.withResolvers();
  customerRequest.mockReturnValueOnce(session.promise);
  const view = start();
  act(() => {
    view.current.cart.addItem(shirt);
    storageEvent('lha-cart:guest');
    expect(view.current.cart.removePurchased([shirt], 'LH-ORD-0000321')).toBe(false);
  });
  const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  await act(async () => session.resolve({ user: null }));
  expect(view.current.cart.count).toBe(1);
  act(() => storageEvent('lha-cart:guest'));
  quota.mockRestore();
  expect(readScoped('lha-cart', null, [])).toEqual([]);
  const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error('locked');
  });
  act(() => {
    storageEvent('lha-cart:guest');
    storageEvent('lha-wishlist:guest');
  });
  blocked.mockRestore();
  const other = { ...shirt, key: 'socks', id: 'socks' };
  writeScoped('lha-cart', null, [other]);
  act(() => storageEvent('lha-cart:guest'));
  expect(readScoped('lha-cart', null, [])).toMatchObject([other, shirt]);
  const lockedAgain = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error('locked');
  });
  act(() => storageEvent('lha-cart:guest'));
  lockedAgain.mockRestore();
  expect(view.current.cart.count).toBe(2);
});

it('deducts only when both guest cart and receipt intent are writable', async () => {
  const number = 'LH-ORD-0000321';
  writeScoped('lha-cart', null, [shirt]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(1));
  const remove = () => view.current.cart.removePurchased([shirt], number);
  const get = Storage.prototype.getItem;
  const set = Storage.prototype.setItem;
  for (const blocked of [
    'lha-purchased:guest',
    'lha-cart:guest',
    'lha-cart-cleanup-' + number + ':guest',
  ]) {
    const denied = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (key) {
      if (key === blocked) throw Error('blocked');
      return get.call(this, key);
    });
    expect(await remove()).toBe(false);
    denied.mockRestore();
  }
  for (const blocked of ['lha-cart-cleanup-', 'lha-cart:guest']) {
    const denied = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key.startsWith(blocked)) throw Error('denied');
      return set.call(this, key, value);
    });
    expect(await remove()).toBe(false);
    denied.mockRestore();
    expect(readScoped('lha-cart', null, [])).toEqual([shirt]);
  }
  await act(async () => {
    await remove();
  });
  expect(readScoped('lha-cart', null, [])).toEqual([]);
  expect(readScoped('lha-purchased', null, [])).toEqual([number]);
  expect(readScoped('lha-cart-cleanup-' + number, null, null)).toBeNull();
});

it('does not double deduct when the final guest receipt remains unwritable across retries', async () => {
  writeScoped('lha-cart', null, [{ ...shirt, quantity: 3 }]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(3));
  const set = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key === 'lha-purchased:guest') throw Error('quota');
    return set.call(this, key, value);
  });
  for (let i = 0; i < 2; i++)
    await act(async () => {
      await view.current.cart.removePurchased([shirt], 'LH-ORD-0000321');
    });
  expect(view.current.cart.count).toBe(2);
});

it('retains the confirmed account bag when the purchase journal cannot be written', async () => {
  customerRequest.mockResolvedValueOnce({ user: account('alice') });
  const view = start();
  await waitFor(() => expect(view.current.data.status).toBe('synced'));
  act(() => view.current.cart.addItem(shirt));
  const set = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key.startsWith('lha-customer-edit-')) throw Error('denied');
    return set.call(this, key, value);
  });
  expect(await view.current.cart.removePurchased([shirt], 'LH-ORD-0000321')).toBe(false);
  expect(view.current.cart.count).toBe(1);
});

it('never confirms a clear while offline or after a failed refresh', async () => {
  customerRequest.mockResolvedValueOnce({ user: account('alice') });
  const view = start();
  await waitFor(() => expect(view.current.data.status).toBe('synced'));
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => expect(view.current.data.clearPersonalization()).toBe(false));
  online.mockRestore();
  customerRequest.mockRejectedValueOnce(Error('unavailable'));
  await act(async () => expect(await view.current.data.clearPersonalization()).toBe(false));
  expect(pendingCustomerEdits('alice').edits.some((edit) => edit.clear)).toBe(true);
});

it('can acknowledge a history clear independently of an oversized bag', async () => {
  customerRequest.mockImplementation(async (action, { body } = {}) => {
    if (action === 'session') return { user: account('alice') };
    if (action === 'profile') return {};
    return body ?? { ...state, wishlist: ['favorite'] };
  });
  const view = start();
  await waitFor(() => expect(view.current.data.status).toBe('synced'));
  act(() =>
    view.current.cart.replaceItems(
      Array.from({ length: 100 }, (_, i) => ({ ...shirt, key: 'tee:' + i })),
    ),
  );
  await act(async () => expect(await view.current.data.clearPersonalization()).toBe(true));
  expect(pendingCustomerEdits('alice').edits).toHaveLength(1);
  expect(view.current.cart.count).toBe(100);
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

it('does not mistake reordering purchased lines for a completed legacy guest debit', async () => {
  const number = 'LH-ORD-2013006';
  const second = { ...shirt, key: 'socks', id: 'socks' };
  writeScoped('lha-cart', null, [second, shirt]);
  writeScoped('lha-cart-cleanup-' + number, null, [
    [shirt.key, 1, null, null],
    [second.key, 1, null, null],
  ]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(2));
  await act(async () => {
    expect(await view.current.cart.removePurchased([shirt, second], number)).not.toBe(false);
  });
  expect(view.current.cart.count).toBe(0);
  expect(readScoped('lha-purchased', null, [])).toEqual([number]);
});

it('defers an ambiguous legacy debit when an edit matches neither side of the purchase', async () => {
  const number = 'LH-ORD-2013007';
  const current = { ...shirt, quantity: 3, cartGeneration: 'original', updatedAt: 'later' };
  writeScoped('lha-cart', null, [current]);
  writeScoped('lha-cart-cleanup-' + number, null, [[shirt.key, 2, 'before', 'original']]);
  const view = start();
  await waitFor(() => expect(view.current.cart.count).toBe(3));
  await act(async () => {
    expect(await view.current.cart.removePurchased([{ ...current, quantity: 1 }], number)).toBe(
      false,
    );
  });
  expect(view.current.cart.items).toEqual([current]);
  expect(readScoped('lha-purchased', null, [])).toEqual([]);
});

it('persists a blocked guest wishlist and comparison edit after storage is restored, without losing another tab', async () => {
  const view = start();
  await waitFor(() => expect(view.current.auth.loading).toBe(false));
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  act(() => {
    view.current.data.toggleWishlist('tee');
    view.current.compare.toggle('tee');
    view.current.data.recordViewed('tee');
  });
  full.mockRestore();
  writeScoped('lha-wishlist', null, ['other']);
  writeScoped('lha-recently-viewed', null, ['other']);
  writeScoped('lha-compare', null, ['other']);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await waitFor(() => expect(readScoped('lha-compare', null, [])).toEqual(['other', 'tee']));
  for (const key of ['lha-wishlist', 'lha-recently-viewed']) {
    expect(readScoped(key, null, []).map((x) => x.id)).toEqual(['tee', 'other']);
  }
});

it.each(['pagehide', 'visibilitychange'])(
  'saves the pending account edit on %s after quota recovery without a network request',
  async (event) => {
    customerRequest.mockResolvedValueOnce({ user: account('lifecycle') });
    const view = start();
    await waitFor(() => expect(view.current.data.status).toBe('synced'));
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const original = Storage.prototype.setItem;
    const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key.startsWith('lha-customer-edit-v1:'))
        throw new DOMException('Full', 'QuotaExceededError');
      return original.call(this, key, value);
    });
    act(() => view.current.data.toggleWishlist('tee'));
    const [edit] = pendingCustomerEdits('lifecycle').edits;
    const key = 'lha-customer-edit-v1:lifecycle:' + edit.id;
    expect(localStorage.getItem(key)).toBeNull();
    quota.mockRestore();
    const calls = customerRequest.mock.calls.length;
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const target = event === 'pagehide' ? window : document;
    act(() => {
      target.dispatchEvent(new Event(event));
    });
    expect(JSON.parse(localStorage.getItem(key))).toEqual(edit);
    expect(customerRequest).toHaveBeenCalledTimes(calls);
    expect(view.current.data.status).toBe('offline');
  },
);

it('does not checkpoint or contact the account while session ownership is unresolved', async () => {
  const session = Promise.withResolvers();
  customerRequest.mockReturnValueOnce(session.promise);
  const view = start();
  expect(view.current.auth.loading).toBe(true);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('prerender');
  const requests = customerRequest.mock.calls.length;
  const before = Object.entries(localStorage);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
  });
  expect(Object.entries(localStorage)).toEqual(before);
  expect(customerRequest).toHaveBeenCalledTimes(requests);
  visibility.mockReturnValue('visible');
  await act(async () => session.resolve({ user: account('restored') }));
  await waitFor(() => expect(view.current.data.status).toBe('synced'));
});
