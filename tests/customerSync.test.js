import { describe, beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createCustomerSync, planStateWrite } from '../src/services/sync/customerSync';
import {
  pendingCustomerEdits,
  rememberPurchase,
  rememberClear,
  bindClear,
  discardCustomerEdits,
} from '../src/services/sync/customerEdits';
import { applyPurchase, deductPurchase } from '../src/services/sync/customerSnapshot';
import { fetchCloudState, upsertCloudState } from '../src/services/sync/cloudState';
import { enqueueMutation, queueRead } from '../src/services/sync/offlineQueue';
import { prepareCheckoutSignIn, readCheckoutCart } from '../src/services/checkoutSession';
import { writeScoped, readScoped } from '../src/services/sync/storage';
vi.mock('../src/services/sync/cloudState', () => ({
  fetchCloudState: vi.fn(),
  upsertCloudState: vi.fn(),
}));

const snapshot = (overrides = {}) => ({
  cart: [],
  wishlist: [],
  compare: [],
  recentlyViewed: [],
  ...overrides,
});
const line = (quantity = 1) => ({ id: 'tee', key: 'tee-M', quantity });
function mount(initial = snapshot(), uid = 'one') {
  const apply = vi.fn(),
    status = vi.fn();
  return { ...createCustomerSync(uid, initial, { apply, status }), apply, status };
}
function deferred() {
  let resolve;
  const promise = new Promise((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
let central;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.resetAllMocks();
  central = snapshot({ version: 1 });
  fetchCloudState.mockImplementation(async () => structuredClone(central));
  upsertCloudState.mockImplementation(async (_uid, state) => {
    if (state.version !== central.version + 1)
      throw Object.assign(new Error('Conflict'), { status: 409 });
    central = structuredClone(state);
    return { version: state.version };
  });
});
afterEach(() => vi.restoreAllMocks());

it('applies the explicit guest quantity and training tier to an uncached remote bag', async () => {
  const basic = { type: 'training', id: 'ot1', key: 'ot1:basic', quantity: 1 };
  const full = { ...basic, key: 'ot1:full' };
  central.cart = [line(), basic];
  writeScoped('lha-cart', null, [line(3), full]);
  prepareCheckoutSignIn();
  readCheckoutCart('one');
  await mount().sync();
  expect(central.cart).toEqual([line(3), full]);
  expect(pendingCustomerEdits('one').edits).toHaveLength(0);
});

it('acknowledges one confirmed purchase after a concurrent increment and lost response', async () => {
  const receipt = 'LH-ORD-0000009';
  central.cart = [line()];
  expect(rememberPurchase('one', receipt, [line()], central.cart)).toBe(true);
  const client = mount(snapshot({ cart: [line()] }));
  client.stage(snapshot(), true);
  upsertCloudState
    .mockImplementationOnce(async () => {
      central = { ...central, cart: [line(2)], version: 2 };
      throw Object.assign(Error('other device'), { status: 409 });
    })
    .mockImplementationOnce(async (_id, state) => {
      central = structuredClone(state);
      throw Error('lost');
    });
  await expect(client.sync()).rejects.toThrow('lost');
  expect(central.cart).toEqual([line()]);
  expect(central.purchaseReceipts).toEqual([receipt]);
  await client.sync();
  expect(central.cart).toEqual([line()]);
  expect(upsertCloudState).toHaveBeenCalledTimes(2);
  expect(pendingCustomerEdits('one').edits).toEqual([]);
});

it('reopens a new offline account with one already locally applied purchase', async () => {
  central = { version: 0 };
  rememberPurchase('one', 'LH-ORD-0000007', [line()], [line(3)]);
  await mount(snapshot({ cart: [line(2)] })).sync();
  expect(central.cart).toEqual([line(2)]);
  expect(central.purchaseReceipts).toEqual(['LH-ORD-0000007']);
});

it('deducts at most the confirmed number of units even in a legacy duplicate bag', () => {
  expect(deductPurchase([line(), line()], [line(), line(2), { ...line(), key: 'other' }])).toEqual([
    line(),
    { ...line(), key: 'other' },
  ]);
  expect(deductPurchase([null, line(-1)], [line()])).toEqual([line()]);
  for (const purchase of [
    { number: 'bad' },
    ...[null, [], [{}], [null], [line(-1)]].map((lines) => ({ number: 'LH-ORD-1234567', lines })),
  ])
    expect(() => applyPurchase(central, purchase)).toThrow('purchase');
});

it('never applies a delayed account receipt to a replacement with the same SKU and quantity', async () => {
  const old = { ...line(), cartGeneration: 'original' };
  const current = { ...line(), cartGeneration: 'replacement' };
  central.cart = [current];
  rememberPurchase('one', 'LH-ORD-0000724', [old], [old]);
  await mount().sync();
  expect(central.cart).toEqual([current]);
  expect(central.purchaseReceipts).toEqual(['LH-ORD-0000724']);
  expect(deductPurchase([line()], [current])).toEqual([current]);
  expect(deductPurchase([old], [{ ...old, quantity: 2 }])).toEqual([old]);
});

it('binds clear to the first revision and preserves subsequent additions through retries', async () => {
  central.wishlist = [
    'old',
    { id: 're-added', updatedAt: new Date(0).toISOString() },
    { id: 'new', updatedAt: new Date(Date.now() + 60000).toISOString() },
  ];
  central.recentlyViewed = [{ id: 'seen', viewedAt: new Date(0).toISOString() }];
  const client = mount();
  client.clearPersonalization();
  upsertCloudState.mockImplementationOnce(async () => {
    central = {
      ...central,
      wishlist: [
        'old',
        central.wishlist[2],
        'other-device',
        { id: 're-added', updatedAt: new Date().toISOString() },
      ],
      version: 2,
    };
    throw Object.assign(Error('other device'), { status: 409 });
  });
  await client.sync();
  expect(central.wishlist).toEqual([
    expect.objectContaining({ id: 'new' }),
    'other-device',
    expect.objectContaining({ id: 're-added' }),
  ]);
  expect(central.recentlyViewed).toEqual([]);
});

it('can purge only one owner’s memory-only clear when persistence was denied', () => {
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  rememberClear('one');
  rememberClear('two');
  bindClear('one', pendingCustomerEdits('one').edits[0], {});
  discardCustomerEdits('one');
  expect(pendingCustomerEdits('one').edits).toEqual([]);
  expect(pendingCustomerEdits('two').edits).toHaveLength(1);
  discardCustomerEdits('two');
  full.mockRestore();
});

it('does not truncate line 100 or stall independent list writes, and resumes at 99 lines', async () => {
  const cart = Array.from({ length: 100 }, (_, i) => ({ ...line(), key: 'size:' + i }));
  const client = mount();
  client.stage(snapshot({ cart }));
  client.stage(snapshot({ cart, wishlist: ['saved'] }));
  await client.sync();
  expect(central.wishlist).toEqual(['saved']);
  expect(central.cart).toHaveLength(0);
  expect(pendingCustomerEdits('one').edits).toHaveLength(1);
  expect(client.status).toHaveBeenLastCalledWith('error');
  await client.sync();
  expect(upsertCloudState).toHaveBeenCalledTimes(1);
  client.stage(snapshot({ cart: cart.slice(0, 99), wishlist: ['saved'] }));
  await client.sync();
  expect(central.cart).toHaveLength(99);
  expect(pendingCustomerEdits('one').edits).toEqual([]);
});

it('re-reads exactly once when an oversized edit is corrected during a partial write', async () => {
  const wishlist = Array.from({ length: 257 }, (_, i) => String(i));
  const client = mount();
  client.stage(snapshot({ wishlist }));
  client.stage(snapshot({ wishlist, compare: ['item'] }));
  upsertCloudState.mockImplementationOnce(async (_id, state) => {
    central = structuredClone(state);
    client.stage(snapshot({ wishlist: wishlist.slice(0, 256), compare: ['item'] }));
    void client.sync();
    return { version: state.version };
  });
  await client.sync();
  expect(central.wishlist).toEqual(wishlist.slice(0, 256));
  expect(central.compare).toEqual(['item']);
  expect(fetchCloudState).toHaveBeenCalledTimes(2);
  expect(upsertCloudState).toHaveBeenCalledTimes(2);
  expect(pendingCustomerEdits('one').edits).toEqual([]);
});

it('retains an oversized cold-start account in the journal even after a partial import', async () => {
  central = { version: 0 };
  const wishlist = Array.from({ length: 257 }, (_, i) => String(i));
  const client = mount(snapshot({ wishlist, compare: ['saved'] }));
  await client.sync();
  expect(central.compare).toEqual(['saved']);
  expect(central.wishlist).toEqual([]);
  expect(pendingCustomerEdits('one').edits[0].payload.wishlist).toEqual(wishlist);
});

it('matches the 80000-byte wire limit including Arabic and preserves the central purchase receipts', () => {
  const model = snapshot({ version: 2, cart: [{ ...line(), name: 'كرة السلة' }] });
  const padding = 80000 - new TextEncoder().encode(JSON.stringify(model)).length;
  model.cart[0].name += 'a'.repeat(padding);
  expect(planStateWrite(central, model).deferred.size).toBe(0);
  model.cart[0].name += 'ب';
  expect([...planStateWrite(central, model).deferred]).toEqual(['cart']);
  central.purchaseReceipts = ['LH-ORD-0000007'];
  expect(planStateWrite(central, model).state.purchaseReceipts).toEqual(central.purchaseReceipts);
  const oversized = snapshot({ version: 1, cart: model.cart });
  expect(() => planStateWrite(oversized, oversized)).toThrow('central limit');
  expect(
    planStateWrite(central, snapshot({ wishlist: ['a'.repeat(80000)] })).deferred.has('wishlist'),
  ).toBe(true);
  expect(planStateWrite({ version: 0 }, { cart: model.cart }).state.cart).toEqual([]);
});

it('reads an existing account repeatedly without posting a new revision', async () => {
  central.compare = [{ id: 'tee', updatedAt: '2026-01-01' }];
  const client = mount(snapshot({ compare: ['tee'] }));
  await client.sync();
  await client.sync();
  expect(upsertCloudState).not.toHaveBeenCalled();
  expect(client.apply).not.toHaveBeenCalled();
  expect(client.status).toHaveBeenLastCalledWith('synced');
});
it('recovers an edit made before the first successful read after reopening the account', async () => {
  const initial = snapshot({ cart: [line()], wishlist: ['old'] });
  const client = mount(initial);
  fetchCloudState.mockRejectedValueOnce(new Error('Unavailable'));
  await expect(client.sync()).rejects.toThrow('Unavailable');
  client.stage({ ...initial, wishlist: ['new', 'old'] });
  client.close();
  central.wishlist = ['other'];
  const reopened = mount(initial);
  await reopened.sync();
  expect(central.wishlist).toEqual(['new', 'other']);
  expect(central.cart).toEqual([]);
  expect(pendingCustomerEdits('one').edits).toEqual([]);
});
it('rebases on the central revision automatically while preserving concurrent edits to the same line', async () => {
  central.cart = [line()];
  const client = mount(snapshot({ cart: [line()] }));
  client.stage(snapshot({ cart: [line(2)], compare: ['tee'] }));
  upsertCloudState.mockImplementationOnce(async () => {
    central = { ...central, version: 2, cart: [line(3)], wishlist: ['other'] };
    throw Object.assign(new Error('Conflict'), { status: 409 });
  });
  await client.sync();
  expect(central).toMatchObject({
    cart: [line(3)],
    compare: ['tee'],
    wishlist: ['other'],
    version: 3,
  });
  expect(upsertCloudState).toHaveBeenCalledTimes(2);
});
it('bounds repeated conflicts and retains the edit for a later retry', async () => {
  const client = mount();
  client.stage(snapshot({ compare: ['x'] }));
  upsertCloudState.mockRejectedValue(Object.assign(new Error('Conflict'), { status: 409 }));
  await expect(client.sync()).rejects.toThrow('Conflict');
  expect(upsertCloudState).toHaveBeenCalledTimes(4);
  expect(pendingCustomerEdits('one').edits).toHaveLength(1);
});
it('keeps local work after a malformed response and confirms a committed write by rereading it', async () => {
  const client = mount();
  client.stage(snapshot({ wishlist: ['a'] }));
  fetchCloudState.mockResolvedValueOnce({ version: 2, cart: [] });
  await expect(client.sync()).rejects.toThrow('Invalid');
  upsertCloudState.mockImplementationOnce(async (_uid, state) => {
    central = state;
    return { version: 1 };
  });
  await expect(client.sync()).rejects.toThrow('Unconfirmed');
  expect(pendingCustomerEdits('one').edits).toHaveLength(1);
  await client.sync();
  expect(upsertCloudState).toHaveBeenCalledTimes(1);
  expect(pendingCustomerEdits('one').edits).toHaveLength(0);
});
it('drains a second local change made while the first write is in flight', async () => {
  const client = mount();
  client.stage(snapshot({ wishlist: ['a'] }));
  const started = deferred(),
    release = deferred();
  upsertCloudState.mockImplementationOnce(async (_uid, state) => {
    started.resolve();
    await release.promise;
    central = state;
    return { version: state.version };
  });
  const sync = client.sync();
  await started.promise;
  client.stage(snapshot({ wishlist: ['b', 'a'] }));
  expect(client.sync()).toBe(sync);
  release.resolve();
  await sync;
  expect(central).toMatchObject({ wishlist: ['b', 'a'], version: 3 });
  expect(pendingCustomerEdits('one').edits).toHaveLength(0);
});
it('ignores a late response from a closed account and never consumes another account’s pending edits', async () => {
  const client = mount();
  client.stage(snapshot({ wishlist: ['a'] }));
  const gate = deferred();
  fetchCloudState.mockReturnValueOnce(gate.promise);
  const request = client.sync();
  client.close();
  const other = mount(snapshot(), 'two');
  other.stage(snapshot({ wishlist: ['b'] }));
  gate.resolve(snapshot({ version: 2, wishlist: ['private'] }));
  await request;
  expect(client.apply).not.toHaveBeenCalled();
  expect(upsertCloudState).not.toHaveBeenCalled();
  await other.sync();
  expect(central.wishlist).toEqual(['b']);
  expect(pendingCustomerEdits('one').edits).toHaveLength(1);
});
it('replays a previous build’s pending snapshot and preserves other queued work', async () => {
  enqueueMutation('one', {
    id: 'state',
    type: 'state',
    base: snapshot(),
    payload: snapshot({ compare: ['legacy'] }),
  });
  enqueueMutation('one', { id: 'profile', type: 'profile', payload: { first_name: 'Name' } });
  await mount().sync();
  expect(central.compare).toEqual(['legacy']);
  expect(queueRead('one').map((row) => row.id)).toEqual(['profile']);
});
it('keeps the guest transfer scoped to the signed-in customer across a closed tab and a long outage', async () => {
  writeScoped('lha-cart', null, [line(2)]);
  prepareCheckoutSignIn();
  expect(readCheckoutCart('one')).toEqual([line(2)]);
  expect(readScoped('lha-cart', null, [])).toEqual([]);
  sessionStorage.clear();
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86_400_000);
  expect(pendingCustomerEdits('two').edits).toHaveLength(0);
  central.cart = [{ id: 'other', key: 'other', quantity: 1 }];
  await mount().sync();
  expect(central.cart).toEqual(
    expect.arrayContaining([line(2), { id: 'other', key: 'other', quantity: 1 }]),
  );
  expect(pendingCustomerEdits('one').edits).toHaveLength(0);
});
it('retains the guest bag when durable transfer storage cannot accept the edit', () => {
  writeScoped('lha-cart', null, [line()]);
  prepareCheckoutSignIn();
  const setItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key.startsWith('lha-customer-edit-v1:')) throw new Error('Quota exceeded');
    return setItem.call(this, key, value);
  });
  readCheckoutCart('one');
  expect(readScoped('lha-cart', null, [])).toEqual([line()]);
});
it('records work while offline and folds a training tier change into a single program', async () => {
  const tier = (name) => ({ type: 'training', id: 'program', key: 'program:' + name, quantity: 1 });
  const start = snapshot({ cart: [tier('basic')] });
  central.cart = start.cart;
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const client = mount(start);
  client.stage(snapshot({ cart: [tier('plus')] }));
  await client.sync();
  expect(fetchCloudState).not.toHaveBeenCalled();
  expect(client.status).toHaveBeenLastCalledWith('offline');
  online.mockReturnValue(true);
  await client.sync();
  expect(central.cart).toEqual([tier('plus')]);
});
it('stops after a committed revision if the browser refuses to remove its pending entry', async () => {
  const client = mount();
  client.stage(snapshot({ wishlist: ['a'] }));
  const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('Storage locked');
  });
  await expect(client.sync()).rejects.toThrow('acknowledged');
  expect(fetchCloudState).toHaveBeenCalledTimes(1);
  remove.mockRestore();
  await client.sync();
  expect(upsertCloudState).toHaveBeenCalledTimes(1);
});

