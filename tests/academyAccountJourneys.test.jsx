import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../src/context/LanguageContext';
import AccountPage from '../src/pages/AccountPage';
import { readCheckoutDraft, saveCheckoutDraft } from '../src/services/checkoutSession';

const session = vi.hoisted(() => ({}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => session.auth }));
vi.mock('../src/context/UserDataContext', () => ({ useUserData: () => session.data }));
vi.mock('../src/context/CartContext', () => ({ useCart: () => ({ count: 2 }) }));
vi.mock('../src/context/CompareContext', () => ({ useCompare: () => ({ count: 1 }) }));
vi.mock('../src/context/CommerceContext', () => ({ useCommerce: () => session.commerce }));
vi.mock('../src/components/common/CurrencySelector', () => ({ default: () => null }));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));
vi.mock('../src/hooks/useOrderHistory', () => ({
  useOrderHistory: () => [session.history, session.retry],
}));
vi.mock('../src/services/account/addressService', async (original) => ({
  ...(await original()),
  listAddresses: (...args) => session.addresses(...args),
}));
vi.mock('../src/utils/profileImage', () => ({
  validateProfileImage: (file) => session.validate(file),
  createProfileImageDataUrl: (file) => session.encode(file),
}));

const email = 'player@example.test';
const password = 'example-password';
const owner = { id: 'player', email, email_confirmed_at: '2026-12-01', user_metadata: {} };
const checkout = 'returnTo=%2Fcheckout';
const failure = { error: new Error('failed to fetch') };
const network = /account service could not be reached/i;
const button = (name) => screen.getByRole('button', { name });
const change = (input, value) => fireEvent.change(input, { target: { value } });
const click = async (name) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const submit = async () =>
  act(async () => {
    fireEvent.submit(document.querySelector('form'));
  });
