import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { LanguageProvider } from '../src/context/LanguageContext';
import {
  prepareCheckoutSignIn,
  readCheckoutCart,
  readCheckoutDraft,
  resumeRecoveredCheckout,
  saveCheckoutDraft,
} from '../src/services/checkoutSession';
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
let auth, navigate, current;
function Page() {
  auth = useAuth();
  navigate = useNavigate();
  current = useLocation();
  return current.search.includes('mode=reset-password') ? <AccountPage /> : null;
}
function openForm(session, tag = first, query = '') {
  fetch.mockResolvedValueOnce(Response.json(session));
  return render(
    <MemoryRouter initialEntries={[formUrl.replace('#', query + '#') + tag]}>
      <LanguageProvider>
        <AuthProvider>
          <Page />
        </AuthProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());
it.each([
  [signedIn, first],
  [pending, ''],
  [pending, 'invalid'],
  [pending, first + '&recovery_id=' + second],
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

const owner = { id: 'customer', email: 'a@example.test', email_confirmed_at: '2026-11-01' };
const draft = { email: ' A@Example.test ', city: 'Tripoli' };
it.each([
  ['&returnTo=%2Fcheckout', '/checkout'],
  ['&returnTo=%2Fcheckout%2Fsuccess', '/account'],
  ['&returnTo=%2Fcheckout&returnTo=%2Fshop', '/account'],
  ['&returnTo=%2Fcheckout%3Ftoken%3Dsecret', '/account'],
  ['&returnTo=%2Faccount%23account_action%3Dx', '/account'],
])(
  'resumes only the exact requested checkout after a verified password reset %s',
  async (query, path) => {
    saveCheckoutDraft(null, { ...draft, agree: true });
    prepareCheckoutSignIn();
    const screen = openForm(pending, first, query);
    await screen.findByRole('heading', { name: 'Choose a new password' });
    const fields = screen.container.querySelectorAll('input[type=password]');
    expect(fields).toHaveLength(2);
    for (const input of fields) fireEvent.change(input, { target: { value: 'fixture-secret' } });
    for (const input of fields) expect(input).toHaveValue('fixture-secret');
    fetch.mockResolvedValueOnce(
      Response.json({ user: { ...owner, emailVerifiedAt: owner.email_confirmed_at } }),
    );
    await act(async () => fireEvent.submit(screen.container.querySelector('form')));
    // Submitting the DOM event does not await the session write or replace navigation.
    await waitFor(() =>
      expect(current.pathname + current.search + current.hash).toBe(
        path === '/checkout' ? path : '/account?section=security',
      ),
    );
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/customer?action=session',
      '/api/customer?action=redeem',
    ]);
    expect(fetch.mock.lastCall[1].method).toBe('POST');
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toEqual({
      password: 'fixture-secret',
      recoveryId: first,
    });
    expect(auth.user?.id).toBe(owner.id);
    if (path === '/checkout') {
      expect(JSON.parse(sessionStorage.getItem('lha-checkout-sign-in')).userId).toBe(owner.id);
      readCheckoutCart('other');
      expect(readCheckoutDraft('other')).toBeNull();
    } else expect(sessionStorage.getItem('lha-checkout-sign-in')).toBeNull();
    readCheckoutCart(owner.id);
    expect(readCheckoutDraft(owner.id)).toEqual(
      path === '/checkout' ? { email: owner.email, city: draft.city } : null,
    );
  },
);
it('keeps recovery drafts tab-bound, time-bound and scoped to the matching verified email', () => {
  saveCheckoutDraft(null, draft);
  resumeRecoveredCheckout(owner);
  expect(readCheckoutDraft(owner.id)).toBeNull();
  for (const account of [
    null,
    { ...owner, email_confirmed_at: null },
    { ...owner, email: 'other@example.test' },
  ]) {
    prepareCheckoutSignIn();
    resumeRecoveredCheckout(account);
    expect(readCheckoutDraft(owner.id)).toBeNull();
    expect(sessionStorage.getItem('lha-checkout-sign-in')).toBeNull();
  }
  prepareCheckoutSignIn();
  saveCheckoutDraft(null, { city: 'Tripoli' });
  resumeRecoveredCheckout(owner);
  expect(readCheckoutDraft(owner.id)).toBeNull();
  prepareCheckoutSignIn();
  sessionStorage.setItem(
    'lha-checkout-form:guest',
    JSON.stringify({ form: draft, expires: Date.now() - 1 }),
  );
  resumeRecoveredCheckout(owner);
  expect(readCheckoutDraft(owner.id)).toBeNull();
  saveCheckoutDraft(null, draft);
  prepareCheckoutSignIn();
  saveCheckoutDraft(owner.id, { city: 'Benghazi' });
  resumeRecoveredCheckout(owner);
  expect(readCheckoutDraft(owner.id)).toEqual({ city: 'Benghazi' });
});

it.each(['lha-checkout-sign-in', 'lha-checkout-form:customer'])(
  'keeps a guest draft private when recovery cannot save %s',
  (key) => {
    saveCheckoutDraft(null, draft);
    prepareCheckoutSignIn();
    const original = Storage.prototype.setItem;
    const fail = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (k, v) {
      if (k === key) throw new Error('quota');
      original.call(this, k, v);
    });
    try {
      resumeRecoveredCheckout(owner);
    } finally {
      fail.mockRestore();
    }
    readCheckoutCart(owner.id);
    expect(readCheckoutDraft(owner.id)).toBeNull();
    expect(readCheckoutDraft(null)).toEqual(draft);
  },
);