it('recovers legacy queued state and cart handoff together for a new central account', async () => {
  central = snapshot({ version: 0 });
  enqueueMutation('one', { id: 'legacy-no-base', type: 'state', payload: { wishlist: ['saved'] } });
  sessionStorage.setItem(
    'lha-cart-handoff:one',
    JSON.stringify({ expires: Date.now() + 60000, cart: [line(2)] }),
  );
  const client = mount();
  await client.sync();
  expect(central.wishlist).toEqual(['saved']);
  expect(central.cart[0].quantity).toBe(2);
  expect(queueRead('one')).toEqual([]);
  expect(sessionStorage.getItem('lha-cart-handoff:one')).toBeNull();
  client.close();
  await client.sync();
  expect(upsertCloudState).toHaveBeenCalledTimes(1);
});
it('does not acknowledge a previous owner after the central write resolves or reports failure late', async () => {
  for (const fail of [false, true]) {
    const slow = deferred();
    const started = deferred();
    upsertCloudState.mockImplementationOnce(async () => {
      started.resolve();
      await slow.promise;
      if (fail) throw Error('offline');
      return { version: 2 };
    });
    const uid = 'late-' + fail;
    const client = mount(snapshot(), uid);
    client.stage(snapshot({ compare: ['x'] }));
    const saving = client.sync();
    await started.promise;
    client.close();
    slow.resolve();
    await saving;
    expect(pendingCustomerEdits(uid).edits).toHaveLength(1);
    expect(client.status).not.toHaveBeenCalledWith('synced');
  }
});

