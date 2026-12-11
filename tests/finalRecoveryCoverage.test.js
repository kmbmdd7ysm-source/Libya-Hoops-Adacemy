import { afterEach, expect, it, vi } from 'vitest';
import { mapError, errorText } from '../src/utils/errors';
import { captureActivity, initAnalytics, revokeAnalyticsConsent } from '../src/utils/analytics';
import {
  acknowledgeCustomerEdits,
  pendingCustomerEdits,
  rememberCustomerEdit,
  rememberGuestTransfer,
} from '../src/services/sync/customerEdits';
import { safeWrite } from '../src/services/sync/storage';
import {
  deleteAddress,
  listAddresses,
  saveAddress,
  setDefaultAddress,
} from '../src/services/account/addressService';
import { customerRequest } from '../src/services/customer';

vi.mock('../src/services/customer', () => ({ customerRequest: vi.fn() }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
  revokeAnalyticsConsent();
});

it.each([
  ['Invalid login', 'auth_invalid'],
  ['User already exists', 'email_exists'],
  ['Signups not allowed', 'signup_disabled'],
  ['Database error saving new user', 'signup_database'],
  ['Error sending confirmation', 'email_delivery'],
  ['Account service is not configured', 'cloud_config'],
  ['Network request timed out', 'auth_network'],
  ['Weak password', 'weak_password'],
  ['Too many requests', 'rate_limit'],
  ['Invalid OTP', 'auth_callback'],
])('classifies the account service response %s in both supported languages', (message, code) => {
  expect(mapError(new Error(message)).code).toBe(code);
  expect(errorText(new Error(message), 'ar')).toMatch(/[\u0600-\u06ff]/);
  expect(errorText(new Error(message), 'en')).toMatch(/[a-z]/i);
});

it('keeps unsaved edits ordered and isolated by owner when local storage is unavailable', () => {
  vi.spyOn(Date, 'now').mockReturnValue(1000);
  vi.stubGlobal('localStorage', undefined);
  expect(safeWrite('test', true)).toBe(false);
  for (const uid of ['A', 'B', 'A'])
    rememberCustomerEdit(uid, { wishlist: [] }, { wishlist: ['one'] });
  const a = pendingCustomerEdits('A'),
    b = pendingCustomerEdits('B');
  expect(a.edits).toHaveLength(2);
  expect(a.edits[0].sequence).toBeLessThan(a.edits[1].sequence);
  expect(b.edits).toHaveLength(1);
  acknowledgeCustomerEdits('A', a);
  expect(pendingCustomerEdits('A').edits).toEqual([]);
  expect(pendingCustomerEdits('B').edits).toEqual(b.edits);
  acknowledgeCustomerEdits('B', b);
});

it('merges a changed plan in a guest handoff using the plan identity and drops unusable lines', () => {
  const old = { type: 'training', key: 'training:p:monthly', id: 'p', quantity: 1 },
    next = { ...old, key: 'training:p:yearly' };
  expect(rememberGuestTransfer('A', [], [])).toBe(true);
  expect(rememberGuestTransfer('A', [null, old, { ...old, id: 'z' }], [null, next])).toBe(true);
  const batch = pendingCustomerEdits('A');
  expect(batch.edits[0].base.cart).toEqual([old]);
  expect(batch.edits[0].payload.cart).toEqual([next]);
  acknowledgeCustomerEdits('A', batch);
});

it('keeps analytics best-effort when transport fails after consent', async () => {
  const send = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', send);
  initAnalytics(true);
  captureActivity('page_view')();
  await Promise.resolve();
  expect(send).toHaveBeenCalledTimes(1);
  revokeAnalyticsConsent();
  expect(captureActivity('page_view')).toBeUndefined();
});

it('sorts defaults and withholds invalid, missing and anonymous address mutations', async () => {
  customerRequest.mockResolvedValueOnce([
    { id: 'b', is_default: false },
    { id: 'a', is_default: true },
  ]);
  expect((await listAddresses('A')).map((a) => a.id)).toEqual(['a', 'b']);
  customerRequest.mockResolvedValueOnce([null]);
  await expect(listAddresses('A')).rejects.toThrow();
  await expect(saveAddress(null, {})).rejects.toThrow('sign_in_required');
  for (const action of [setDefaultAddress, deleteAddress]) {
    await expect(action(null, 'a')).rejects.toThrow('sign_in_required');
    await expect(action('A', '  ')).rejects.toThrow('address_id_required');
  }
});

it('ignores a partial persisted edit and preserves deterministic order for old edits with tied clocks', () => {
  const prefix = 'lha-customer-edit-v1:old:';
  localStorage.setItem(prefix + 'broken', JSON.stringify({ base: {}, id: 'broken' }));
  for (const id of ['b', 'a'])
    localStorage.setItem(
      prefix + id,
      JSON.stringify({ id, createdAt: 100, sequence: 1, base: {}, payload: {} }),
    );
  expect(pendingCustomerEdits('old').edits.map((e) => e.id)).toEqual(['a', 'b']);
});
