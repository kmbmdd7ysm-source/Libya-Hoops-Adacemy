import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  checkoutAttempt,
  cashOrderIdentity,
  completeCheckoutAttempt,
  prepareCheckoutSignIn,
  readCheckoutCart,
  saveCheckoutDraft,
  readCheckoutDraft,
} from '../src/services/checkoutSession';
import { readScoped, writeScoped } from '../src/services/sync/storage';
import { createCustomerSync } from '../src/services/sync/customerSync';
import { pendingCustomerEdits } from '../src/services/sync/customerEdits';
import { fetchCloudState, upsertCloudState } from '../src/services/sync/cloudState';

vi.mock('../src/services/sync/cloudState', () => ({
  fetchCloudState: vi.fn(),
  upsertCloudState: vi.fn(),
}));

const request = { sku: 'sample', address: 'private address', quantity: 1 };
const alternate = { ...request, quantity: 2 };
const line = (quantity) => ({ id: 'shirt', key: 'shirt:medium', quantity });
const remote = { version: 4, cart: [line(1)], wishlist: [], compare: [], recentlyViewed: [] };
const customer = () => createCustomerSync('member', remote, { apply: vi.fn(), status: vi.fn() });

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', undefined);
  fetchCloudState.mockResolvedValue(remote);
  upsertCloudState.mockResolvedValue({ version: 5 });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sessionStorage.clear();
  localStorage.clear();
});

it('recovers both outstanding purchases after the user temporarily changes the cart without IndexedDB', async () => {
  const original = await checkoutAttempt(request, 'buyer');
  const second = await checkoutAttempt(alternate, 'buyer', original);
  expect(second.id).not.toBe(original.id);
  expect((await checkoutAttempt(request, 'buyer', second)).id).toBe(original.id);
  expect(await completeCheckoutAttempt('buyer', original)).toBe(true);
  expect((await checkoutAttempt(alternate, 'buyer')).id).toBe(second.id);
  expect(sessionStorage.getItem('lha-checkout-attempt:buyer')).not.toContain(request.address);
});

it('does not let a late receipt replace a newer outstanding checkout without IndexedDB', async () => {
  const first = await checkoutAttempt(request, 'late');
  await completeCheckoutAttempt('late', first);
  const next = await checkoutAttempt(request, 'late');
  const late = await checkoutAttempt(request, 'late', first);
  expect(late.id).toBe(first.id);
  expect(await completeCheckoutAttempt('late', late)).toBe(false);
  expect((await checkoutAttempt(request, 'late')).id).toBe(next.id);
});

it('retains an ambiguous attempt through a remount in the same tab when both storage APIs fail', async () => {
  const error = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('Quota');
  });
  const a = await checkoutAttempt(request, 'offline');
  const b = await checkoutAttempt(request, 'other');
  expect(a.id).not.toBe(b.id);
  expect((await checkoutAttempt(request, 'offline')).id).toBe(a.id);
  error.mockRestore();
  expect((await checkoutAttempt(request, 'other')).id).toBe(b.id);
  expect(await completeCheckoutAttempt('offline', a)).toBe(true);
  expect((await checkoutAttempt(request, 'offline')).id).not.toBe(a.id);
});

async function put(key, value) {
  const open = indexedDB.open('lha-checkout', 1);
  await new Promise((resolve, reject) => {
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const transaction = open.result.transaction('attempts', 'readwrite');
      transaction.objectStore('attempts').put(value, key);
      transaction.oncomplete = () => {
        open.result.close();
        resolve();
      };
      transaction.onabort = () => reject(transaction.error);
    };
  });
}

it('repairs a cross-account IndexedDB pointer without consuming the other account attempt', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const a = await checkoutAttempt(request, 'alice', null, null, request);
  const b = await checkoutAttempt(request, 'bob', null, null, request);
  await put(
    'lha-checkout-attempt:bob:cod:' + b.intent,
    'lha-checkout-attempt:alice:' + a.signature,
  );
  const next = await checkoutAttempt(request, 'bob', null, null, request);
  expect(next.id).toBe(b.id);
  expect(await completeCheckoutAttempt('bob', next)).toBe(true);
  expect((await checkoutAttempt(request, 'alice', null, null, request)).id).toBe(a.id);
});

it('repairs an unusable stored attempt instead of replaying an invalid order key forever', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const a = await checkoutAttempt(request, 'corrupt');
  sessionStorage.setItem('lha-checkout-attempt:corrupt', JSON.stringify({ ...a, id: 'broken' }));
  await put('lha-checkout-attempt:corrupt:' + a.signature, { active: 'broken' });
  const recovered = await checkoutAttempt(request, 'corrupt');
  expect(recovered.id).toMatch(/^[0-9a-f-]{36}$/);
  expect((await checkoutAttempt(request, 'corrupt')).id).toBe(recovered.id);
});