it('refreshes after an account change notification arrives during an older read', async () => {
  const client = mount();
  const gate = deferred();
  fetchCloudState.mockReturnValueOnce(gate.promise);
  const pending = client.sync();
  central = snapshot({ version: 2, wishlist: ['other-tab'] });
  expect(client.sync()).toBe(pending);
  gate.resolve(snapshot({ version: 1 }));
  await pending;
  expect(fetchCloudState).toHaveBeenCalledTimes(2);
  expect(client.apply).toHaveBeenLastCalledWith(central);
  expect(upsertCloudState).not.toHaveBeenCalled();
});

it.each([
  { cart: [null] },
  { cart: [{ ...line(), quantity: 0 }] },
  { cart: [{ ...line(), image: {} }] },
  { wishlist: [null] },
  { recentlyViewed: [{ id: {} }] },
  { compare: [42] },
])('keeps pending edits until a complete account snapshot arrives (%j)', async (invalid) => {
  const client = mount();
  client.stage(snapshot({ wishlist: ['local'] }));
  fetchCloudState.mockResolvedValueOnce({ ...central, ...invalid });
  await expect(client.sync()).rejects.toThrow('Invalid customer state');
  expect(upsertCloudState).not.toHaveBeenCalled();
  expect(client.apply).not.toHaveBeenCalled();
  expect(pendingCustomerEdits('one').edits).toHaveLength(1);
  await client.sync();
  expect(central.wishlist).toEqual(['local']);
});

