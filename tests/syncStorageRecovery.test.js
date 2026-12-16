import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import {
  checkoutAttempt,
  completeCheckoutAttempt,
  prepareCheckoutSignIn,
  readCheckoutCart,
} from '../src/services/checkoutSession';
import { createCustomerSync } from '../src/services/sync/customerSync';
import { fetchCloudState, upsertCloudState } from '../src/services/sync/cloudState';
import {
  acknowledgeCustomerEdits,
  pendingCustomerEdits,
  rememberCustomerEdit,
} from '../src/services/sync/customerEdits';
import { createChannel, readScoped, writeScoped } from '../src/services/sync/storage';

vi.mock('../src/services/sync/cloudState', () => ({
  fetchCloudState: vi.fn(),
  upsertCloudState: vi.fn(),
}));

const request = { sku: 'tee', quantity: 1 };
const cart = [{ id: 'tee', key: 'tee-M', quantity: 2 }];
const empty = { cart: [], compare: [], recentlyViewed: [], wishlist: [] };
function account() {
  return createCustomerSync('buyer', empty, { apply: vi.fn(), status: vi.fn() });
}
function denyEditWrites() {
  const set = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key.startsWith('lha-customer-edit-v1:')) throw new Error('Quota exceeded');
    return set.call(this, key, value);
  });
}

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', undefined);
  fetchCloudState.mockResolvedValue({ ...empty, version: 1 });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

it('binds a stalled guest transfer to the first login until its edit can be saved', () => {
  writeScoped('lha-cart', null, cart);
  prepareCheckoutSignIn();
  const quota = denyEditWrites();
  expect(readCheckoutCart('alice')).toEqual(cart);
  quota.mockRestore();
  expect(readCheckoutCart('bob')).toEqual([]);
  expect(pendingCustomerEdits('bob').edits).toEqual([]);
  expect(readScoped('lha-cart', null, [])).toEqual(cart);
  expect(readCheckoutCart('alice')).toEqual(cart);
  expect(pendingCustomerEdits('alice').edits).toHaveLength(1);
  expect(readScoped('lha-cart', null, [])).toEqual([]);
});

it('persists volatile edits once storage recovers, independently per account', () => {
  const quota = denyEditWrites();
  for (const owner of ['alice', 'bob']) rememberCustomerEdit(owner, empty, { ...empty, cart });
  const initial = pendingCustomerEdits('alice');
  quota.mockRestore();
  expect(pendingCustomerEdits('alice')).toEqual(initial);
  expect(localStorage.length).toBe(1);
  expect(JSON.parse(localStorage.getItem(localStorage.key(0)))).toEqual(initial.edits[0]);
  expect(pendingCustomerEdits('alice').edits).toHaveLength(1);
  acknowledgeCustomerEdits('alice', initial);
  expect(localStorage.length).toBe(0);
  const other = pendingCustomerEdits('bob');
  expect(other.edits[0].payload.cart).toEqual(cart);
  acknowledgeCustomerEdits('bob', other);
});

it('isolates a previous checkout reference across guest and account switches', async () => {
  const guest = await checkoutAttempt(request, null);
  const alice = await checkoutAttempt(request, 'alice', guest);
  const bob = await checkoutAttempt(request, 'bob', alice);
  expect(new Set([guest.id, alice.id, bob.id]).size).toBe(3);
  expect((await checkoutAttempt(request, 'alice', bob)).id).toBe(alice.id);
  expect(await completeCheckoutAttempt('alice', bob)).toBe(false);
  expect(await completeCheckoutAttempt('bob', bob)).toBe(true);
});

it('allows only one cart deduction for repeated confirmations when IndexedDB fails', async () => {
  const old = await checkoutAttempt(request, null);
  const duplicate = await checkoutAttempt(request, null);
  expect(duplicate.id).toBe(old.id);
  expect(await Promise.all([old, duplicate].map((a) => completeCheckoutAttempt(null, a)))).toEqual([
    true,
    false,
  ]);
  const next = await checkoutAttempt(request, null);
  expect(next.id).not.toBe(old.id);
  expect(await completeCheckoutAttempt(null, old)).toBe(false);
  expect((await checkoutAttempt(request, null)).id).toBe(next.id);
});

