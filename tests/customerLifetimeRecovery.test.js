import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  clearCustomerStorage,
  rememberCustomerLifetime,
  revokedCustomers,
} from '../src/services/customerCleanup';

const id = 'prior-account';
const key = 'lha-customer-lifetime:' + id;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  rememberCustomerLifetime(id);
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

// Simulate one failing read, with a writable store and another tab still frozen.
// An unavailable read cannot be interpreted as an absent or malformed marker.
function denyLifetimeRead() {
  const get = Storage.prototype.getItem;
  const denial = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (name) {
    if (this === localStorage && name === key) throw Error('read interrupted');
    return get.call(this, name);
  });
  return () => denial.mockRestore();
}

it('does not replace the shared marker while another tab cannot read it', () => {
  const frozen = sessionStorage.getItem(key);
  sessionStorage.clear();
  const restore = denyLifetimeRead();
  rememberCustomerLifetime(id);
  restore();
  expect(localStorage.getItem(key)).toBe(JSON.stringify(frozen));
  clearCustomerStorage(id, true);
  sessionStorage.setItem(key, frozen);
  expect(revokedCustomers()).toEqual([id]);
});

it('retains the evidence needed to publish a deletion after an interrupted marker read', () => {
  const frozen = sessionStorage.getItem(key);
  sessionStorage.clear();
  const restore = denyLifetimeRead();
  clearCustomerStorage(id, true);
  restore();
  clearCustomerStorage(id, true);
  sessionStorage.setItem(key, frozen);
  expect(revokedCustomers()).toEqual([id]);
});

it('cleans only the deleted account’s catalog choices and training durations', () => {
  const selected = ['lha.catalog.shop.shirt', 'lha.training-plan.ot12'];
  for (const base of selected) {
    for (const suffix of [':user:' + id, ':user:' + id + '2', ':guest'])
      localStorage.setItem(base + suffix, 'selection');
  }
  const payment = 'lha-cash-pending:' + id;
  localStorage.setItem(payment, 'pending');
  clearCustomerStorage(id, false);
  for (const base of selected) expect(localStorage.getItem(base + ':user:' + id)).toBe('selection');
  clearCustomerStorage(id, true);
  for (const base of selected) {
    expect(localStorage.getItem(base + ':user:' + id)).toBeNull();
    expect(localStorage.getItem(base + ':user:' + id + '2')).toBe('selection');
    expect(localStorage.getItem(base + ':guest')).toBe('selection');
  }
  expect(localStorage.getItem(payment)).toBe('pending');
});

it('recovers other deleted identities while one tab marker is unreadable', () => {
  const second = 'other-account';
  rememberCustomerLifetime(second);
  const frozen = Object.entries(sessionStorage);
  clearCustomerStorage(id, true);
  clearCustomerStorage(second, true);
  for (const [name, value] of frozen) sessionStorage.setItem(name, value);
  const get = Storage.prototype.getItem;
  const denial = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (name) {
    if (this === sessionStorage && name === key) throw Error('one item locked');
    return get.call(this, name);
  });
  expect(revokedCustomers()).toEqual([second]);
  denial.mockRestore();
  expect(revokedCustomers().sort()).toEqual([id, second].sort());
});