it('keeps a malformed queued snapshot from overwriting the first central revision', async () => {
  central = { version: 0 };
  enqueueMutation('one', { id: 'interrupted', type: 'state', payload: { cart: [null] } });
  const client = mount();
  await expect(client.sync()).rejects.toThrow('Invalid customer state');
  expect(upsertCloudState).not.toHaveBeenCalled();
  expect(queueRead('one').map((entry) => entry.id)).toEqual(['interrupted']);
});

it('imports local state once when the new account only returns its version', async () => {
  central = { version: 0 };
  const client = mount(snapshot({ wishlist: ['tee'] }));
  await client.sync();
  await client.sync();
  expect(central.wishlist).toEqual(['tee']);
  expect(upsertCloudState).toHaveBeenCalledTimes(1);
});

it('rejects a bad revision and accepts a later valid snapshot under a browser lock', async () => {
  const request = vi.fn((_key, _options, run) => run());
  const previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  try {
    const client = mount();
    fetchCloudState.mockResolvedValueOnce({ version: -1 });
    await expect(client.sync()).rejects.toThrow('Invalid customer state');
    await client.sync();
    expect(request).toHaveBeenCalledTimes(2);
    expect(client.status).toHaveBeenLastCalledWith('synced');
  } finally {
    if (previous) Object.defineProperty(navigator, 'locks', previous);
    else delete navigator.locks;
  }
});

