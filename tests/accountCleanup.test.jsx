import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { clearCustomerStorage } from '../src/services/customerCleanup';
import { pendingCustomerEdits, rememberCustomerEdit } from '../src/services/sync/customerEdits';
import { createPreferenceSync } from '../src/services/sync/commercePreferenceSync';
import { saveCheckoutDraft } from '../src/services/checkoutSession';
import { rememberTrackingEmail } from '../src/services/orderVerification';

const user = { id: 'buyer', email: 'buyer@example.test', profile: {} };
const deleted = [
  'lha-cart:user:buyer',
  'lha-compare:user:buyer',
  'lha-recently-viewed:user:buyer',
  'lha-wishlist:user:buyer',
  'lha-commerce-edit-preferredCountry:user:buyer:saved',
  'lha-customer-edit-v1:buyer:a',
  'lha-sync-queue-v2:buyer',
  'lha-purchased:user:buyer',
  'lha-commerce-preference-pending:user:buyer',
  'lha-commerce-version-country:user:buyer',
  'lha-commerce-version-currency:user:buyer',
  'lha-addresses-v2:buyer',
];
const preserved = [
  'lha-cart:guest',
  'lha-compare:user:buyer2',
  'lha-commerce-version-country:user:buyer2',
  'lha-customer-edit-v1:buyer2:b',
  'lha-checkout-attempt:buyer',
  'lha-hosted-checkout:buyer:LH-ORD-0000001',
];
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ user })),
  );
  for (const key of [...deleted, ...preserved]) localStorage.setItem(key, 'saved');
  for (const key of preserved) sessionStorage.setItem(key, 'saved');
  saveCheckoutDraft(user.id, { firstName: 'Fixture' });
  saveCheckoutDraft('buyer2', { firstName: 'Other' });
  sessionStorage.setItem('lha-cart-handoff:buyer', 'saved');
  sessionStorage.setItem('lha-checkout-sign-in', JSON.stringify({ userId: 'buyer' }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});
async function session() {
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.user?.id).toBe('buyer'));
  return result;
}
it('cleans confirmed deletion locally while keeping other scopes and checkout recovery identities', async () => {
  const active = await session();
  rememberTrackingEmail('buyer', 'LH-ORD-0000001', user.email);
  fetch
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ deleted: true }));
  await expect(active.current.deleteAccount()).rejects.toMatchObject({ status: 409 });
  for (const key of deleted) expect(localStorage.getItem(key)).toBe('saved');
  await act(async () => active.current.deleteAccount());
  for (const key of deleted) expect(localStorage.getItem(key)).toBeNull();
  for (const key of preserved) {
    expect(localStorage.getItem(key)).toBe('saved');
    expect(sessionStorage.getItem(key)).toBe('saved');
  }
  for (const key of ['lha-checkout-form:buyer', 'lha-cart-handoff:buyer', 'lha-checkout-sign-in'])
    expect(sessionStorage.getItem(key)).toBeNull();
  expect(sessionStorage.getItem('lha-checkout-form:buyer2')).toContain('Other');
  expect(sessionStorage.getItem('lha-tracking-session-v1')).not.toContain(user.email);
});
it('clears only the matching account from volatile edit caches when storage was full', () => {
  const block = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  const prefs = createPreferenceSync(user.id, vi.fn());
  prefs.stage({ preferredCountry: 'LY' });
  for (const uid of ['buyer', 'other'])
    rememberCustomerEdit(uid, {}, { wishlist: [{ id: 'ball' }] });
  expect(prefs.pending()).toEqual({ preferredCountry: 'LY' });
  expect(pendingCustomerEdits('buyer').edits).toHaveLength(1);
  clearCustomerStorage('buyer', true);
  expect(prefs.pending()).toEqual({});
  expect(pendingCustomerEdits('buyer').edits).toHaveLength(0);
  expect(pendingCustomerEdits('other').edits).toHaveLength(1);
  clearCustomerStorage('other', true);
  prefs.close();
  block.mockRestore();
});
it('a failure keeps private state and a successful global logout preserves the pending edit journal', async () => {
  const current = await session();
  fetch.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(Response.json({}));
  await act(async () => {
    expect((await current.current.signOut('global')).error).toBeTruthy();
  });
  expect(current.current.user.id).toBe('buyer');
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toContain('Fixture');
  await act(async () => {
    expect((await current.current.signOut('global')).error).toBeNull();
  });
  expect(current.current.user).toBeNull();
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toBeNull();
  expect(localStorage.getItem('lha-customer-edit-v1:buyer:a')).toBe('saved');
});
it('keeps the checkout draft scoped to its owner on logout during an uncertain cash attempt', () => {
  const key = 'lha-cash-pending:buyer';
  localStorage.setItem(
    key,
    JSON.stringify([
      {
        attempt: { scope: 'buyer', id: '1592d7d5-b95d-4434-858d-123456789abc' },
        expires: Date.now() + 120000,
        lines: [{ key: 'item', type: 'product', quantity: 1 }],
      },
    ]),
  );
  clearCustomerStorage('buyer', false);
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toContain('Fixture');
  clearCustomerStorage('buyer', true);
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toBeNull();
  expect(localStorage.getItem(key)).toContain('item');
});
it('ignores guest and missing account ids on deletion', () => {
  for (const id of ['guest', '', null]) clearCustomerStorage(id, true);
  expect(localStorage.getItem('lha-cart:guest')).toBe('saved');
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toContain('Fixture');
});
it('uses a profile receipt only for the account that initiated the save', async () => {
  const active = await session();
  const apply = active.current.applyProfileReceipt;
  act(() => apply({ display_name: 'Buyer' }));
  expect(active.current.user.user_metadata).toEqual({ display_name: 'Buyer' });
  fetch.mockResolvedValueOnce(Response.json({ user: { ...user, id: 'other' } }));
  await act(async () => {
    await active.current.refresh();
  });
  act(() => apply({ display_name: 'Old receipt' }));
  expect(active.current.user.id).toBe('other');
  expect(active.current.user.user_metadata).toEqual({});
});
it('preserves only the checkout destination in a password recovery request', async () => {
  const active = await session();
  for (const destination of ['/checkout', '/checkout?foreign']) {
    fetch.mockResolvedValueOnce(Response.json({ accepted: true }));
    const { error } = await active.current.reset(user.email, destination);
    expect(error).toBeNull();
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toEqual(
      destination === '/checkout'
        ? { email: user.email, returnTo: destination }
        : { email: user.email },
    );
  }
});
it('disregards malformed lifecycle events and clears the old session if a real logout arrives offline', async () => {
  const active = await session();
  const notify = (type, scope) =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:lha-customer-lifecycle',
        newValue: JSON.stringify({
          type,
          scope,
          originTabId: 'other',
          messageId: type + String(scope),
        }),
      }),
    );
  act(() => {
    notify('unknown', 'buyer');
    notify('delete-account', 1);
    notify('logout', null);
  });
  expect(active.current.user.id).toBe('buyer');
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockRejectedValueOnce(Error('offline'));
  await act(async () => {
    notify('logout', 'buyer');
  });
  expect(active.current.user).toBeNull();
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});
it('refreshes an already visible tab without repeating a logout or clearing another account', async () => {
  const active = await session();
  function notify(scope) {
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:lha-customer-lifecycle',
        newValue: JSON.stringify({ type: 'logout', scope, originTabId: 'other', messageId: scope }),
      }),
    );
  }
  await act(async () => notify('other'));
  expect(active.current.user.id).toBe('buyer');
  fetch.mockResolvedValueOnce(Response.json({ user: null }));
  await act(async () => notify('buyer'));
  expect(active.current.user).toBeNull();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(
    Array(2).fill('/api/customer?action=session'),
  );
});