function Route() {
  session.location = useLocation();
  return session.location.pathname === '/account' ? <AccountPage /> : null;
}
function open(query = '', user = owner, state = null) {
  session.auth.user = user;
  const [search, hash = ''] = query.split('#');
  const tree = () => (
    <MemoryRouter
      initialEntries={[
        { pathname: '/account', search: '?' + search, hash: hash ? '#' + hash : '', state },
      ]}
    >
      <LanguageProvider>
        <Route />
      </LanguageProvider>
    </MemoryRouter>
  );
  const view = render(tree());
  return () => view.rerender(tree());
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  session.auth = {
    cloudConfigured: true,
    configured: true,
    signIn: vi.fn(),
    signUp: vi.fn(),
    reset: vi.fn(),
    resendVerification: vi.fn(),
    updatePassword: vi.fn(),
    updateEmail: vi.fn(),
    applyProfileReceipt: vi.fn(),
    signOut: vi.fn(),
    deleteAccount: vi.fn(),
  };
  session.data = {
    wishlist: ['a'],
    profile: {
      first_name: 'Original',
      marketing_consent: false,
      marketing_version: 'b'.repeat(64),
    },
    flush: vi.fn().mockResolvedValue(undefined),
    saveProfile: vi.fn().mockImplementation(async (patch) => patch),
    clearPersonalization: vi.fn(),
    retrySync: vi.fn().mockResolvedValue(),
  };
  session.history = { state: 'success', orders: [] };
  session.commerce = { preferenceStatus: 'synced' };
  session.retry = vi.fn();
  session.addresses = vi.fn().mockResolvedValue([]);
  session.validate = vi.fn().mockResolvedValue({ valid: true });
  session.encode = vi.fn().mockResolvedValue('data:image/png;base64,AAAA');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no external requests')));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

it('preserves the guest draft across reset, sign-in and guest navigation and clears the old password', async () => {
  const draft = { email, city: 'Tripoli' };
  saveCheckoutDraft(null, draft);
  open(checkout, null);
  const input = screen.getByLabelText('Email');
  change(input, email.toUpperCase());
  const secret = document.querySelector('input[type=password]');
  change(secret, password);
  await click('Show password');
  expect(secret).toHaveAttribute('type', 'text');
  await click('Hide password');
  await click('Forgot password?');
  expect(document.querySelector('input[type=password]')).toBeNull();
  await click('Send reset link');
  expect(session.auth.reset).toHaveBeenCalledWith(email, '/checkout');
  expect(screen.getByText(/if this email has an account/i)).toBeVisible();
  await click('Sign in');
  expect(document.querySelector('input[type=password]')).toHaveValue('');
  const guest = screen.getByRole('link', { name: 'Return to guest checkout' });
  fireEvent.click(guest);
  expect(session.location.pathname).toBe('/checkout');
  expect(readCheckoutDraft(null)).toEqual(draft);
  expect(session.auth.signIn).not.toHaveBeenCalled();
});

it('retires an expired reset link, and does not request an email when the provider is unavailable', async () => {
  session.auth.cloudConfigured = false;
  open('mode=reset-password&' + checkout + '#recovery_id=expired', null);
  await click('Reset password');
  expect(session.location.hash).toBe('');
  change(screen.getByLabelText('Email'), email);
  await submit();
  expect(screen.getByText(/email recovery is unavailable/i)).toBeVisible();
  expect(session.auth.reset).not.toHaveBeenCalled();
  expect(session.auth.updatePassword).not.toHaveBeenCalled();
});

it('validates signup fields in order, dispatches one normalized request, and waits for a verified checkout login', async () => {
  const { auth } = session;
  auth.signUp.mockResolvedValue({ data: { session: null } });
  open(checkout, null);
  await click('Create account');
  const name = screen.getByLabelText('Full name');
  const address = screen.getByLabelText('Email');
  const [secret, confirm] = document.querySelectorAll('input[type=password]');
  for (const [field, value, message] of [
    [name, '<Test> Player One', /enter your full name/i],
    [address, email.toUpperCase(), /valid email address/i],
    [secret, password, /at least 8/i],
    [confirm, password, /passwords do not match/i],
  ]) {
    await submit();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', 'account-field-error');
    expect(auth.signUp).not.toHaveBeenCalled();
    change(field, value);
    expect(field).not.toHaveAttribute('aria-invalid');
  }
  await submit();
  expect(auth.signUp).toHaveBeenCalledExactlyOnceWith(
    email,
    password,
    {
      fullName: 'Test Player One',
      display_name: 'Test Player One',
      full_name: 'Test Player One',
      first_name: 'Test',
      last_name: 'Player One',
    },
    '/checkout',
  );
  expect(session.location.pathname).toBe('/account');
  auth.resendVerification.mockResolvedValueOnce(failure).mockResolvedValueOnce({});
  await click('Resend verification');
  expect(screen.getByText(network)).toBeVisible();
  await click('Resend verification');
  expect(auth.resendVerification).toHaveBeenLastCalledWith(email, '/checkout');
  expect(screen.getByText(/verification email sent again/i)).toBeVisible();
  await click('Go to sign in');
  expect(screen.getByLabelText('Email')).toHaveValue(email);
  await submit();
  expect(screen.getByRole('alert')).toHaveTextContent('Enter your password.');
  const login = document.querySelector('input[type=password]');
  change(login, password);
  auth.signIn
    .mockResolvedValueOnce({ error: new Error('invalid credentials') })
    .mockResolvedValueOnce({ error: new Error('email not confirmed') })
    .mockResolvedValueOnce({ data: { session: { user: owner } } });
  await submit();
  expect(login).toHaveAttribute('aria-invalid', 'true');
  change(login, password + '2');
  await submit();
  expect(button('Resend verification')).toBeEnabled();
  expect(session.location.pathname).toBe('/account');
  await submit();
  expect(auth.signIn).toHaveBeenLastCalledWith(email, password + '2');
  expect(session.location.pathname).toBe('/checkout');
});

it('returns immediately from a session-bearing signup without re-sending email', async () => {
  session.auth.signUp.mockResolvedValue({ data: { session: { user: owner } } });
  open('mode=signup&' + checkout, null);
  change(screen.getByLabelText('Full name'), 'Player');
  change(screen.getByLabelText('Email'), email);
  for (const input of document.querySelectorAll('input[type=password]')) change(input, password);
  await submit();
  expect(session.location.pathname).toBe('/checkout');
  expect(session.auth.resendVerification).not.toHaveBeenCalled();
});

it.each([
  [owner, '/checkout'],
  [{ ...owner, email_confirmed_at: null }, '/account'],
  [null, '/account'],
])(
  'requires a confirmed account before honoring the verification callback %#',
  (user, destination) => {
    open(checkout + '&verified=1&mode=signup', user);
    expect(session.location.pathname).toBe(destination);
    expect(session.location.search).not.toContain('verified');
    expect(session.location.search).not.toContain('mode');
  },
);

it('keeps newer edits while a previous save is pending and retries an email change without replaying accepted fields', async () => {
  const { auth, data } = session;
  const request = Promise.withResolvers();
  data.saveProfile.mockReturnValueOnce(request.promise);
  auth.updateEmail.mockResolvedValueOnce(failure).mockResolvedValueOnce({});
  const refresh = open('section=profile');
  change(screen.getByLabelText('Last name'), ' <Test> ');
  change(screen.getByLabelText('Display name'), 'Test Player');
  change(screen.getByLabelText('Phone number'), ' 123 ');
  change(screen.getByLabelText('Account email'), 'New@Example.Test');
  await submit();
  const patch = { last_name: 'Test', display_name: 'Test Player', phone: '123' };
  expect(data.saveProfile).toHaveBeenCalledExactlyOnceWith(patch);
  expect(auth.updateEmail).not.toHaveBeenCalled();
  await submit();
  expect(data.saveProfile).toHaveBeenCalledOnce();
  change(screen.getByLabelText('Last name'), 'Newer');
  await act(async () => request.resolve(patch));
  expect(auth.applyProfileReceipt).toHaveBeenCalledWith(patch);
  expect(screen.getByText(network)).toBeVisible();
  data.profile = { ...data.profile, ...patch };
  refresh();
  expect(screen.getByLabelText('Last name')).toHaveValue('Newer');
  await submit();
  expect(data.saveProfile).toHaveBeenLastCalledWith({ last_name: 'Newer' });
  expect(auth.updateEmail).toHaveBeenCalledTimes(2);
  expect(auth.updateEmail).toHaveBeenLastCalledWith('new@example.test');
  expect(screen.getByText(/check your new inbox/i)).toBeVisible();
  expect(screen.getByText(email)).toBeVisible();
});

it('resends verification only to the authenticated address even while a replacement is being typed', async () => {
  open('section=profile', { ...owner, email_confirmed_at: null });
  change(screen.getByLabelText('Account email'), 'other@example.test');
  session.auth.resendVerification.mockResolvedValueOnce(failure).mockResolvedValueOnce({});
  await click('Verify email');
  expect(screen.getByText(network)).toBeVisible();
  await click('Verify email');
  expect(session.auth.resendVerification.mock.calls).toEqual([[email], [email]]);
  expect(screen.getByText(/verification email sent/i)).toBeVisible();
  expect(session.auth.updateEmail).not.toHaveBeenCalled();
});

it('keeps the password draft on failure, clears it after confirmation, and distinguishes global logout', async () => {
  const { auth } = session;
  open('section=security');
  const secret = screen.getByLabelText('New password');
  change(secret, password);
  await click('Show password');
  expect(secret).toHaveAttribute('type', 'text');
  auth.updatePassword.mockResolvedValueOnce(failure).mockResolvedValueOnce({});
  await submit();
  expect(screen.getByText(network)).toBeVisible();
  expect(secret).toHaveValue(password);
  await submit();
  expect(auth.updatePassword.mock.calls).toEqual([[password], [password]]);
  expect(secret).toHaveValue('');
  expect(secret).toHaveAttribute('type', 'password');
  expect(screen.getByText('Password changed.')).toBeVisible();
  auth.signOut.mockResolvedValueOnce(failure).mockResolvedValueOnce({});
  await click('Sign out all devices');
  expect(screen.getByText(network)).toBeVisible();
  await click('Sign out all devices');
  expect(auth.signOut.mock.calls).toEqual([['global'], ['global']]);
  expect(session.data.flush).not.toHaveBeenCalled();
});

it('flushes only before local logout and does not claim success if session revocation failed', async () => {
  const { data, auth } = session;
  const flush = Promise.withResolvers();
  data.flush.mockReturnValueOnce(flush.promise).mockRejectedValueOnce(new Error('offline'));
  auth.signOut.mockResolvedValueOnce(failure).mockResolvedValueOnce({});
  open('section=profile');
  await click('Sign out');
  expect(button('Sign out')).toBeDisabled();
  expect(auth.signOut).not.toHaveBeenCalled();
  await act(async () => flush.resolve());
  expect(screen.getByText(network)).toBeVisible();
  expect(session.location.state).toBeNull();
  await click('Sign out');
  expect(auth.signOut.mock.calls).toEqual([['local'], ['local']]);
  expect(session.location.state).toEqual({ signedOut: true });
  expect(session.location.search).toBe('');
});

it('requires explicit confirmation for account removal, prevents a repeat while pending and reports central failure', async () => {
  const remove = Promise.withResolvers();
  session.auth.deleteAccount.mockReturnValueOnce(remove.promise);
  open('section=security');
  await click('Delete account');
  await click('Cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(session.auth.deleteAccount).not.toHaveBeenCalled();
  await click('Delete account');
  const confirm = within(
    screen.getByRole('dialog', { name: 'Permanently delete your account?' }),
  ).getByRole('button', { name: 'Delete account' });
  fireEvent.click(confirm);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(button('Delete account')).toBeDisabled();
  expect(session.auth.deleteAccount).toHaveBeenCalledOnce();
  await act(async () => remove.reject(failure.error));
  expect(screen.getByText(network)).toBeVisible();
  expect(button('Delete account')).toBeEnabled();
  expect(session.data.clearPersonalization).not.toHaveBeenCalled();
});

it('keeps personalization clearing separate from account removal and waits for an affirmative result', async () => {
  const { auth, data } = session;
  data.clearPersonalization
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(true);
  open('section=preferences');
  await click('Clear personalization history');
  await click('Cancel');
  expect(data.clearPersonalization).not.toHaveBeenCalled();
  await click('Clear personalization history');
  for (let n = 1; n <= 2; n += 1) {
    await click('Clear history');
    expect(data.clearPersonalization).toHaveBeenCalledTimes(n);
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(screen.queryByText('Saved history cleared.')).toBeNull();
  }
  await click('Clear history');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('Saved history cleared.')).toBeVisible();
  expect(auth.deleteAccount).not.toHaveBeenCalled();
});

it('rejects a mismatched consent receipt even if polling the replacement profile fails', async () => {
  const { auth, data } = session;
  const refresh = open('section=preferences');
  for (const [status, message] of [
    ['synced', 'Synced'],
    ['syncing', 'Synchronizing…'],
    ['offline', 'Saved locally — offline'],
    ['error', 'Saved locally — sync pending'],
    ['local', 'Saved locally'],
  ]) {
    session.commerce.preferenceStatus = status;
    refresh();
    expect(screen.getByText(message)).toBeVisible();
  }
  fireEvent.click(screen.getByRole('checkbox'));
  data.saveProfile.mockResolvedValueOnce({ marketing_consent: false });
  data.retrySync.mockRejectedValueOnce(failure.error);
  await submit();
  expect(data.saveProfile).toHaveBeenCalledExactlyOnceWith({
    marketingConsent: true,
    marketing_version: data.profile.marketing_version,
  });
  expect(data.retrySync).toHaveBeenCalledOnce();
  expect(auth.applyProfileReceipt).not.toHaveBeenCalled();
  expect(screen.queryByText('Preferences saved.')).toBeNull();
  expect(button('Save preferences')).toBeEnabled();
});

it('keeps the prior photo through cancelled, invalid, unconfirmed, and rejected avatar edits', async () => {
  const { data, auth, validate, encode } = session;
  const original = 'data:image/png;base64,BBBB';
  data.profile.avatar_url = original;
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fixture');
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  open('section=profile');
  const input = screen.getByLabelText('Choose profile photo');
  const editor = input.closest('.account-heading');
  expect(within(editor).getByLabelText('Change photo')).toBe(input);
  expect(within(editor).getByRole('button', { name: 'Remove profile photo' })).toHaveAttribute(
    'type',
    'button',
  );
  expect(button('Save profile').closest('form')).not.toContainElement(editor);
  const choose = async (files) =>
    act(async () => {
      fireEvent.change(input, { target: { files } });
    });
  await choose([]);
  expect(validate).not.toHaveBeenCalled();
  validate.mockResolvedValueOnce({ valid: false });
  const files = [new File(['synthetic'], 'avatar.png', { type: 'image/png' })];
  await choose(files);
  expect(screen.getByText(/choose a valid photo under 8 MB/i)).toBeVisible();
  expect(encode).not.toHaveBeenCalled();
  expect(data.saveProfile).not.toHaveBeenCalled();
  data.saveProfile
    .mockResolvedValueOnce({ avatar_url: original })
    .mockResolvedValueOnce({ avatar_url: original });
  await choose(files);
  expect(encode).toHaveBeenCalledExactlyOnceWith(files[0]);
  expect(revoke).toHaveBeenCalledWith('blob:fixture');
  await click('Remove profile photo');
  expect(data.saveProfile).toHaveBeenLastCalledWith({ avatarUrl: '' });
  expect(auth.applyProfileReceipt).not.toHaveBeenCalled();
  expect(document.querySelector('.avatar img')).toHaveAttribute('src', original);
  expect(input).toBeEnabled();
});

it('preserves checkout across account section navigation, address lookup and direct return', async () => {
  const draft = { email, city: 'Tripoli' };
  saveCheckoutDraft(owner.id, draft);
  open(checkout);
  expect(screen.getByRole('link', { name: /Shopping bag/ })).toHaveAttribute('href', '/cart');
  change(screen.getByLabelText('Account section'), 'saved');
  expect(screen.getByRole('link', { name: /Favorites/ })).toHaveAttribute('href', '/favorites');
  expect(screen.getByRole('link', { name: /Compare/ })).toHaveAttribute('href', '/compare');
  await click('Overview');
  expect(session.location.search).toBe('?' + checkout);
  await click('Addresses');
  expect(session.addresses).toHaveBeenCalledWith(owner.id, { signal: expect.any(AbortSignal) });
  fireEvent.click(screen.getByRole('link', { name: 'Return to checkout' }));
  expect(session.location.pathname).toBe('/checkout');
  expect(readCheckoutDraft(owner.id)).toEqual(draft);
});

it('distinguishes partial, failed, loading, empty and paged receipts, preserving exact tracking links', async () => {
  const { history } = session;
  history.state = 'loading';
  const refresh = open('section=orders');
  expect(screen.getByText('Loading orders…')).toBeVisible();
  history.state = 'error';
  refresh();
  expect(screen.getByText('We could not load your orders.')).toBeVisible();
  await click('Retry');
  expect(session.retry).toHaveBeenCalledOnce();
  history.state = 'retrying';
  refresh();
  expect(button('Retrying…')).toBeDisabled();
  history.state = 'success';
  refresh();
  expect(screen.getByText('No orders yet.')).toBeVisible();
  history.state = 'partial';
  history.orders = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    orderNumber: 'LH-ORD-100000' + i,
    createdAt: '2026-12-10',
    displayCurrency: 'LYD',
    displayTotal: 501 + i,
    orderStatus: 'received',
    paymentStatus: 'paid',
  }));
  refresh();
  expect(screen.getByText(/some orders may be missing/i)).toBeVisible();
  expect(screen.getAllByRole('article')).toHaveLength(5);
  await click('Show more orders');
  expect(screen.getAllByRole('article')).toHaveLength(6);
  expect(screen.getByText('506.00 LYD')).toBeVisible();
  expect(screen.getByRole('link', { name: /^View order\s*LH-ORD-1000005$/ })).toHaveAttribute(
    'href',
    '/order-tracking/LH-ORD-1000005',
  );
  expect(screen.queryByRole('button', { name: 'Show more orders' })).toBeNull();
  history.state = 'success';
  refresh();
  expect(screen.queryByText(/some orders may be missing/i)).toBeNull();
});