describe('product edits on independent devices', () => {
  const unit = (quantity, cartGeneration = 'first') => ({
    ...line(quantity),
    cartGeneration,
    type: 'product',
    sku: 'TEE-M',
  });
  it.each([
    [1, 2, 2, 3],
    [4, 2, 5, 3],
    [4, 2, 2, 0],
    [4, 0, 6, 2],
    [4, 6, 0, 2],
    [2, 1, 0, 0],
    [5, 6, 99, 99],
  ])(
    'rebases the observed change from %i to %i on %i, yielding %i',
    async (original, desired, other, expected) => {
      const client = mount(snapshot({ cart: [unit(original)] }));
      client.stage(snapshot({ cart: desired ? [unit(desired)] : [] }));
      central.cart = other ? [unit(other)] : [];
      await client.sync();
      expect(central.cart.map((x) => x.quantity)).toEqual(expected ? [expected] : []);
    },
  );
  it('does not let an old decrease change a new insertion or backfill stale price and stock', async () => {
    const client = mount(snapshot({ cart: [unit(3)] }));
    client.stage(snapshot({ cart: [unit(1)] }));
    central.cart = [unit(4, 'new')];
    await client.sync();
    expect(central.cart).toEqual([unit(4, 'new')]);
    client.stage(snapshot({ cart: [unit(6, 'new')] }));
    central.cart = [{ ...unit(5, 'new'), price: 101, maxStock: 6 }];
    await client.sync();
    expect(central.cart).toEqual([{ ...unit(6, 'new'), price: 101, maxStock: 6 }]);
  });
  it('keeps an independent simultaneous first addition after a lost write and a new remote change', async () => {
    const client = mount();
    client.stage(snapshot({ cart: [unit(2)] }));
    central.cart = [unit(1, 'remote')];
    upsertCloudState.mockImplementationOnce(async (_id, state) => {
      central = structuredClone(state);
      throw Error('lost');
    });
    await expect(client.sync()).rejects.toThrow('lost');
    expect(central.cart).toEqual([unit(3, 'remote')]);
    central = { ...central, version: 3, cart: [unit(4, 'remote')] };
    await client.sync();
    expect(central.cart).toEqual([unit(4, 'remote')]);
    expect(pendingCustomerEdits('one').edits).toHaveLength(0);
    expect(upsertCloudState).toHaveBeenCalledTimes(1);
  });
  it('does not reapply an increment to an offline cache before the first write', async () => {
    central = { version: 0 };
    const client = mount(snapshot({ cart: [unit(1)] }));
    client.stage(snapshot({ cart: [unit(2)] }));
    client.stage(snapshot({ cart: [unit(3)] }));
    client.close();
    await mount(snapshot({ cart: [unit(3)] })).sync();
    expect(central.cart).toEqual([unit(3)]);
  });
  it('gives a changed remote duration priority over a competing stale duration', async () => {
    const program = (key) => ({ id: 'ot1', type: 'training', key, quantity: 1 });
    const client = mount(snapshot({ cart: [program('basic')] }));
    client.stage(snapshot({ cart: [program('medium')] }));
    central.cart = [program('full')];
    await client.sync();
    expect(central.cart).toEqual([program('full')]);
    expect(client.apply).toHaveBeenCalledWith(expect.objectContaining({ cart: [program('full')] }));
  });
});

