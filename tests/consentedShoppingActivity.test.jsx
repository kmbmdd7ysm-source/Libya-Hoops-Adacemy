import { StrictMode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CartProvider, useCart } from '../src/context/CartContext';
import { CompareProvider, useCompare } from '../src/context/CompareContext';
import { UserDataProvider, useUserData } from '../src/context/UserDataContext';
import { fetchCloudState, fetchProfile, upsertCloudState } from '../src/services/sync/cloudState';
import { readScoped, writeScoped } from '../src/services/sync/storage';
import { captureActivity, initAnalytics, revokeAnalyticsConsent } from '../src/utils/analytics';
import { canSubmitCodCart } from '../src/utils/commerceGuard';
import storefront from '../api/storefront';

const auth = vi.hoisted(() => ({ loading: false, user: null }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/services/sync/cloudState', () => ({
  fetchProfile: vi.fn(),
  fetchCloudState: vi.fn(),
  upsertCloudState: vi.fn(),
}));
const line = { type: 'product', key: 'item:size', id: 'item', quantity: 1, maxStock: 2 };
function wrapper({ children }) {
  return (
    <StrictMode>
      <CartProvider>
        <CompareProvider>
          <UserDataProvider>{children}</UserDataProvider>
        </CompareProvider>
      </CartProvider>
    </StrictMode>
  );
}
function shopping() {
  return renderHook(() => ({ cart: useCart(), data: useUserData(), compare: useCompare() }), {
    wrapper,
  });
}
function activity() {
  return fetch.mock.calls.map(([path, options]) => {
    expect(path).toBe('/api/storefront?action=activity');
    expect(options).toMatchObject({
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
    });
    const body = JSON.parse(options.body);
    expect(Object.keys(body)).toEqual(['event']);
    return body.event;
  });
}
beforeEach(() => {
  auth.user = null;
  fetchProfile.mockResolvedValue({});
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
});
afterEach(() => {
  revokeAnalyticsConsent();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('counts actual quantity, removal and clear actions only, excluding checkout cleanup and sync', () => {
  initAnalytics(true);
  const { result } = shopping();
  const { cart } = result.current;
  act(() => {
    cart.replaceItems([line]);
    cart.updateQuantity(line.key, 0);
    cart.updateQuantity('missing', 2);
    cart.updateQuantity(line.key, 2);
    cart.updateQuantity(line.key, 9);
    cart.updateQuantity(line.key, 1);
    cart.removeItem('missing');
    cart.removeItem(line.key);
    cart.clearCart();
    cart.replaceItems([line]);
    cart.removePurchased([line]);
    cart.replaceItems([line]);
    cart.clearCart();
    cart.clearCart();
  });
  expect(result.current.cart.items).toEqual([]);
  expect(activity()).toEqual([
    'cart_quantity_changed',
    'cart_quantity_changed',
    'remove_from_cart',
    'cart_cleared',
  ]);
});

it('keeps one seat per legacy event key without counting a replay or enabling cash', () => {
  initAnalytics(true);
  const { result } = shopping();
  const seat = {
    key: 'event:ev01:legacy',
    id: 'ev01',
    type: 'event',
    fulfillmentType: 'event_registration',
    quantity: 1,
    price: 12,
  };
  act(() => {
    result.current.cart.addItem(seat);
    result.current.cart.addItem({ ...seat, price: 15 });
    result.current.cart.updateQuantity(seat.key, 2);
  });
  const { items, count, subtotal } = result.current.cart;
  expect(items).toMatchObject([{ ...seat, price: 15 }]);
  expect(count).toBe(1);
  expect(subtotal).toBe(15);
  expect(canSubmitCodCart(items, 'LY')).toBe(false);
  expect(activity()).toEqual(['add_to_cart']);
});

it('rejects invalid comparison IDs and restores an absent list without counting a user removal', () => {
  initAnalytics(true);
  writeScoped('lha-compare', null, ['tee']);
  writeScoped('lha-wishlist', null, ['ball']);
  const { result } = shopping();
  act(() => {
    result.current.compare.toggle(null);
    result.current.compare.toggle('  ');
  });
  expect(result.current.compare.ids).toEqual(['tee']);
  act(() => result.current.compare.replace(null));
  expect(result.current.compare.ids).toEqual([]);
  expect(result.current.data.wishlist).toEqual(['ball']);
  expect(activity()).toEqual([]);
});

it('rehydrates a sparse initial account snapshot without retaining stale profile fields or reporting edits', async () => {
  initAnalytics(true);
  auth.user = { id: 'member' };
  fetchCloudState.mockResolvedValue({ version: 0 });
  fetchProfile.mockResolvedValue({ display_name: 'Previous name' });
  const { result } = shopping();
  await waitFor(() => expect(result.current.data.status).toBe('synced'));
  expect(result.current.data.profile).toEqual({ display_name: 'Previous name' });

  // A version-zero snapshot may omit empty lists. Refresh the available list
  // without manufacturing an edit or replaying its additions as activity.
  fetchCloudState.mockResolvedValue({ version: 0, wishlist: ['ball'] });
  fetchProfile.mockResolvedValue(null);
  await act(async () => result.current.data.retrySync());
  expect(result.current.data.status).toBe('synced');
  expect(result.current.data.profile).toEqual({});
  expect(result.current.data.wishlist).toEqual(['ball']);
  expect(result.current.cart.items).toEqual([]);
  expect(result.current.compare.ids).toEqual([]);
  expect(upsertCloudState).not.toHaveBeenCalled();
  expect(activity()).toEqual([]);
});

it('counts rapid favorites once per edit and excludes cross-tab updates and account cleanup', () => {
  initAnalytics(true);
  const { result } = shopping();
  const { data } = result.current;
  act(() => {
    writeScoped('lha-wishlist', null, ['private']);
    window.dispatchEvent(new StorageEvent('storage', { key: 'lha-wishlist:guest' }));
    data.toggleWishlist(null);
    data.toggleWishlist(' ');
    data.toggleWishlist('private');
    data.toggleWishlist('item');
    data.toggleWishlist('item');
    data.toggleWishlist('item');
    data.clearPersonalization();
    data.clearPersonalization();
  });
  expect(result.current.data.wishlist).toEqual([]);
  act(() => data.toggleWishlist('other'));
  act(() => data.clearAuthenticatedState());
  expect(activity()).toEqual([
    'wishlist_remove',
    'wishlist_add',
    'wishlist_remove',
    'wishlist_add',
    'wishlist_cleared',
    'wishlist_add',
  ]);
  expect(fetchCloudState).not.toHaveBeenCalled();
  expect(upsertCloudState).not.toHaveBeenCalled();
});

it.each(['signed in', 'back to guest'])(
  'discards actions and analytics from the previous session when %s',
  async (transition) => {
    const saved = {
      version: 1,
      cart: [line],
      wishlist: ['restored'],
      recentlyViewed: ['item'],
      compare: ['saved'],
    };
    fetchCloudState.mockResolvedValue(saved);
    writeScoped('lha-cart', null, saved.cart);
    writeScoped('lha-wishlist', null, saved.wishlist);
    writeScoped('lha-compare', null, saved.compare);
    writeScoped('lha-recently-viewed', null, saved.recentlyViewed);
    const { result, rerender } = shopping();
    const prior = result.current;
    auth.user = { id: 'member' };
    rerender();
    await waitFor(() => expect(result.current.data.status).toBe('synced'));
    if (transition === 'back to guest') {
      auth.user = null;
      rerender();
    }
    initAnalytics(true);
    act(() => {
      prior.cart.addItem(line);
      prior.cart.removeItem(line.key);
      prior.cart.clearCart();
      prior.compare.toggle('old');
      prior.compare.remove('saved');
      prior.compare.clear();
      prior.data.recordViewed('old');
      prior.data.toggleWishlist('old');
      prior.data.clearPersonalization();
      prior.data.clearAuthenticatedState();
    });
    expect(result.current.cart.items).toEqual(saved.cart);
    expect(result.current.cart.drawerOpen).toBe(false);
    expect(result.current.compare.ids).toEqual(saved.compare);
    expect(result.current.data.wishlist).toEqual(saved.wishlist);
    expect(result.current.data.recentlyViewed).toEqual(saved.recentlyViewed);
    expect(activity()).toEqual([]);
    expect(upsertCloudState).not.toHaveBeenCalled();
  },
);

it('keeps customer state sync independent of consent and does not report restored lists', async () => {
  auth.user = { id: 'member' };
  fetchCloudState.mockResolvedValue({
    version: 1,
    cart: [line],
    wishlist: ['restored'],
    recentlyViewed: [],
    compare: [],
  });
  upsertCloudState.mockResolvedValue({ version: 2 });
  initAnalytics(true);
  const { result } = shopping();
  await waitFor(() => expect(result.current.data.wishlist).toEqual(['restored']));
  revokeAnalyticsConsent();
  act(() => {
    result.current.cart.removeItem(line.key);
    result.current.data.toggleWishlist('restored');
  });
  await act(async () => result.current.data.flush());
  expect(upsertCloudState.mock.calls[0].slice(0, 2)).toEqual([
    'member',
    expect.objectContaining({ version: 2, cart: [], wishlist: [] }),
  ]);
  expect(activity()).toEqual([]);
});

it('requires uninterrupted consent through a delayed guest write', async () => {
  const { result } = shopping();
  const { cart } = result.current;
  act(() => cart.addItem(line));
  let release;
  const lock = new Promise((resolve) => {
    release = resolve;
  });
  vi.stubGlobal('navigator', { locks: { request: (_, run) => lock.then(run) } });
  const update = cart.updateQuantity(line.key, 2);
  initAnalytics(true);
  const remove = cart.removeItem(line.key);
  revokeAnalyticsConsent();
  initAnalytics(true);
  await act(async () => {
    release();
    await Promise.all([update, remove]);
  });
  expect(result.current.cart.items).toEqual([]);
  expect(activity()).toEqual([]);
});

it('counts one checkout confirmation per captured action even when its callback is replayed', () => {
  initAnalytics(true);
  const submit = captureActivity('checkout_submit');
  const confirm = captureActivity('order_confirmed');
  submit();
  submit();
  confirm();
  confirm();
  const oldConfirmation = captureActivity('order_confirmed');
  revokeAnalyticsConsent();
  initAnalytics(true);
  oldConfirmation();
  captureActivity('checkout_submit')();
  expect(activity()).toEqual(['checkout_submit', 'order_confirmed', 'checkout_submit']);
});

it('keeps guest edits functional even when a browser blocks analytics synchronously', () => {
  const { result } = shopping();
  initAnalytics(true);
  fetch.mockImplementation(() => {
    throw new Error('blocked');
  });
  act(() => {
    result.current.cart.addItem(line);
    result.current.data.toggleWishlist('item');
  });
  expect(result.current.cart.count).toBe(1);
  expect(result.current.data.wishlist).toEqual(['item']);
  expect(activity()).toEqual(['add_to_cart', 'wishlist_add']);
});

it('allows only anonymous names at the Academy gateway, excluding any client metadata', async () => {
  const req = {
    method: 'POST',
    query: { action: 'activity' },
    headers: {
      host: 'shop.test',
      origin: 'https://shop.test',
      'content-type': 'application/json',
      cookie: 'session=private',
    },
  };
  const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), end: vi.fn(), json: vi.fn() };
  fetch.mockImplementation(async () => Response.json({ recorded: true }));
  const events = [
    'remove_from_cart',
    'cart_quantity_changed',
    'cart_cleared',
    'wishlist_add',
    'wishlist_remove',
    'wishlist_cleared',
    'checkout_submit',
    'order_confirmed',
  ];
  for (const event of events) {
    await storefront(
      { ...req, body: { event, email: 'hidden@example.test', order: 'private' } },
      res,
    );
    expect(res.status).toHaveBeenLastCalledWith(204);
    const [path, options] = fetch.mock.calls.at(-1);
    expect(path).toMatch(/\/v1\/public\/lha\/activity$/);
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(options.body)).toEqual({ event });
  }
  await storefront({ ...req, body: { event: 'private' } }, res);
  expect(res.status).toHaveBeenLastCalledWith(400);
  expect(fetch).toHaveBeenCalledTimes(events.length);
});