it('keeps the original account quantity for replay when guest transfer journaling temporarily fails', async () => {
  writeScoped('lha-cart', null, [line(3)]);
  writeScoped('lha-cart', 'member', [line(1)]);
  prepareCheckoutSignIn();
  const write = Storage.prototype.setItem;
  const block = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key.startsWith('lha-customer-edit-')) throw Error('quota');
    write.call(this, key, value);
  });
  readCheckoutCart('member');
  block.mockRestore();
  expect(readCheckoutCart('member')).toEqual([line(3)]);
  await customer().sync();
  expect(upsertCloudState).toHaveBeenCalledWith(
    'member',
    expect.objectContaining({ cart: [line(3)] }),
    expect.anything(),
  );
});

it.each(['lha-cart:guest', 'lha-cart:user:member'])(
  'does not clear either cart on a failed read of %s',
  (key) => {
    writeScoped('lha-cart', null, [line(3)]);
    writeScoped('lha-cart', 'member', [line(1)]);
    prepareCheckoutSignIn();
    const read = Storage.prototype.getItem;
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (name) {
      if (name === key) throw Error('locked');
      return read.call(this, name);
    });
    readCheckoutCart('member');
    blocked.mockRestore();
    expect(readScoped('lha-cart', null, [])).toEqual([line(3)]);
    expect(readScoped('lha-cart', 'member', [])).toEqual([line(1)]);
    expect(readCheckoutCart('member')).toEqual([line(3)]);
  },
);

it.each([{ cart: 'unreadable' }, { cart: [null] }, { wishlist: null }])(
  'preserves the central cart and journal if queued data is malformed %j',
  async (payload) => {
    const key = 'lha-customer-edit-v1:member:damaged';
    localStorage.setItem(
      key,
      JSON.stringify({ id: 'damaged', base: { cart: [line(1)] }, payload }),
    );
    await expect(customer().sync()).rejects.toThrow('Invalid customer state');
    expect(upsertCloudState).not.toHaveBeenCalled();
    expect(pendingCustomerEdits('member').edits).toHaveLength(1);
  },
);

it('recognizes a committed receipt in IndexedDB from another tab after the quote changed', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const first = await checkoutAttempt(request, 'closed', null, null, request);
  await put('lha-checkout-attempt:closed:' + first.signature, { completed: first.id });
  const next = await checkoutAttempt({ ...request, price: 12 }, 'closed', first, null, request);
  expect(next.id).toBe(first.id);
  expect(await completeCheckoutAttempt('closed', next)).toBe(false);
  expect((await checkoutAttempt(request, 'closed', null, null, request)).id).not.toBe(first.id);
});

it('retains a legacy request signature after a quote migration without replaying a different intention', async () => {
  const legacy = await checkoutAttempt(request, 'legacy');
  const migrated = await checkoutAttempt(
    { ...request, currency: 'USD' },
    'legacy',
    null,
    request,
    request,
  );
  expect(migrated.id).toBe(legacy.id);
  const second = await checkoutAttempt(alternate, 'legacy', migrated, request, alternate);
  expect(second.id).not.toBe(legacy.id);
});

it('rejects a missing edited field rather than silently deleting its original list', async () => {
  localStorage.setItem(
    'lha-customer-edit-v1:member:partial',
    JSON.stringify({
      id: 'partial',
      base: { cart: [line(1)] },
      payload: {},
    }),
  );
  await expect(customer().sync()).rejects.toThrow('Invalid customer state');
  expect(upsertCloudState).not.toHaveBeenCalled();
});

it('bounds in-memory fallback records and never persists raw customer details', async () => {
  const block = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('Quota');
  });
  const oldest = await checkoutAttempt(request, 'volatile-0');
  for (let index = 1; index <= 8; index++) await checkoutAttempt(request, 'volatile-' + index);
  block.mockRestore();
  expect((await checkoutAttempt(request, 'volatile-0')).id).not.toBe(oldest.id);
  for (let quantity = 1; quantity <= 9; quantity++)
    await checkoutAttempt({ ...request, quantity }, 'bounded');
  const saved = sessionStorage.getItem('lha-checkout-attempt:bounded');
  expect(saved).not.toContain(request.address);
  expect(JSON.parse(saved).older).toHaveLength(7);
});

it('recovers from a transaction blocked after IndexedDB opens without creating a different ID', async () => {
  const first = await checkoutAttempt(request, 'stalled');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const started = Promise.withResolvers();
  const abort = vi.fn();
  const close = vi.fn();
  const db = {
    close,
    transaction() {
      started.resolve();
      return { abort, objectStore: () => ({ get: () => ({}) }) };
    },
  };
  vi.stubGlobal('indexedDB', {
    open: () => {
      const open = { result: db };
      queueMicrotask(() => open.onsuccess());
      return open;
    },
  });
  const pending = checkoutAttempt(request, 'stalled');
  await started.promise;
  await vi.advanceTimersByTimeAsync(4100);
  expect(abort).toHaveBeenCalledOnce();
  expect((await pending).id).toBe(first.id);
  expect(close).toHaveBeenCalledOnce();
});