it('invalidates an in-flight bootstrap when a different tab deletes the same account while offline', async () => {
  const original = Promise.withResolvers();
  fetch.mockImplementationOnce(() => original.promise).mockRejectedValueOnce(Error('offline'));
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  act(() =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:lha-customer-lifecycle',
        newValue: JSON.stringify({
          scope: 'buyer',
          messageId: crypto.randomUUID(),
          originTabId: 'other',
          type: 'delete-account',
        }),
      }),
    ),
  );
  await act(async () => original.resolve(Response.json({ user })));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.user).toBeNull();
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toBeNull();
});

it('never returns a deleted identity from a different tab’s late sign-in response', async () => {
  const active = await session();
  const original = Promise.withResolvers();
  fetch.mockImplementationOnce(() => original.promise).mockRejectedValueOnce(Error('offline'));
  const request = active.current.signIn(user.email, 'test-only');
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  await act(async () =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:lha-customer-lifecycle',
        newValue: JSON.stringify({
          scope: 'buyer',
          messageId: crypto.randomUUID(),
          originTabId: 'other',
          type: 'delete-account',
        }),
      }),
    ),
  );
  await act(async () => original.resolve(Response.json({ user })));
  expect((await request).data).toBeNull();
  expect(active.current.user).toBeNull();
});

it('retries cleanup on resume and never returns stale session data for a deleted identity', async () => {
  const active = await session();
  fetch.mockResolvedValueOnce(Response.json({ deleted: true }));
  await act(async () => active.current.deleteAccount());
  expect(active.current.user).toBeNull();
  // A suspended tab finished its previous write after this tab processed deletion.
  localStorage.setItem(deleted[0], 'stale');
  fetch.mockResolvedValueOnce(Response.json({ user }));
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(localStorage.getItem(deleted[0])).toBeNull();
  expect(localStorage.getItem('lha-cart:guest')).toBe('saved');
  expect(active.current.user).toBeNull();
  fetch.mockResolvedValueOnce(Response.json({ user }));
  await act(async () => {
    await expect(active.current.refresh()).resolves.toEqual({ user: null });
  });
});

