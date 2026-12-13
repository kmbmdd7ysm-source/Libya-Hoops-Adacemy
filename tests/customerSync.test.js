import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createCustomerSync } from '../src/services/sync/customerSync';
import { pendingCustomerEdits } from '../src/services/sync/customerEdits';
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
