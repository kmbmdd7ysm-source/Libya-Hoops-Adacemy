import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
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