// A separate tab shares localStorage, but cannot clear this document's
// sessionStorage or deliver events while this document is frozen.
function deleteInAnotherTab() {
  const frozen = Object.entries(sessionStorage);
  sessionStorage.clear();
  clearCustomerStorage(user.id, true);
  for (const [key, value] of frozen) sessionStorage.setItem(key, value);
  for (const key of deleted) localStorage.setItem(key, 'late write');
}

it('invalidates a frozen account and removes its stale drafts before a failed offline recheck', async () => {
  const active = await session();
  const marker = localStorage.getItem('lha-customer-lifetime:buyer');
  expect(marker).toBeTruthy();
  await act(async () => window.dispatchEvent(new PageTransitionEvent('pageshow')));
  expect(fetch).toHaveBeenCalledOnce();
  deleteInAnotherTab();
  expect(localStorage.getItem('lha-customer-lifetime:buyer')).toBeNull();
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toContain('Fixture');
  fetch.mockRejectedValueOnce(Error('offline'));
  await act(async () =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  expect(active.current.user).toBeNull();
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toBeNull();
  for (const key of deleted) expect(localStorage.getItem(key)).toBeNull();
  for (const key of preserved) expect(localStorage.getItem(key)).toBe('saved');
  expect(sessionStorage.getItem('lha-checkout-form:buyer2')).toContain('Other');
  await act(async () => {
    await expect(active.current.refresh()).resolves.toEqual({ user: null });
  });
});

it('recovers deletion on a fresh mount even if a stale account response is returned', async () => {
  const tab = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(tab.result.current.user?.id).toBe(user.id));
  tab.unmount();
  deleteInAnotherTab();
  const reopened = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(reopened.result.current.loading).toBe(false));
  expect(reopened.result.current.user).toBeNull();
  expect(sessionStorage.getItem('lha-checkout-form:buyer')).toBeNull();
  for (const key of deleted) expect(localStorage.getItem(key)).toBeNull();
  for (const key of preserved) expect(localStorage.getItem(key)).toBe('saved');
});

it('retains offline edits when shared lifetime storage is missing or inaccessible', async () => {
  const active = await session();
  localStorage.removeItem('lha-customer-lifetime:buyer');
  fetch.mockRejectedValueOnce(Error('offline'));
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(active.current.user.id).toBe(user.id);
  const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error('blocked');
  });
  fetch.mockRejectedValueOnce(Error('offline'));
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  blocked.mockRestore();
  expect(active.current.user.id).toBe(user.id);
  for (const key of deleted) expect(localStorage.getItem(key)).toBe('saved');
});

it('still confirms login and deletion if session storage fails to write and remove', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw Error('blocked');
  });
  const active = await session();
  fetch.mockResolvedValueOnce(Response.json({ deleted: true }));
  await act(async () => active.current.deleteAccount());
  expect(active.current.user).toBeNull();
});

it('shares a valid lifetime across tabs and never uses malformed local data for revocation', async () => {
  const key = 'lha-customer-lifetime:buyer';
  localStorage.setItem(key, JSON.stringify({ toString: false }));
  const first = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(first.result.current.user?.id).toBe(user.id));
  const marker = sessionStorage.getItem(key);
  expect(marker).toBeTruthy();
  first.unmount();
  sessionStorage.removeItem(key);
  const second = await session();
  expect(sessionStorage.getItem(key)).toBe(marker);
  localStorage.setItem(key, JSON.stringify({ toString: false }));
  fetch.mockResolvedValueOnce(Response.json({ deleted: true }));
  await act(async () => second.current.deleteAccount());
  expect(localStorage.getItem(key)).toBeNull();
  expect(second.current.user).toBeNull();
});

it('recovers a missed deletion while reconnecting without waiting for a fresh session response', async () => {
  const active = await session();
  deleteInAnotherTab();
  const sessionReply = Promise.withResolvers();
  fetch.mockImplementationOnce(() => sessionReply.promise);
  act(() => window.dispatchEvent(new Event('online')));
  expect(active.current.user).toBeNull();
  await act(async () => sessionReply.resolve(Response.json({ user })));
  expect(active.current.user).toBeNull();
  for (const key of deleted) expect(localStorage.getItem(key)).toBeNull();
});

it('retries publishing deletion evidence after the shared storage quota recovers', async () => {
  const active = await session();
  const key = 'lha-customer-lifetime:buyer';
  const token = sessionStorage.getItem(key);
  const block = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('quota');
  });
  fetch.mockResolvedValueOnce(Response.json({ deleted: true }));
  await act(async () => active.current.deleteAccount());
  expect(active.current.user).toBeNull();
  expect(localStorage.getItem(key)).toBe(JSON.stringify(token));
  block.mockRestore();
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(localStorage.getItem(key)).toBeNull();
  expect(localStorage.getItem('lha-revoked-lifetime:' + token)).toBe('true');
  expect(active.current.user).toBeNull();
});