it('edits the latest guest lists before a sibling tab’s storage notifications arrive', () => {
  initAnalytics(true);
  const keys = ['lha-wishlist', 'lha-compare', 'lha-recently-viewed'];
  for (const key of keys) writeScoped(key, null, ['removed']);
  const { result } = shopping();
  for (const key of keys) writeScoped(key, null, ['other']);
  act(() => {
    result.current.data.toggleWishlist('mine');
    result.current.data.recordViewed('mine');
    result.current.compare.toggle('mine');
  });
  expect(result.current.data.wishlist).toEqual(['mine', 'other']);
  expect(result.current.data.recentlyViewed).toEqual(['mine', 'other']);
  expect(result.current.compare.ids).toEqual(['other', 'mine']);
  expect(readScoped('lha-wishlist', null, [])).toMatchObject([{ id: 'mine' }, { id: 'other' }]);
  expect(readScoped('lha-recently-viewed', null, [])).toMatchObject([
    { id: 'mine' },
    { id: 'other' },
  ]);
  expect(readScoped('lha-compare', null, [])).toEqual(['other', 'mine']);
  expect(activity()).toEqual(['wishlist_add', 'comparison_add']);
  expect(upsertCloudState).not.toHaveBeenCalled();
});

it('keeps the intended add or removal when both guest tabs act on the same item', () => {
  const { result } = shopping();
  writeScoped('lha-wishlist', null, ['same']);
  writeScoped('lha-compare', null, ['same']);
  act(() => {
    result.current.data.toggleWishlist('same');
    result.current.compare.toggle('same');
  });
  expect(result.current.data.wishlist).toEqual(['same']);
  expect(result.current.compare.ids).toEqual(['same']);
  writeScoped('lha-wishlist', null, ['different']);
  writeScoped('lha-compare', null, ['different']);
  act(() => {
    result.current.data.toggleWishlist('same');
    result.current.compare.toggle('same');
  });
  expect(result.current.data.wishlist).toEqual(['different']);
  expect(result.current.compare.ids).toEqual(['different']);
  expect(readScoped('lha-wishlist', null, [])).toEqual(['different']);
  expect(readScoped('lha-compare', null, [])).toEqual(['different']);
});