it('defers operation ids with a deferred cart while allowing other edits', () => {
  const old = { ...central, cartEditReceipts: ['accepted'] };
  const cart = Array.from({ length: 100 }, (_, index) => ({ ...line(), key: 'T' + index }));
  const { state, deferred } = planStateWrite(old, {
    ...old,
    cart,
    cartEditReceipts: ['accepted', 'pending'],
    wishlist: ['working'],
  });
  expect([...deferred]).toEqual(['cart']);
  expect(state.cartEditReceipts).toEqual(['accepted']);
  expect(state.wishlist).toEqual(['working']);
});

it('does not reapply an identical insertion, or an old increment to a different product', async () => {
  const initial = { ...line(), type: 'product', cartGeneration: 'unit1' };
  const client = mount();
  client.stage(snapshot({ cart: [initial] }));
  central.cart = [initial];
  await client.sync();
  expect(central.cart).toEqual([initial]);
  client.stage(snapshot({ cart: [{ ...initial, quantity: 3 }] }));
  central.cart = [{ ...initial, id: 'other' }];
  await client.sync();
  expect(central.cart).toEqual([{ ...initial, id: 'other' }]);
});

it('does not overwrite another device after a guest transfer was committed but its reply was lost', async () => {
  writeScoped('lha-cart', null, [line(2)]);
  prepareCheckoutSignIn();
  readCheckoutCart('one');
  const client = mount();
  central = { version: 0 };
  upsertCloudState.mockImplementationOnce(async (_id, state) => {
    central = structuredClone(state);
    throw Error('lost');
  });
  await expect(client.sync()).rejects.toThrow('lost');
  expect(central.cart).toEqual([line(2)]);
  central = { ...central, cart: [line(4)], version: 2 };
  await client.sync();
  expect(central.cart).toEqual([line(4)]);
  expect(client.apply).toHaveBeenLastCalledWith(expect.objectContaining({ cart: [line(4)] }));
  expect(upsertCloudState).toHaveBeenCalledTimes(1);
});

it('does not evict its own unacknowledged edit ids in a long offline queue', async () => {
  const client = mount();
  const product = (index, quantity) => ({
    ...line(quantity),
    type: 'product',
    cartGeneration: 'line' + index,
    key: 'tee' + index,
  });
  const bag = [product(0, 1), product(1, 1)];
  client.stage(snapshot({ cart: structuredClone(bag) }));
  for (let i = 1; i <= 130; i++) {
    const index = i % 2;
    bag[index] = { ...bag[index], quantity: bag[index].quantity + 1 };
    client.stage(snapshot({ cart: structuredClone(bag) }));
  }
  upsertCloudState.mockImplementationOnce(async (_id, state) => {
    central = structuredClone(state);
    throw Error('lost');
  });
  await expect(client.sync()).rejects.toThrow('lost');
  await client.sync();
  expect(central.cart.map((x) => x.quantity)).toEqual([66, 66]);
  expect(pendingCustomerEdits('one').edits).toHaveLength(0);
});

it('preserves replacement insertions and conflicting legacy lines when mixed with generated products', async () => {
  const base = { ...line(), type: 'product', cartGeneration: 'old' };
  const initial = snapshot({ cart: [base, { ...line(), key: 'legacy' }] });
  const client = mount(initial);
  client.stage(
    snapshot({
      cart: [
        { ...base, cartGeneration: 'local' },
        { ...line(2), key: 'legacy' },
      ],
    }),
  );
  central.cart = [
    { ...base, cartGeneration: 'remote' },
    { ...line(3), key: 'legacy' },
  ];
  await client.sync();
  expect(central.cart).toEqual([
    { ...base, cartGeneration: 'remote' },
    { ...line(3), key: 'legacy' },
  ]);
});

