import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { UserDataProvider, useUserData } from '../src/context/UserDataContext';
import { CartProvider, useCart } from '../src/context/CartContext';
import { CompareProvider, useCompare } from '../src/context/CompareContext';
import {
  fetchCloudState,
  fetchProfile,
  upsertProfile,
  upsertCloudState,
} from '../src/services/sync/cloudState';
import { writeScoped, readScoped } from '../src/services/sync/storage';
import { pendingCustomerEdits } from '../src/services/sync/customerEdits';
const { auth } = vi.hoisted(() => ({ auth: { loading: false, user: { id: 'alice' } } }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/services/sync/cloudState', () => ({
  fetchProfile: vi.fn(),
  upsertProfile: vi.fn(),
  fetchCloudState: vi.fn(),
  upsertCloudState: vi.fn(),
}));
const empty = { version: 1, cart: [], compare: [], wishlist: [], recentlyViewed: [] };
let customer, bag, comparison;
function Probe() {
  customer = useUserData();
  bag = useCart();
  comparison = useCompare();
  return null;
}
function tree() {
  return (
    <CartProvider>
      <CompareProvider>
        <UserDataProvider>
          <Probe />
        </UserDataProvider>
      </CompareProvider>
    </CartProvider>
  );
}
function deferred() {
  let resolve;
  const promise = new Promise((yes) => {
    resolve = yes;
  });
  return { resolve, promise };
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.resetAllMocks();
  auth.user = { id: 'alice' };
  fetchCloudState.mockResolvedValue(empty);
  fetchProfile.mockImplementation(async (uid) => ({ display_name: uid }));
});
it('isolates a pending profile save, bag and comparisons when switching accounts', async () => {
  const a = {
    ...empty,
    cart: [{ key: 'private-M', id: 'private', quantity: 1 }],
    compare: ['private'],
    wishlist: ['private'],
  };
  fetchCloudState.mockImplementation(async (uid) =>
    uid === 'alice' ? a : { ...empty, wishlist: ['bob-only'] },
  );
  const { rerender } = render(tree());
  await waitFor(() => expect(customer.wishlist).toEqual(['private']));
  expect(bag.items).toEqual(a.cart);
  expect(comparison.ids).toEqual(a.compare);
  const gate = deferred();
  upsertProfile.mockReturnValueOnce(gate.promise);
  const oldSave = customer.saveProfile({ phone: 'old-phone' }).then(
    () => null,
    (error) => error,
  );
  await waitFor(() => expect(upsertProfile).toHaveBeenCalledTimes(1));
  auth.user = { id: 'bob' };
  rerender(tree());
  await waitFor(() => expect(customer.wishlist).toEqual(['bob-only']));
  expect(bag.items).toEqual([]);
  expect(comparison.ids).toEqual([]);
  expect(customer.profile).toMatchObject({ display_name: 'bob' });
  expect(upsertProfile.mock.calls[0][2].aborted).toBe(true);
  await act(async () => {
    gate.resolve({ phone: 'old-phone' });
    expect(await oldSave).toMatchObject({ message: 'Account changed' });
  });
  expect(customer.profile.phone).toBeUndefined();
  expect(pendingCustomerEdits('bob').edits).toHaveLength(0);
  expect(readScoped('lha-cart', 'bob', [])).toEqual([]);
  expect(upsertCloudState).not.toHaveBeenCalled();
});
it('serializes overlapping profile saves and ignores a stale initial profile read', async () => {
  const initial = deferred();
  fetchProfile.mockReturnValueOnce(initial.promise);
  const first = deferred();
  upsertProfile
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ display_name: 'second' });
  render(tree());
  await waitFor(() => expect(customer.status).toBe('synced'));
  const one = customer.saveProfile({ display_name: 'first' }),
    two = customer.saveProfile({ display_name: 'second' });
  await waitFor(() => expect(upsertProfile).toHaveBeenCalledTimes(1));
  await act(async () => {
    first.resolve({ display_name: 'first' });
    await Promise.all([one, two]);
  });
  expect(customer.profile.display_name).toBe('second');
  await act(async () => {
    initial.resolve({ display_name: 'old' });
    await initial.promise;
  });
  expect(customer.profile.display_name).toBe('second');
  expect(upsertCloudState).not.toHaveBeenCalled();
});
it('dispatches changes in the right account even before its initial state read completes', async () => {
  const gate = deferred();
  fetchCloudState.mockReturnValueOnce(gate.promise);
  const line = { id: 'tee', key: 'tee-M', type: 'product', quantity: 1, price: 1 };
  writeScoped('lha-cart', 'alice', []);
  render(tree());
  await waitFor(() => expect(fetchCloudState).toHaveBeenCalledTimes(1));
  act(() => {
    bag.addItem(line, { openDrawer: false });
    comparison.toggle('tee');
    customer.toggleWishlist('tee');
    customer.recordViewed('tee');
  });
  expect(pendingCustomerEdits('alice').edits.length).toBeGreaterThan(0);
  upsertCloudState.mockResolvedValue({ version: 2 });
  await act(async () => {
    gate.resolve(empty);
    await customer.flush();
  });
  const [uid, state] = upsertCloudState.mock.calls[0];
  expect(uid).toBe('alice');
  expect(state.cart[0]).toMatchObject(line);
  expect(state.wishlist[0].id).toBe('tee');
  expect(state.compare).toEqual(['tee']);
  expect(state.recentlyViewed[0].id).toBe('tee');
  expect(pendingCustomerEdits('alice').edits).toHaveLength(0);
});