it('rechecks the guest comparison limit and preserves the most recent 24 visits', () => {
  initAnalytics(true);
  writeScoped('lha-recently-viewed', null, ['revisit']);
  const { result } = shopping();
  const four = ['a', 'b', 'c', 'd'];
  const visits = Array.from({ length: 23 }, (_, i) => 'view-' + i);
  writeScoped('lha-compare', null, four);
  writeScoped('lha-recently-viewed', null, [...visits, 'revisit']);
  act(() => {
    result.current.compare.toggle('fifth');
    result.current.data.recordViewed('revisit');
    result.current.data.recordViewed('latest');
  });
  expect(result.current.compare.ids).toEqual(four);
  expect(readScoped('lha-compare', null, [])).toEqual(four);
  expect(result.current.data.recentlyViewed).toEqual(['latest', 'revisit', ...visits.slice(0, 22)]);
  expect(activity()).toEqual([]);
  writeScoped('lha-compare', null, four.slice(1));
  act(() => result.current.compare.toggle('fifth'));
  expect(result.current.compare.ids).toEqual(['b', 'c', 'd', 'fifth']);
  expect(activity()).toEqual(['comparison_add']);
});

it('does not replay obsolete guest entries after an explicit clear followed by another edit', () => {
  const keys = ['lha-wishlist', 'lha-compare', 'lha-recently-viewed'];
  for (const key of keys) writeScoped(key, null, ['old']);
  const { result } = shopping();
  for (const key of keys) writeScoped(key, null, ['other']);
  act(() => {
    result.current.data.clearPersonalization();
    result.current.compare.clear();
    result.current.data.toggleWishlist('new');
    result.current.data.recordViewed('new');
    result.current.compare.toggle('new');
  });
  expect(result.current.data.wishlist).toEqual(['new']);
  expect(result.current.data.recentlyViewed).toEqual(['new']);
  expect(result.current.compare.ids).toEqual(['new']);
  expect(readScoped('lha-wishlist', null, [])).toMatchObject([{ id: 'new' }]);
  expect(readScoped('lha-recently-viewed', null, [])).toMatchObject([{ id: 'new' }]);
  expect(readScoped('lha-compare', null, [])).toEqual(['new']);
});

