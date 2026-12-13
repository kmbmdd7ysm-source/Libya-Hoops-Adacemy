import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  queueKey,
  enqueueMutation,
  queueRead,
  replayQueue,
} from '../src/services/sync/offlineQueue';
import { rememberCustomerEdit, pendingCustomerEdits } from '../src/services/sync/customerEdits';
import { sameCustomerList, reconcileCustomerEdits } from '../src/services/sync/customerSnapshot';
import { createCustomerSync } from '../src/services/sync/customerSync';
import { createPreferenceSync } from '../src/services/sync/commercePreferenceSync';
import { createChannel } from '../src/services/sync/storage';
import { saveAddress } from '../src/services/account/addressService';
import { fetchProfile } from '../src/services/sync/cloudState';
import { mergeIdLists } from '../src/services/sync/protocol';
const response = (x) => ({ ok: true, json: async () => x });
const offline = () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
const empty = { cart: [], compare: [], wishlist: [], recentlyViewed: [] };
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('waits for a scheduled retry and stops after the final failure', async () => {
  enqueueMutation('x', { id: 'first', nextRetryAt: 50, attempts: 7 });
  const handler = vi.fn().mockRejectedValue(new Error('offline'));
  await replayQueue('x', handler, { now: () => 12 });
  expect(handler).not.toHaveBeenCalled();
  await replayQueue('x', handler, { now: () => 51 });
  expect(queueRead('x')[0]).toMatchObject({ status: 'failed', attempts: 8 });
  await replayQueue('x', handler, { now: () => 100000 });
  expect(handler).toHaveBeenCalledTimes(1);
});
it('retains an edit even if the obsolete local queue has an unreadable shape', () => {
  localStorage.setItem(queueKey('queue-user'), JSON.stringify({ unreadable: true }));
  expect(rememberCustomerEdit('queue-user', {}, { wishlist: ['product'] })).toBe(true);
  const pending = pendingCustomerEdits('queue-user');
  expect(pending.legacy).toEqual([]);
  expect(pending.edits[0].base).toEqual({ wishlist: [] });
  expect(pending.edits[0].payload.wishlist).toEqual(['product']);
});
it('preserves a newer preference while the prior choice is being acknowledged', async () => {
  const job = Promise.withResolvers();
  fetch
    .mockReturnValueOnce(job.promise)
    .mockResolvedValueOnce(response({ preferred_currency: 'LYD' }));
  const sync = createPreferenceSync('member-race', () => {});
  sync.stage({ preferredCurrency: 'USD' });
  const first = sync.sync();
  sync.stage({ preferredCurrency: 'LYD' });
  const second = sync.sync();
  job.resolve(response({ preferred_currency: 'USD' }));
  await Promise.all([first, second]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(sync.pending()).toEqual({});
  sync.close();
});
it('does not publish a stale error after account change while saving a preference', async () => {
  const job = Promise.withResolvers();
  fetch.mockReturnValueOnce(job.promise);
  const status = vi.fn();
  const sync = createPreferenceSync('former-session', status);
  sync.stage({ preferredCountry: 'LY' });
  const request = sync.sync();
  sync.close();
  job.reject(new Error('cancelled'));
  await request;
  expect(status).not.toHaveBeenCalledWith('error');
});
it('preserves pending customer edits if the account goes offline during refresh', async () => {
  const job = Promise.withResolvers();
  fetch.mockReturnValueOnce(job.promise);
  const status = vi.fn();
  const sync = createCustomerSync('offline-buyer', empty, { status, apply: vi.fn() });
  sync.stage({ ...empty, wishlist: ['item'] });
  const request = sync.sync();
  offline();
  job.reject(new Error('offline'));
  await expect(request).rejects.toThrow('offline');
  expect(status).toHaveBeenLastCalledWith('offline');
  expect(pendingCustomerEdits('offline-buyer').edits).toHaveLength(1);
  sync.close();
});
it('uses storage messages without a channel or a UUID implementation', () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('crypto', {});
  const receive = vi.fn();
  const a = createChannel('example', () => {}),
    b = createChannel('example', receive);
  const m = a.post('currency', 'LYD');
  expect(m.messageId).toBeTruthy();
  for (let j = 0; j < 2; j++)
    window.dispatchEvent(
      new StorageEvent('storage', { key: '__bc__:example', newValue: JSON.stringify(m) }),
    );
  expect(receive).toHaveBeenCalledTimes(1);
  a.close();
  b.close();
});
it('accepts a legacy recently viewed entry but ignores records without a product key', () => {
  expect(sameCustomerList('recentlyViewed', ['p'], [{ id: 'p' }])).toBe(true);
  const card = { key: 'x', id: 'x', tags: [{ a: 1, b: 2 }] };
  expect(sameCustomerList('cart', [card], [{ ...card, tags: [{ b: 2, a: 1 }] }])).toBe(true);
  expect(
    reconcileCustomerEdits({ wishlist: [] }, { wishlist: [{}, 'x'] }, { wishlist: ['other'] })
      .wishlist,
  ).toEqual(['x', 'other']);
  expect(
    mergeIdLists([{ id: 'z' }, { id: 'p', updatedAt: '2025-05-01' }]).map((x) => x.id),
  ).toEqual(['p', 'z']);
});
it('keeps a signed out customer from initiating a profile request', async () => {
  expect(await fetchProfile(null)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
it('rejects a save without the requested default address flag', async () => {
  fetch.mockImplementation(async (_, options) => {
    const body = JSON.parse(options.body);
    return response({ id: body.id, ...body.value, is_default: false });
  });
  const input = {
    isDefault: true,
    firstName: 'Test',
    lastName: 'Buyer',
    addressLine1: 'Local',
    city: 'Tripoli',
    country: 'LY',
    postalCode: '00000',
    region: 'Tripoli',
  };
  await expect(saveAddress('uid', input, 'old')).rejects.toThrow('address_save_unconfirmed');
});
