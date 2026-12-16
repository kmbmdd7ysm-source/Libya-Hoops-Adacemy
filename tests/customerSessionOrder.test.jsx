import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth, bootstrap } from '../src/context/AuthContext';
import { customerRequest } from '../src/services/customer';
vi.mock('../src/services/customer', () => ({ customerRequest: vi.fn() }));
let auth;
function Current() {
  auth = useAuth();
  return null;
}
const user = (id) => ({ id, email: id + '@example.invalid', profile: {} });
function deferred() {
  let resolve;
  const promise = new Promise((yes) => {
    resolve = yes;
  });
  return { resolve, promise };
}
beforeEach(() => {
  vi.resetAllMocks();
});
it('ignores a session refresh started before a completed sign-out', async () => {
  customerRequest.mockResolvedValueOnce({ user: user('first') });
  render(
    <AuthProvider>
      <Current />
    </AuthProvider>,
  );
  await waitFor(() => expect(auth.user?.id).toBe('first'));
  const gate = deferred();
  customerRequest.mockReturnValueOnce(gate.promise).mockResolvedValueOnce({});
  const refresh = auth.refresh();
  await act(async () => {
    await auth.signOut();
  });
  await act(async () => {
    gate.resolve({ user: user('first') });
    await refresh;
  });
  expect(auth.user).toBeNull();
  expect(auth.session).toBeNull();
});
it('keeps a successful sign-in when an older bootstrap read finishes afterward', async () => {
  const gate = deferred();
  customerRequest.mockReturnValueOnce(gate.promise).mockResolvedValueOnce({ user: user('second') });
  render(
    <AuthProvider>
      <Current />
    </AuthProvider>,
  );
  await act(async () => {
    await auth.signIn('second@example.invalid', 'fixture');
  });
  await act(async () => {
    gate.resolve({ user: null });
    await gate.promise;
  });
  expect(auth.loading).toBe(false);
  expect(auth.user.id).toBe('second');
});
it('serializes session cookies when a sign-out follows an unfinished sign-in', async () => {
  customerRequest.mockResolvedValueOnce({ user: null });
  render(
    <AuthProvider>
      <Current />
    </AuthProvider>,
  );
  await waitFor(() => expect(auth.loading).toBe(false));
  const delayed = deferred();
  customerRequest.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce({});
  await act(async () => {
    const first = auth.signIn('user@example.invalid', 'test');
    const last = auth.signOut('global');
    await Promise.resolve();
    expect(customerRequest.mock.calls.map(([action]) => action)).toEqual(['session', 'login']);
    delayed.resolve({ user: user('first') });
    expect((await first).error.message).toBe('Account changed');
    expect((await last).error).toBeNull();
  });
  expect(customerRequest.mock.lastCall[0]).toBe('logout-all');
  expect(auth.user).toBeNull();
});
it('recovers from an unavailable bootstrap and submits account changes using the active id', async () => {
  customerRequest
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ user: user('active') })
    .mockResolvedValue({});
  render(
    <AuthProvider>
      <Current />
    </AuthProvider>,
  );
  await waitFor(() => expect(auth.loading).toBe(false));
  expect(auth.sessionConfirmed).toBe(false);
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(auth.user.id).toBe('active');
  await act(async () => {
    await auth.signUp('new@example.invalid', 'fixture', { fullName: 'New Member' }, '/checkout');
    await auth.resendVerification('new@example.invalid', '/checkout');
    await auth.reset('new@example.invalid');
    await auth.updatePassword('fixture');
    await auth.updateEmail('updated@example.invalid');
  });
  expect(customerRequest.mock.calls.slice(2).map(([action]) => action)).toEqual([
    'register',
    'resend',
    'recover',
    'password',
    'change-email',
  ]);
  expect(customerRequest.mock.calls.at(-2)[1].userId).toBe('active');
  expect(customerRequest.mock.lastCall[1].userId).toBe('active');
});
const recoveryId = 'a'.repeat(64);
it('does not redirect a newer action or an unrelated route after a delayed link succeeds', async () => {
  sessionStorage.clear();
  const link = (token) => ({
    hash: '#account_action=' + token,
    href: 'https://academy.example/account?returnTo=%2Fcheckout#account_action=' + token,
    replace: vi.fn(),
  });
  const first = link('first');
  const second = link('second');
  const old = deferred();
  const current = deferred();
  customerRequest.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  const initial = bootstrap(first);
  const latest = bootstrap(second);
  old.resolve({ user: user('first') });
  await initial;
  const duplicate = bootstrap(second);
  expect(customerRequest).toHaveBeenCalledTimes(2);
  second.href = 'https://academy.example/shop?returnTo=%2Fcheckout';
  current.resolve({ user: user('second') });
  await Promise.all([latest, duplicate]);
  expect(first.replace).not.toHaveBeenCalled();
  expect(second.replace).not.toHaveBeenCalled();
  expect(sessionStorage.getItem('lha-checkout-sign-in')).toBeNull();
});
it.each([
  [true, '/account?returnTo=%2Fcheckout&mode=reset-password#recovery_id=' + recoveryId],
  [false, '/account?returnTo=%2Fcheckout&verified=1'],
])(
  'clears a one-time account action before redirect, reset=%s',
  async (requiresPassword, target) => {
    const replace = vi.fn();
    const location = new URL(
      'https://academy.example/account?returnTo=%2Fcheckout#account_action=fixture',
    );
    sessionStorage.clear();
    try {
      customerRequest.mockResolvedValueOnce({
        requiresPassword,
        recoveryId,
        user: requiresPassword ? null : user('confirmed'),
      });
      const targetLocation = { hash: location.hash, href: location.href, replace };
      await Promise.all([bootstrap(targetLocation), bootstrap(targetLocation)]);
      expect(replace).toHaveBeenCalledWith(target);
      expect(customerRequest).toHaveBeenCalledTimes(1);
      expect(customerRequest.mock.calls[0][0]).toBe('redeem');
      expect(Boolean(sessionStorage.getItem('lha-checkout-sign-in'))).toBe(!requiresPassword);
      if (requiresPassword) {
        customerRequest.mockResolvedValueOnce({ requiresPassword: true, user: null });
        render(
          <AuthProvider>
            <Current />
          </AuthProvider>,
        );
        await waitFor(() => expect(auth.recovering).toBe(true));
        customerRequest.mockResolvedValueOnce({ user: user('new') });
        await act(async () => {
          await auth.updatePassword('new password', recoveryId);
        });
        expect(customerRequest.mock.lastCall[0]).toBe('redeem');
        expect(customerRequest.mock.lastCall[1].body).toEqual({
          password: 'new password',
          recoveryId,
        });
        expect(auth.recovering).toBe(false);
      }
    } finally {
      sessionStorage.clear();
    }
  },
);
it('preserves a confirmed session during transient network failures', async () => {
  customerRequest
    .mockResolvedValueOnce({ user: user('stable') })
    .mockRejectedValue(new Error('offline'));
  render(
    <AuthProvider>
      <Current />
    </AuthProvider>,
  );
  await waitFor(() => expect(auth.user?.id).toBe('stable'));
  await act(async () => window.dispatchEvent(new Event('online')));
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(customerRequest).toHaveBeenCalledTimes(3);
  expect(auth.user.id).toBe('stable');
});