it('retires the original database attempt on recovery after a confirmed fallback', async () => {
  const database = new IDBFactory();
  vi.stubGlobal('indexedDB', database);
  const old = await checkoutAttempt(request, 'alice');
  vi.stubGlobal('indexedDB', undefined);
  expect(await completeCheckoutAttempt('alice', old)).toBe(true);
  vi.stubGlobal('indexedDB', database);
  const fresh = await checkoutAttempt(request, 'alice');
  expect(fresh.id).not.toBe(old.id);
  expect(await completeCheckoutAttempt('alice', old)).toBe(false);
  expect(await completeCheckoutAttempt('alice', fresh)).toBe(true);
});

it('uses central revision checks if Web Locks are unavailable in private mode', async () => {
  const locks = { request: vi.fn().mockRejectedValue(new DOMException('Denied', 'SecurityError')) };
  vi.stubGlobal('navigator', { onLine: true, locks });
  const client = account();
  client.stage({ ...empty, cart });
  upsertCloudState.mockResolvedValue({ version: 2 });
  await client.sync();
  expect(fetchCloudState).toHaveBeenCalledTimes(1);
  expect(upsertCloudState).toHaveBeenCalledWith(
    'buyer',
    { ...empty, cart, version: 2 },
    client.signal,
  );
  client.close();
});

it('does not start an unlocked sync after closing an account waiting on a lock', async () => {
  const waiting = Promise.withResolvers();
  vi.stubGlobal('navigator', { onLine: true, locks: { request: () => waiting.promise } });
  const client = account();
  const run = client.sync();
  client.close();
  waiting.reject(new DOMException('Closed', 'AbortError'));
  await run;
  expect(fetchCloudState).not.toHaveBeenCalled();
});

it('does not replay an operation whose callback already ran under the lock', async () => {
  vi.stubGlobal('navigator', { onLine: true, locks: { request: (_key, _options, run) => run() } });
  fetchCloudState.mockRejectedValueOnce(new Error('Unavailable'));
  const client = account();
  await expect(client.sync()).rejects.toThrow('Unavailable');
  expect(fetchCloudState).toHaveBeenCalledTimes(1);
  client.close();
});

it('drains a queued edit made while Web Locks releases the previous callback', async () => {
  const drained = Promise.withResolvers();
  const release = Promise.withResolvers();
  const locks = {
    request: vi.fn(async (_key, _options, run) => {
      await run();
      drained.resolve();
      await release.promise;
    }),
  };
  vi.stubGlobal('navigator', { onLine: true, locks });
  const client = account();
  const first = client.sync();
  await drained.promise;
  client.stage({ ...empty, cart });
  upsertCloudState.mockResolvedValue({ version: 2 });
  expect(client.sync()).toBe(first);
  release.resolve();
  await first;
  expect(locks.request).toHaveBeenCalledTimes(2);
  expect(upsertCloudState).toHaveBeenCalledExactlyOnceWith(
    'buyer',
    { ...empty, cart, version: 2 },
    client.signal,
  );
  expect(pendingCustomerEdits('buyer').edits).toEqual([]);
  client.close();
});

it('keeps incoming messages deduplicated during extended local activity', () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const receive = vi.fn();
  const channel = createChannel('extended', receive);
  const deliver = (messageId) =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:extended',
        newValue: JSON.stringify({ originTabId: 'remote', messageId }),
      }),
    );
  try {
    deliver('first');
    for (let i = 0; i < 251; i++) channel.post('cart', []);
    deliver('second');
    deliver('first');
    expect(receive).toHaveBeenCalledTimes(2);
  } finally {
    channel.close();
  }
});

it('does not persist unchanged snapshots or updates from a closed account', () => {
  const client = account();
  expect(client.stage({ ...empty })).toBe(false);
  client.close();
  expect(client.stage({ ...empty, cart })).toBe(false);
  expect(pendingCustomerEdits('buyer').edits).toEqual([]);
});

it('confirms a fresh fallback order after an older identical order finished in IndexedDB', async () => {
  const db = new IDBFactory();
  vi.stubGlobal('indexedDB', db);
  const old = await checkoutAttempt(request, 'alice');
  expect(await completeCheckoutAttempt('alice', old)).toBe(true);
  vi.stubGlobal('indexedDB', undefined);
  const next = await checkoutAttempt(request, 'alice');
  expect(next.id).not.toBe(old.id);
  vi.stubGlobal('indexedDB', db);
  expect(await completeCheckoutAttempt('alice', next)).toBe(true);
  expect(await completeCheckoutAttempt('alice', next)).toBe(false);
  expect(await completeCheckoutAttempt('alice', old)).toBe(false);
});