it('keeps a guest favorite saved by another tab when a recent-product render happens before its notification', async () => {
  auth.user = null;
  render(tree());
  await waitFor(() => expect(comparison.hydratedFor).toBeNull());
  const fromOtherTab = [{ id: 'academy-tee', updatedAt: '2026-12-01T00:00:00Z' }];
  writeScoped('lha-wishlist', null, fromOtherTab);
  act(() => customer.recordViewed('academy-ball'));
  expect(readScoped('lha-wishlist', null, [])).toEqual(fromOtherTab);
  expect(customer.recentlyViewed).toContain('academy-ball');
});
let sequence = 0;
const notify = (channel, scope, type, payload = []) =>
  window.dispatchEvent(
    new StorageEvent('storage', {
      key: '__bc__:lha-' + channel,
      newValue: JSON.stringify({
        type,
        scope,
        payload,
        messageId: String(++sequence),
        originTabId: 'second-tab',
      }),
    }),
  );
it('reflects guest lists across tabs, handles a damaged record and clears personalization', async () => {
  auth.user = null;
  render(tree());
  const emit = (base, value) => {
    writeScoped(base, null, value);
    window.dispatchEvent(new StorageEvent('storage', { key: base + ':guest' }));
  };
  act(() => {
    emit('lha-wishlist', ['tee']);
    emit('lha-recently-viewed', ['shorts']);
    emit('lha-compare', ['one', 'two', 'three', 'four', 'five']);
  });
  expect(customer.hasWishlist('tee')).toBe(true);
  expect(customer.recentlyViewed).toEqual(['shorts']);
  expect(comparison.has('one')).toBe(true);
  expect(comparison.count).toBe(4);
  act(() => {
    notify('compare', 'guest', 'compare');
    notify('user-data', 'guest', 'recent');
    notify('user-data', 'guest', 'wishlist');
    notify('user-data', 'alice', 'wishlist');
    emit('lha-compare', 'invalid');
  });
  expect(comparison.count).toBe(4);
  act(() => customer.toggleWishlist('tee'));
  expect(customer.wishlist).toEqual([]);
  await act(async () => {
    await customer.saveProfile({ display_name: 'Guest' });
    await customer.retrySync();
  });
  expect(customer.profile.display_name).toBe('Guest');
  act(() => {
    customer.toggleWishlist('shirt');
    customer.clearPersonalization();
    customer.clearNotices();
  });
  expect(customer.wishlist).toEqual([]);
  expect(customer.recentlyViewed).toEqual([]);
  expect(fetchProfile).not.toHaveBeenCalled();
});
it('coordinates account change messages, recovery and local identity cleanup', async () => {
  auth.signOut = vi.fn();
  render(tree());
  await waitFor(() => expect(customer.status).toBe('synced'));
  act(() => window.dispatchEvent(new Event('offline')));
  expect(customer.status).toBe('offline');
  const reads = fetchCloudState.mock.calls.length;
  await act(async () => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(customer.status).toBe('synced'));
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await act(async () => notify('user-data', 'alice', 'account-committed'));
  expect(fetchCloudState.mock.calls.length).toBeGreaterThanOrEqual(reads + 3);
  upsertProfile.mockResolvedValueOnce({ marketing_consent: false });
  await act(async () => {
    await customer.saveProfile({ marketingConsent: true });
  });
  expect(customer.profile.marketingConsent).toBe(false);
  act(() => notify('user-data', 'alice', 'auth-signout'));
  expect(auth.signOut).not.toHaveBeenCalled(); // Only the session coordinator can change cookies.
  act(() => customer.clearAuthenticatedState());
  expect(customer.profile).toEqual({});
  expect(bag.count).toBe(0);
  expect(comparison.count).toBe(0);
});
it('retains unsent edits after a failed initial read and retries on later activity', async () => {
  const offline = new Error('offline');
  fetchCloudState.mockRejectedValue(offline);
  fetchProfile.mockRejectedValue(offline);
  render(tree());
  await waitFor(() => expect(customer.status).toBe('error'));
  act(() => {
    customer.recordViewed('item');
    customer.recordViewed('item');
  });
  expect(customer.recentlyViewed).toEqual(['item']);
  await waitFor(() => expect(fetchCloudState).toHaveBeenCalledTimes(2), { timeout: 2500 });
  await act(async () => notify('user-data', 'alice', 'account-committed'));
  await act(async () => window.dispatchEvent(new Event('online')));
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(fetchCloudState.mock.calls.length).toBeGreaterThanOrEqual(5);
  expect(pendingCustomerEdits('alice').edits.length).toBeGreaterThan(0);
  expect(customer.status).toBe('error');
});