it('reconciles evicted product and purchase receipts without discarding a new intent after 128 commits', async () => {
  const unit = (q) => ({ ...line(q), cartGeneration: 'generated', type: 'product' });
  const before = snapshot({ cart: [unit(1)] });
  central = { ...before, version: 1 };
  const c = mount(before);
  c.stage(snapshot({ cart: [unit(2)] }));
  const original = pendingCustomerEdits('one').edits[0].id;
  const purchase = 'LH-ORD-1234567';
  expect(rememberPurchase('one', purchase, [unit(1)], [unit(2)])).toBe(true);
  upsertCloudState.mockImplementationOnce(async (_id, state) => {
    central = structuredClone(state);
    throw Error('lost');
  });
  await expect(c.sync()).rejects.toThrow('lost');
  expect(central.cart).toEqual([unit(1)]);
  c.close();
  const ids = Array.from({ length: 128 }, (_, i) => 'new-' + i);
  central = snapshot({
    version: 130,
    cart: [unit(4)],
    cartEditReceipts: ids,
    purchaseReceipts: ids.map((_, i) => 'LH-ORD-' + (5000000 + i)),
  });
  const reopened = mount(snapshot({ cart: [unit(1)] }));
  reopened.stage(snapshot({ cart: [unit(3)], wishlist: ['fresh'] }));
  upsertCloudState.mockImplementationOnce(async (_uid, state) => {
    expect(state.cartEditReceipts).toContain(original);
    expect(state.purchaseReceipts).toContain(purchase);
    return {
      version: 130,
      replayed: { cartEditReceipts: [original], purchaseReceipts: [purchase] },
    };
  });
  await reopened.sync();
  expect(central.version).toBe(131);
  expect(central.cart).toEqual([unit(6)]);
  expect(central.wishlist).toEqual(['fresh']);
  expect(central.cartEditReceipts).not.toContain(original);
  expect(central.purchaseReceipts).not.toContain(purchase);
  expect(pendingCustomerEdits('one').edits).toEqual([]);
});

it('never repeats a marker displaced earlier in the same batch and preserves a mixed list edit', async () => {
  const unit = (q) => ({ ...line(q), cartGeneration: 'g', type: 'product' });
  central = snapshot({ version: 9, cart: [unit(5)] });
  const c = mount(snapshot({ cart: [unit(1)] }));
  c.stage(snapshot({ cart: [unit(2)] }));
  c.stage(snapshot({ cart: [unit(3)], wishlist: ['new'] }));
  const acknowledged = pendingCustomerEdits('one').edits[1].id;
  central.cartEditReceipts = [acknowledged, ...Array.from({ length: 127 }, (_, i) => 'B' + i)];
  await c.sync();
  expect(central.cart).toEqual([unit(6)]);
  expect(central.wishlist).toEqual(['new']);
});

it('keeps a fresh cart journal on archive failure but allows a separate wishlist write', async () => {
  const product = { ...line(), type: 'product', cartGeneration: 'g' };
  central = snapshot({ version: 3, cart: [product] });
  const c = mount(central);
  const cart = [{ ...product, quantity: 2 }];
  c.stage(snapshot({ cart }));
  c.stage(snapshot({ cart, wishlist: ['saved'] }));
  upsertCloudState.mockRejectedValueOnce(Object.assign(Error('unavailable'), { status: 503 }));
  await c.sync();
  expect(c.status).toHaveBeenLastCalledWith('error');
  expect(central.cart).toEqual([product]);
  expect(central.wishlist).toEqual(['saved']);
  expect(pendingCustomerEdits('one').edits).toHaveLength(1);
  await c.sync();
  expect(central.cart).toEqual(cart);
  expect(central.wishlist).toEqual(['saved']);
  expect(pendingCustomerEdits('one').edits).toHaveLength(0);
});

it('withholds all acknowledgements on a stale archive response, repeated conflicts or saturation', async () => {
  const product = { ...line(), type: 'product', cartGeneration: 'one' };
  const c = mount();
  c.stage(snapshot({ cart: [product] }));
  const stored = pendingCustomerEdits('one').edits;
  upsertCloudState.mockRejectedValueOnce(Object.assign(Error('blocked'), { status: 503 }));
  await expect(c.sync()).rejects.toThrow('blocked');
  expect(pendingCustomerEdits('one').edits).toEqual(stored);
  const replayed = { cartEditReceipts: ['irrelevant'], purchaseReceipts: [] };
  upsertCloudState.mockResolvedValueOnce({ version: 9, replayed });
  await expect(c.sync()).rejects.toThrow('Unconfirmed');
  upsertCloudState.mockResolvedValue({ version: 1, replayed });
  await expect(c.sync()).rejects.toThrow('Unconfirmed');
  expect(upsertCloudState).toHaveBeenCalledTimes(6);
  expect(pendingCustomerEdits('one').edits).toEqual(stored);
});