it('never resumes checkout from a password success without a confirmed session and serializes duplicate submissions', async () => {
  const { auth } = session;
  const pending = Promise.withResolvers();
  auth.recovering = true;
  auth.updatePassword
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ data: { session: { user: owner } } });
  const tag = 'a'.repeat(64);
  open('mode=reset-password&' + checkout + '#recovery_id=' + tag, null);
  const fields = [...document.querySelectorAll('input[type=password]')];
  fields.forEach((field) => change(field, password));
  await click('Show password');
  expect(fields.map((field) => field.type)).toEqual(['text', 'text']);
  await submit();
  await submit();
  expect(auth.updatePassword).toHaveBeenCalledExactlyOnceWith(password, tag);
  await act(async () => pending.resolve({ data: { session: null } }));
  expect(session.location.pathname).toBe('/account');
  expect(screen.queryByText('Password updated.')).toBeNull();
  expect(button('Save new password')).toBeEnabled();
  await submit();
  expect(auth.updatePassword).toHaveBeenCalledTimes(2);
  expect(session.location.pathname).toBe('/checkout');
});

it('binds a reversal during a pending consent save to the accepted version', async () => {
  const { data } = session;
  const pending = Promise.withResolvers();
  const accepted = 'd'.repeat(64);
  data.saveProfile
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ marketing_consent: false, marketing_version: 'e'.repeat(64) });
  open('section=preferences');
  const consent = screen.getByRole('checkbox');
  fireEvent.click(consent);
  await submit();
  fireEvent.click(consent);
  await act(async () => pending.resolve({ marketing_consent: true, marketing_version: accepted }));
  expect(consent).not.toBeChecked();
  await submit();
  expect(data.saveProfile.mock.calls).toEqual([
    [{ marketingConsent: true, marketing_version: data.profile.marketing_version }],
    [{ marketingConsent: false, marketing_version: accepted }],
  ]);
  expect(data.retrySync).not.toHaveBeenCalled();
});

