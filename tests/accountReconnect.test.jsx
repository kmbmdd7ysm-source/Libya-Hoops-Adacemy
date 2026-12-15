import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderHook, act, cleanup, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../src/context/AuthContext';

const account = {
  id: 'customer',
  email: 'buyer@example.invalid',
  profile: { display_name: 'Buyer' },
};
const session = (user = account) => Response.json({ user });
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => session()),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function start() {
  const h = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(h.result.current.loading).toBe(false));
  return h;
}
it('rechecks an established account on reconnection and drops an expired session', async () => {
  const h = await start();
  expect(h.result.current.user.id).toBe('customer');
  fetch.mockResolvedValueOnce(session(null));
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(h.result.current.user).toBeNull();
  expect(h.result.current.session).toBeNull();
});
it('ignores a late session response after explicitly signing out on all devices', async () => {
  const h = await start();
  const slow = Promise.withResolvers();
  fetch.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(Response.json({ ok: true }));
  const pending = h.result.current.refresh();
  await act(async () => {
    await h.result.current.signOut('global');
  });
  expect(fetch.mock.calls.at(-1)[0]).toContain('action=logout-all');
  await act(async () => {
    slow.resolve(session());
    await pending;
  });
  expect(h.result.current.user).toBeNull();
});
it('keeps a failed login separate from a confirmed account', async () => {
  fetch
    .mockResolvedValueOnce(session(null))
    .mockResolvedValueOnce(new Response('', { status: 503 }));
  const h = await start();
  const result = await h.result.current.signIn('buyer@example.invalid', 'test-only');
  expect(result.error.status).toBe(503);
  expect(h.result.current.user).toBeNull();
  await act(async () => {
    await h.result.current.signIn('buyer@example.invalid', 'test-only');
  });
  expect(h.result.current.session.user.id).toBe('customer');
});
it('confirms profile metadata for the active account only', async () => {
  const h = await start();
  fetch.mockResolvedValueOnce(Response.json({ display_name: 'Revised' }));
  await act(async () => {
    await h.result.current.updateMetadata({ fullName: 'Revised' });
  });
  expect(h.result.current.user.user_metadata.display_name).toBe('Revised');
  const options = fetch.mock.calls.at(-1)[1];
  expect(JSON.parse(options.body)).toEqual({ display_name: 'Revised' });
  expect(options.headers['X-LHA-Customer-Id']).toBe(account.id);
  fetch.mockRejectedValueOnce(new Error('request failed'));
  const failure = await h.result.current.updateMetadata({ fullName: 'Pending' });
  expect(failure.error).toBeTruthy();
  expect(h.result.current.user.user_metadata.display_name).toBe('Revised');
});
it('does not report a profile deletion until it is confirmed', async () => {
  const h = await start();
  fetch
    .mockResolvedValueOnce(new Response('', { status: 409 }))
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ deleted: true }));
  await expect(h.result.current.deleteAccount()).rejects.toMatchObject({ status: 409 });
  expect(h.result.current.user.id).toBe(account.id);
  await expect(h.result.current.deleteAccount()).rejects.toThrow('Account deletion unconfirmed');
  expect(h.result.current.user.id).toBe(account.id);
  await act(async () => {
    await h.result.current.deleteAccount();
  });
  expect(h.result.current.user).toBeNull();
});