it.each(['add', 'subtract', 'transfer', 'purchase'])(
  'restores only the authoritative quantity after an evicted %s acknowledgement',
  async (kind) => {
    const unit = (q) => ({ ...line(q), cartGeneration: 'g', type: 'product' });
    const init = snapshot({ cart: [unit(3)] });
    central = { ...init, version: 2 };
    const c = mount(init);
    if (kind === 'transfer') {
      writeScoped('lha-cart', null, [unit(8)]);
      prepareCheckoutSignIn();
      readCheckoutCart('one');
    } else if (kind === 'purchase') {
      rememberPurchase('one', 'LH-ORD-1200000', [unit(1)], init.cart);
    } else c.stage(snapshot({ cart: [unit(kind === 'add' ? 4 : 2)] }));
    const first = pendingCustomerEdits('one').edits[0];
    upsertCloudState.mockImplementationOnce(async (_id, state) => {
      central = structuredClone(state);
      throw Error('lost');
    });
    await expect(c.sync()).rejects.toThrow('lost');
    c.close();
    central = snapshot({
      cart: [unit(6)],
      version: 131,
      cartEditReceipts: Array.from({ length: 128 }, (_, i) => 'r' + i),
      purchaseReceipts: Array.from({ length: 128 }, (_, i) => 'LH-ORD-' + (5000000 + i)),
    });
    const stored = structuredClone(central);
    upsertCloudState.mockResolvedValueOnce({
      version: 131,
      replayed: {
        cartEditReceipts: first.purchase ? [] : [first.id],
        purchaseReceipts: first.purchase ? [first.purchase.number] : [],
      },
    });
    const back = mount(init);
    await back.sync();
    expect(central).toEqual(stored);
    expect(upsertCloudState).toHaveBeenCalledTimes(2);
    expect(back.apply.mock.lastCall[0].cart).toEqual([unit(6)]);
    expect(pendingCustomerEdits('one').edits).toHaveLength(0);
  },
);

it('does not resubmit an unrelated preferences outage as a cart fallback', async () => {
  const c = mount();
  c.stage(snapshot({ wishlist: ['new'] }));
  upsertCloudState.mockRejectedValueOnce(Object.assign(Error('blocked'), { status: 503 }));
  await expect(c.sync()).rejects.toThrow('blocked');
  expect(upsertCloudState).toHaveBeenCalledTimes(1);
  expect(pendingCustomerEdits('one').edits).toHaveLength(1);
});

describe('receipt-backed edits to pre-generation products', () => {
  const product = (quantity, extra = {}) => ({
    ...line(quantity),
    type: 'product',
    sku: 'TEE-M',
    ...extra,
  });
  const cart = (quantity) => snapshot({ cart: quantity ? [product(quantity)] : [] });

  it.each([
    [2, 3, 3, 4],
    [2, 1, 3, 2],
    [2, 1, 1, 0],
    [2, 0, 3, 1],
    [2, 3, 0, 0],
  ])(
    'reconciles %i to %i against %i without reviving purchased units',
    async (base, edit, other, expected) => {
      const client = mount(cart(base));
      client.stage(cart(edit));
      client.close();
      central = { ...central, ...cart(other), purchaseReceipts: ['LH-ORD-1234567'] };
      await mount(cart(edit)).sync();
      expect(central.cart).toEqual(cart(expected).cart);
      expect(central.purchaseReceipts).toEqual(['LH-ORD-1234567']);
    },
  );

  it('retries a competing write once, retaining remote stock and price after lost acknowledgement', async () => {
    central.cart = [product(2)];
    const client = mount(cart(2));
    client.stage(cart(3));
    const [edit] = pendingCustomerEdits('one').edits;
    upsertCloudState
      .mockImplementationOnce(async () => {
        central = { ...central, version: 2, cart: [product(3, { price: 15, maxStock: 4 })] };
        throw Object.assign(Error('another session'), { status: 409 });
      })
      .mockImplementationOnce(async (_id, state) => {
        central = structuredClone(state);
        throw Error('lost reply');
      });
    await expect(client.sync()).rejects.toThrow('lost reply');
    expect(central.cart).toEqual([product(4, { price: 15, maxStock: 4 })]);
    expect(central.cartEditReceipts).toEqual([edit.id]);
    client.close();
    central = { ...central, version: 4, cart: [product(1)] };
    await mount(cart(3)).sync();
    expect(central.cart).toEqual([product(1)]);
    expect(upsertCloudState).toHaveBeenCalledTimes(2);
    expect(pendingCustomerEdits('one').edits).toEqual([]);
  });

  it('does not replay a previous release’s unacknowledged replacement as an increment', async () => {
    const former = { id: 'old', base: cart(2), payload: cart(3) };
    localStorage.setItem('lha-customer-edit-v1:one:old', JSON.stringify(former));
    central.cart = [product(3)];
    await mount(cart(3)).sync();
    expect(central.cart).toEqual([product(3)]);
    expect(upsertCloudState).not.toHaveBeenCalled();
  });

  it.each([
    [product(2), product(1), product(3, { cartGeneration: 'replacement' })],
    [product(2), product(1), product(3, { sku: 'OTHER' })],
    [product(2), product(1), product(3, { id: 'other' })],
    [product(2), product(3), product(1, { type: 'event' })],
    [product(2), product(1, { sku: 'OTHER' }), product(3)],
    [product(2, { sku: '' }), product(1), product(3)],
    [undefined, product(1), product(3)],
  ])('preserves a divergent insertion or unresolved identity %#', async (before, after, latest) => {
    const client = mount(snapshot({ cart: before ? [before] : [] }));
    client.stage(snapshot({ cart: [after] }));
    central.cart = [latest];
    await client.sync();
    expect(central.cart).toEqual([latest]);
  });
});