it.each([true, false])(
  'centers the first invalid email using the reduced motion preference %s',
  async (reduced) => {
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
    open('', null);
    const input = screen.getByLabelText('Email');
    input.scrollIntoView = vi.fn();
    await submit();
    await waitFor(() => expect(input).toHaveFocus());
    expect(input.scrollIntoView).toHaveBeenCalledWith({
      block: 'center',
      behavior: reduced ? 'auto' : 'smooth',
    });
    expect(session.auth.signIn).not.toHaveBeenCalled();
  },
);

it('keeps a signed-out checkout available when the account provider is disabled', () => {
  session.auth.configured = false;
  open(checkout, null, { signedOut: true });
  expect(screen.getByText('You’re signed out.')).toBeVisible();
  expect(screen.getByText(/Account sign-in is currently unavailable/i)).toBeVisible();
  expect(button('Sign in')).toBeDisabled();
  expect(screen.getByRole('link', { name: 'Return to guest checkout' })).toHaveAttribute(
    'href',
    '/checkout',
  );
});

it('shows password confirmation only in security and keeps the account email visible without metadata', async () => {
  session.data.profile = {};
  session.history.state = 'loading';
  open('section=security', { id: owner.id, email }, { passwordUpdated: true });
  expect(screen.getByText('New password saved.')).toBeVisible();
  expect(screen.getByText(email)).toBeVisible();
  expect(screen.getByRole('img', { name: /profile photo$/ })).toBeVisible();
  await click('Overview');
  expect(screen.queryByText('New password saved.')).toBeNull();
  expect(screen.getByRole('link', { name: 'Orders' })).toHaveAttribute(
    'href',
    '/account?section=orders',
  );
});