it('discards a mismatched saved scope but still recovers a legacy per-user key', async () => {
  const old = await checkoutAttempt(request, 'alice');
  const bobKey = 'lha-checkout-attempt:bob';
  sessionStorage.setItem(bobKey, JSON.stringify(old));
  const bob = await checkoutAttempt(request, 'bob');
  expect(bob.id).not.toBe(old.id);
  sessionStorage.setItem(bobKey, JSON.stringify({ id: bob.id, signature: bob.signature }));
  expect((await checkoutAttempt(request, 'bob')).id).toBe(bob.id);
});

it('never transfers the guest bag to a later account when session storage cannot bind the first login', () => {
  writeScoped('lha-cart', null, cart);
  prepareCheckoutSignIn();
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  expect(readCheckoutCart('alice')).toEqual([]);
  write.mockRestore();
  expect(readCheckoutCart('bob')).toEqual([]);
  expect(pendingCustomerEdits('bob').edits).toEqual([]);
  expect(readScoped('lha-cart', null, [])).toEqual(cart);
  expect(sessionStorage.getItem('lha-checkout-sign-in')).toBeNull();
  expect(readCheckoutCart('alice')).toEqual(cart);
  expect(readScoped('lha-cart', null, [])).toEqual([]);
});

it('keeps recent completion markers within their tab-local memory bound', async () => {
  // Pure in-memory fixture IDs only, with no checkout, network or IndexedDB writes.
  const completion = (id) =>
    completeCheckoutAttempt(null, { scope: 'guest', signature: 'fixture', id });
  for (let index = 0; index <= 250; index++) {
    expect(await completion('fixture-' + index)).toBe(true);
  }
  expect(await completion('fixture-250')).toBe(false);
  expect(await completion('fixture-1')).toBe(false);
  expect(await completion('fixture-0')).toBe(true);
});

it('keeps a late answer linked to the original COD after a second purchase with the same cart', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const intent = { sku: 'tee', quantity: 1 };
  const attempt = (prior) => checkoutAttempt(request, 'alice', prior, undefined, intent);
  const first = await attempt();
  expect(await completeCheckoutAttempt('alice', first)).toBe(true);
  const second = await attempt();
  expect(second.id).not.toBe(first.id);
  const late = await attempt(first);
  expect(late.id).toBe(first.id);
  expect(await completeCheckoutAttempt('alice', late)).toBe(false);
  expect((await attempt()).id).toBe(second.id);
});

it('recovers the original journal offline, even after another denied checkpoint, without touching another owner', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const quota = denyEditWrites();
  const client = account();
  client.stage({ ...empty, cart });
  rememberCustomerEdit('other', empty, { ...empty, cart });
  const batch = pendingCustomerEdits('buyer');
  const key = 'lha-customer-edit-v1:buyer:' + batch.edits[0].id;
  await client.sync();
  expect(localStorage.getItem(key)).toBeNull();
  quota.mockRestore();
  await client.sync();
  expect(JSON.parse(localStorage.getItem(key))).toEqual(batch.edits[0]);
  expect(localStorage.length).toBe(1);
  await client.sync();
  expect(pendingCustomerEdits('buyer')).toEqual(batch);
  expect(fetchCloudState).not.toHaveBeenCalled();
  expect(upsertCloudState).not.toHaveBeenCalled();
  acknowledgeCustomerEdits('buyer', batch);
  acknowledgeCustomerEdits('other', pendingCustomerEdits('other'));
  client.close();
});

it('checkpoints before backgrounding without a network write and ignores closed sessions', () => {
  const client = account();
  const first = denyEditWrites();
  client.stage({ ...empty, cart });
  first.mockRestore();
  client.checkpoint();
  expect(JSON.parse(localStorage.getItem(localStorage.key(0))).payload.cart).toEqual(cart);
  const second = denyEditWrites();
  client.stage({ ...empty, cart: [] });
  second.mockRestore();
  client.close();
  client.checkpoint();
  expect(localStorage.length).toBe(1);
  expect(fetchCloudState).not.toHaveBeenCalled();
  expect(upsertCloudState).not.toHaveBeenCalled();
  acknowledgeCustomerEdits('buyer', pendingCustomerEdits('buyer'));
});