it.each(['setItem', 'getItem'])(
  'keeps guest edits during a failed %s and rebases them after recovery',
  (method) => {
    const { result } = shopping();
    const edit = (id) =>
      act(() => {
        result.current.data.toggleWishlist(id);
        result.current.data.recordViewed(id);
        result.current.compare.toggle(id);
      });
    const failure = vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new DOMException('Unavailable');
    });
    try {
      edit('unsaved');
    } finally {
      failure.mockRestore();
    }
    act(() => {
      for (const key of ['lha-wishlist', 'lha-compare', 'lha-recently-viewed']) {
        writeScoped(key, null, ['other']);
        window.dispatchEvent(new StorageEvent('storage', { key: key + ':guest' }));
      }
    });
    expect(result.current.data.wishlist).toEqual(['unsaved']);
    expect(result.current.data.recentlyViewed).toEqual(['unsaved']);
    expect(result.current.compare.ids).toEqual(['unsaved']);
    edit('next');
    expect(result.current.data.wishlist).toEqual(['next', 'unsaved', 'other']);
    expect(result.current.data.recentlyViewed).toEqual(['next', 'unsaved', 'other']);
    expect(result.current.compare.ids).toEqual(['other', 'unsaved', 'next']);
    expect(readScoped('lha-wishlist', null, [])).toMatchObject([
      { id: 'next' },
      { id: 'unsaved' },
      { id: 'other' },
    ]);
    expect(readScoped('lha-recently-viewed', null, [])).toMatchObject([
      { id: 'next' },
      { id: 'unsaved' },
      { id: 'other' },
    ]);
    expect(readScoped('lha-compare', null, [])).toEqual(['other', 'unsaved', 'next']);
  },
);

