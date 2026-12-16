import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { LanguageProvider } from '../src/context/LanguageContext';
import AccountPage from '../src/pages/AccountPage';

vi.mock('../src/context/UserDataContext', () => ({ useUserData: () => ({}) }));
vi.mock('../src/context/CartContext', () => ({ useCart: () => ({}) }));
vi.mock('../src/context/CompareContext', () => ({ useCompare: () => ({}) }));
vi.mock('../src/context/CommerceContext', () => ({ useCommerce: () => ({}) }));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));
vi.mock('../src/hooks/useOrderHistory', () => ({ useOrderHistory: () => [{}] }));
const formUrl = '/account?mode=reset-password#recovery_id=';
const first = 'a'.repeat(64);
const second = 'b'.repeat(64);
const pending = { user: null, requiresPassword: true };
const signedIn = { user: { id: 'other', email: 'other@example.test' } };
let auth, navigate;
function Page() {
  auth = useAuth();
  navigate = useNavigate();
  return <AccountPage />;
}
function openForm(session, tag = first) {
  fetch.mockResolvedValueOnce(Response.json(session));
  return render(
    <MemoryRouter initialEntries={[formUrl + tag]}>
      <LanguageProvider>
        <AuthProvider>
          <Page />
        </AuthProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());
it.each([
  [signedIn, first],
  [pending, ''],
  [pending, 'invalid'],
])('keeps the expired reset route separate from account security %#', async (session, tag) => {
  const screen = openForm(session, tag);
  await screen.findByRole('heading', { name: 'Request a new reset link' });
  expect(screen.container.querySelector('input[type=password]')).toBeNull();
  expect(fetch).toHaveBeenCalledOnce();
});
it('clears a password draft on a link switch and closes the form if another account signs in', async () => {
  const screen = openForm(pending);
  await screen.findByRole('heading', { name: 'Choose a new password' });
  const passwords = () => [...screen.container.querySelectorAll('input[type=password]')];
  const enter = () => {
    expect(passwords()).toHaveLength(2);
    for (const input of passwords())
      fireEvent.change(input, { target: { value: 'fixture-secret' } });
  };
  enter();
  await act(async () => navigate(formUrl + second));
  expect(passwords().map((input) => input.value)).toEqual(['', '']);
  enter();
  fetch.mockResolvedValueOnce(Response.json({ error: 'Expired session' }, { status: 409 }));
  await act(async () => fireEvent.submit(screen.container.querySelector('form')));
  expect(fetch.mock.lastCall[0]).toBe('/api/customer?action=redeem');
  expect(JSON.parse(fetch.mock.lastCall[1].body)).toEqual({
    recoveryId: second,
    password: 'fixture-secret',
  });
  fetch.mockResolvedValueOnce(Response.json(signedIn));
  await act(async () => {
    await auth.refresh();
  });
  await waitFor(() => expect(auth.user?.id).toBe('other'));
  expect(passwords()).toHaveLength(0);
  expect(fetch).toHaveBeenCalledTimes(3);
});
