import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { claimGuestAdd, pendingGuestAdds, stageGuestAdd } from '../src/services/guestAdd';

const queue = 'lha-guest-adds';
const item = { type: 'product', key: 'tee:L', id: 'tee', quantity: 1, price: 20, maxStock: 5 };
const stage = (generation = 'id') => stageGuestAdd({ generation, item });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('requires a live single-use claim even in a tab cloned with pending requests', () => {
  expect(stage()).toBe(true);
  const clone = sessionStorage.getItem(queue);
  expect(stage('second')).toBe(true);
  expect(claimGuestAdd('id')).toBe(true);
  expect(pendingGuestAdds()).toMatchObject([{ generation: 'second', item }]);
  expect(claimGuestAdd('second')).toBe(true);
  expect(sessionStorage.getItem(queue)).toBeNull();
  sessionStorage.setItem(queue, clone);
  expect(claimGuestAdd('id')).toBe(false);
  expect(pendingGuestAdds()).toEqual([]);
  expect(sessionStorage.getItem(queue)).toBeNull();
});

it('expires interrupted gestures, rejects clock rollback and drops them on member resolution', () => {
  expect(stage()).toBe(true);
  vi.advanceTimersByTime(120001);
  expect(pendingGuestAdds()).toEqual([]);
  expect(stage()).toBe(true);
  vi.setSystemTime(Date.now() - 5000);
  expect(pendingGuestAdds()).toEqual([]);
  expect(stage()).toBe(true);
  expect(pendingGuestAdds(true)).toEqual([]);
  expect(stage()).toBe(true);
  vi.advanceTimersByTime(120001);
  expect(claimGuestAdd('id')).toBe(false);
  expect(localStorage.getItem('lha-guest-add:id')).toBeNull();
});

it('rejects malformed, non-product, out-of-range or unbounded recovery data', () => {
  for (const sample of ['{', '{}', JSON.stringify(Array(17).fill(null))]) {
    sessionStorage.setItem(queue, sample);
    expect(pendingGuestAdds()).toEqual([]);
  }
  const row = { generation: 'id', item, expires: Date.now() + 5000 };
  localStorage.setItem('lha-guest-add:id', String(row.expires));
  const invalid = [
    null,
    {},
    { ...row, generation: '/' },
    { ...row, expires: 'x' },
    { ...row, item: null },
    ...[{ type: 'training' }, { quantity: 0 }, { quantity: 6 }, { guestDebits: ['x'] }].map(
      (change) => ({ ...row, item: { ...item, ...change } }),
    ),
  ];
  sessionStorage.setItem(queue, JSON.stringify([...invalid, row]));
  expect(pendingGuestAdds()).toEqual([row]);
  sessionStorage.clear();
  for (let i = 0; i < 16; i++) expect(stage('g' + i)).toBe(true);
  expect(stage('extra')).toBe(false);
  expect(pendingGuestAdds()).toHaveLength(16);
});

it.each(['sessionStorage', 'localStorage'])(
  'never leaves a claim after blocked %s writes',
  (area) => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (this === globalThis[area]) throw new Error('full');
      return setItem.call(this, key, value);
    });
    expect(stage()).toBe(false);
    expect(pendingGuestAdds()).toEqual([]);
    expect(localStorage.getItem('lha-guest-add:id')).toBeNull();
  },
);
it('cannot consume a claim twice when removal fails', () => {
  stage();
  const denied = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('denied');
  });
  expect(claimGuestAdd('id')).toBe(false);
  denied.mockRestore();
  expect(claimGuestAdd('id')).toBe(true);
  expect(claimGuestAdd('id')).toBe(false);
});
it('does not stage a claim that the current guest cannot read', () => {
  const getItem = Storage.prototype.getItem;
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (key) {
    if (this === localStorage) throw new Error('read blocked');
    return getItem.call(this, key);
  });
  expect(stage()).toBe(false);
  expect(sessionStorage.getItem(queue)).toBeNull();
  expect(localStorage.length).toBe(0);
});

it('rejects mismatched periods, invalid revisions and event payloads before staging', () => {
  const plan = {
    type: 'training',
    fulfillmentType: 'digital_training',
    id: 'ot9000000000001',
    key: 'training:ot9000000000001:option-c',
    purchaseOption: 'option-c',
    publicationRevision: 3,
    price: 30,
    quantity: 1,
  };
  for (const change of [
    { type: 'event' },
    { purchaseOption: 'option-a' },
    { publicationRevision: 0 },
    { registrationId: 'private' },
  ]) {
    expect(stageGuestAdd({ item: { ...plan, ...change }, generation: 'plan' })).toBe(false);
  }
  expect(localStorage.length).toBe(0);
  expect(sessionStorage.length).toBe(0);
  expect(stageGuestAdd({ item: plan, generation: 'plan' })).toBe(true);
  vi.setSystemTime(Date.now() - 1000);
  expect(claimGuestAdd('plan')).toBe(false);
});