it('applies a batched comparison remove and re-add once, retaining newer unrelated edits', () => {
  initAnalytics(true);
  writeScoped('lha-compare', null, ['first', 'second']);
  const { result } = shopping();
  act(() => {
    result.current.compare.toggle('first');
    result.current.compare.toggle('first');
    writeScoped('lha-compare', null, ['second', 'other']);
    window.dispatchEvent(new StorageEvent('storage', { key: 'lha-compare:guest' }));
  });
  expect(result.current.compare.ids).toEqual(['second', 'other', 'first']);
  expect(readScoped('lha-compare', null, [])).toEqual(['second', 'other', 'first']);
  expect(activity()).toEqual(['comparison_remove', 'comparison_add']);
});

it('honors a guest’s final favorite removal when the same item appeared in another tab mid-batch', () => {
  const { result } = shopping();
  act(() => {
    result.current.data.toggleWishlist('shared');
    writeScoped('lha-wishlist', null, ['shared', 'other']);
    result.current.data.toggleWishlist('shared');
  });
  expect(result.current.data.wishlist).toEqual(['other']);
  expect(readScoped('lha-wishlist', null, [])).toMatchObject([{ id: 'other' }]);
});

it('recovers a damaged JSON list on the next guest edit without repeatedly discarding local edits', () => {
  const keys = ['lha-wishlist', 'lha-compare', 'lha-recently-viewed'];
  for (const key of keys) localStorage.setItem(key + ':guest', '{');
  const { result } = shopping();
  act(() => {
    result.current.data.toggleWishlist('new');
    result.current.data.recordViewed('new');
    result.current.compare.toggle('new');
  });
  expect(readScoped('lha-wishlist', null, [])).toMatchObject([{ id: 'new' }]);
  expect(readScoped('lha-compare', null, [])).toEqual(['new']);
  expect(readScoped('lha-recently-viewed', null, [])).toMatchObject([{ id: 'new' }]);
});