it('shares the same intent if two IndexedDB opens are rejected after both have started', async () => {
  const opens = [];
  const pending = Promise.withResolvers();
  vi.stubGlobal('indexedDB', {
    open() {
      const open = {};
      opens.push(open);
      if (opens.length === 2) pending.resolve();
      return open;
    },
  });
  const attempts = [request, { ...request, price: 10 }].map((body) =>
    checkoutAttempt(body, 'overlap', null, null, request),
  );
  await pending.promise;
  for (const open of opens) open.onerror();
  const [a, b] = await Promise.all(attempts);
  expect(a.id).toBe(b.id);
  expect(a.signature).toBe(b.signature);
});

it('discards malformed or unrelated draft fields only in the matching checkout scope', () => {
  saveCheckoutDraft('member', { firstName: 'example' });
  saveCheckoutDraft(null, { firstName: 'guest' });
  saveCheckoutDraft(null, { city: 42, token: 'unused' });
  expect(readCheckoutDraft(null)).toBeNull();
  expect(readCheckoutDraft('member')).toEqual({ firstName: 'example' });
});

const codRequest = (firstName, unitPrice = 20, city = 'Tripoli') => ({
  customer: { name: firstName + ' Saleh', email: 'buyer@example.invalid' },
  shipping: { firstName, lastName: 'Saleh', line1: 'Example', city, country: 'LY' },
  items: [{ sku: 'TEE', quantity: 1, unitPrice }],
});
const retryCod = (body, uid = 'recipient') =>
  checkoutAttempt(body, uid, null, null, cashOrderIdentity(body));

it('uses the same delivery name across autofill spacing changes without merging different recipients or destinations', async () => {
  const first = codRequest('Ali  ');
  expect(cashOrderIdentity(first)).toEqual(cashOrderIdentity(codRequest('Ali')));
  const attempt = await retryCod(first);
  expect((await retryCod(codRequest('Ali', 21))).id).toBe(attempt.id);
  expect((await retryCod(codRequest('Ala'))).id).not.toBe(attempt.id);
  const mismatch = codRequest('Ali');
  mismatch.customer.name = 'Ala Saleh';
  expect((await retryCod(mismatch)).id).not.toBe(attempt.id);
  expect(cashOrderIdentity(codRequest('Ali Ahmed'))).not.toEqual(
    cashOrderIdentity(codRequest('Ali  Ahmed')),
  );
  expect((await retryCod(codRequest('Ali', 20, 'Benghazi'))).id).not.toBe(attempt.id);
  expect((await retryCod(codRequest('Ali'), 'other-recipient')).id).not.toBe(attempt.id);
});

it.each([
  ['browser database', true, 'Ali ', 'Ali'],
  ['browser database with unchanged form', true, 'Ali  ', 'Ali  '],
  ['session fallback', false, 'Ali ', 'Ali'],
  ['session fallback with unchanged form', false, 'Ali  ', 'Ali  '],
])(
  'recovers the pre-normalization order after repricing via %s',
  async (_, useDb, before, after) => {
    if (useDb) vi.stubGlobal('indexedDB', new IDBFactory());
    const form = codRequest(before);
    const legacy = { ...cashOrderIdentity(form), name: form.customer.name };
    const a = await checkoutAttempt(form, 'recipient', null, null, legacy);
    if (useDb) sessionStorage.clear();
    const recovered = await retryCod(codRequest(after, 25));
    expect(recovered.id).toBe(a.id);
    expect(recovered.signature).toBe(a.signature);
    if (useDb) sessionStorage.clear();
    expect((await retryCod(codRequest('Ali', 24))).id).toBe(a.id);
    expect(await completeCheckoutAttempt('recipient', recovered)).toBe(true);
    expect((await retryCod(codRequest('Ali', 24))).id).not.toBe(a.id);
  },
);

it.each([
  undefined,
  { firstName: 'Ali', lastName: 'Other' },
  { firstName: 'Ala', lastName: 'Saleh' },
])(
  'never guesses an old name digest when original shipping details do not match %#',
  async (shipping) => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const form = codRequest('Ali ');
    const intent = cashOrderIdentity(form);
    const older = await checkoutAttempt(form, 'recipient', null, null, {
      ...intent,
      name: form.customer.name,
    });
    sessionStorage.clear();
    const changed = await checkoutAttempt(
      { ...codRequest('Ali', 22), shipping },
      'recipient',
      null,
      null,
      intent,
    );
    expect(changed.id).not.toBe(older.id);
  },
);