it('blocks a queued deletion confirmation while a password change is in progress', async () => {
  const pending = Promise.withResolvers();
  session.auth.updatePassword.mockReturnValueOnce(pending.promise);
  open('section=security');
  change(screen.getByLabelText('New password'), password);
  await click('Delete account');
  await submit();
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete account' }));
  expect(session.auth.updatePassword).toHaveBeenCalledOnce();
  expect(session.auth.deleteAccount).not.toHaveBeenCalled();
  await act(async () => pending.resolve({}));
  await click('Cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('releases each preview if a second queued file selection arrives before validation finishes', async () => {
  const pending = Promise.withResolvers();
  session.validate.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ valid: false });
  vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:one').mockReturnValueOnce('blob:two');
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  open('section=profile');
  const input = screen.getByLabelText('Choose profile photo');
  const choose = (name) =>
    fireEvent.change(input, { target: { files: [new File(['invalid'], name)] } });
  choose('first.png');
  expect(input).toBeDisabled();
  await act(async () => {
    choose('second.png');
  });
  await act(async () => pending.resolve({ valid: false }));
  expect(revoke).toHaveBeenCalledWith('blob:one');
  expect(revoke).toHaveBeenCalledWith('blob:two');
  expect(session.data.saveProfile).not.toHaveBeenCalled();
  expect(input).toBeEnabled();
});

it('discards another account’s unsaved contact fields when a replacement session has incomplete metadata', () => {
  const refresh = open('section=profile');
  change(screen.getByLabelText('Account email'), 'pending@example.test');
  change(screen.getByLabelText('Phone number'), '123456789');
  session.auth.user = { id: 'replacement' };
  session.data.profile = {};
  refresh();
  expect(screen.getByLabelText('Account email')).toHaveValue('');
  expect(screen.getByLabelText('Phone number')).toHaveValue('');
  expect(screen.queryByText(email)).toBeNull();
  expect(session.data.saveProfile).not.toHaveBeenCalled();
  expect(session.auth.updateEmail).not.toHaveBeenCalled();
});
