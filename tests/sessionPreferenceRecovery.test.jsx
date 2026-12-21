import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, bootstrap, useAuth } from '../src/context/AuthContext';
import { CommerceProvider, useCommerce } from '../src/context/CommerceContext';
import { LanguageProvider } from '../src/context/LanguageContext';
import useBagQuote from '../src/hooks/useBagQuote';
import {
  writePendingCommercePreference,
  readCountryPreference,
  readCurrencyPreference,
} from '../src/services/commercePreferences';
import { customerRequest } from '../src/services/customer';

vi.mock('../src/services/customer', () => ({ customerRequest: vi.fn() }));
vi.mock('../src/context/CartContext', () => ({
  useCart: () => ({ items: [{ price: 12, quantity: 2 }], subtotal: 24, hasPhysical: true }),
}));

const user = (id) => ({ id, email: id + '@example.invalid' });
const profile = (currency, country) => ({
  preferred_currency: currency,
  preferred_country: country,
});
const gate = () => Promise.withResolvers();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  customerRequest.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      if (url === '/api/commerce-settings') return Response.json({ ok: true, usdToLydRate: 10 });
      return new Response(null, { status: 503 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

it('a failed one-time link cannot unlock a second redemption or cause a checkout cart transfer', async () => {
  const link = (token) => ({
    href: 'https://academy.example/account#account_action=' + token,
    hash: '#account_action=' + token,
    replace: vi.fn(),
  });
  const expired = link('expired'),
    current = link('current');
  const first = gate(),
    second = gate();
  customerRequest.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const older = bootstrap(expired);
  const valid = bootstrap(current);
  first.reject(new Error('expired'));
  await expect(older).rejects.toThrow('expired');
  const remount = bootstrap(current);
  expect(customerRequest).toHaveBeenCalledTimes(2);
  second.resolve({ user: user('active') });
  await Promise.all([valid, remount]);
  expect(expired.replace).not.toHaveBeenCalled();
  expect(current.replace).toHaveBeenCalledOnce();
  expect(current.replace).toHaveBeenCalledWith('/account?verified=1');
  expect(sessionStorage.getItem('lha-checkout-sign-in')).toBeNull();
});

it('keeps a newer visibility refresh when a slow bootstrap fails and the tab is then hidden', async () => {
  const stale = gate();
  customerRequest
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce({ user: user('latest') });
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(result.current.user).toMatchObject({ id: 'latest', user_metadata: {} });
  await act(async () => {
    stale.reject(new Error('offline'));
  });
  expect(result.current).toMatchObject({
    loading: false,
    sessionConfirmed: true,
    user: { id: 'latest' },
  });
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(customerRequest).toHaveBeenCalledTimes(2);
});

it('does not re-open a session after unmount when the initial request fails', async () => {
  const pending = gate();
  customerRequest.mockReturnValueOnce(pending.promise);
  const { unmount } = renderHook(useAuth, { wrapper: AuthProvider });
  unmount();
  await act(async () => {
    pending.reject(new Error('closed'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
  });
  expect(customerRequest).toHaveBeenCalledOnce();
});

it('scopes metadata aliases to the original user and discards late profile writes after a switch', async () => {
  const delayed = gate();
  customerRequest
    .mockResolvedValueOnce({ user: user('one') })
    .mockResolvedValueOnce({ display_name: 'Member' })
    .mockReturnValueOnce(delayed.promise)
    .mockResolvedValueOnce({ user: { ...user('two'), profile: { display_name: 'Next' } } });
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(async () => {
    await result.current.updateMetadata({ full_name: 'Member' });
  });
  expect(customerRequest).toHaveBeenLastCalledWith('profile', {
    body: { display_name: 'Member' },
    userId: 'one',
  });
  expect(result.current.user.user_metadata.display_name).toBe('Member');
  const write = result.current.updateMetadata({ display_name: 'Old address', fullName: 'Ignored' });
  expect(customerRequest).toHaveBeenLastCalledWith('profile', {
    body: { display_name: 'Old address' },
    userId: 'one',
  });
  await act(async () => {
    await result.current.refresh();
  });
  await act(async () => {
    delayed.resolve({ display_name: 'Old address' });
    await write;
  });
  expect(result.current.user).toMatchObject({ id: 'two', user_metadata: { display_name: 'Next' } });
});

function Providers({ children }) {
  return (
    <AuthProvider>
      <CommerceProvider>{children}</CommerceProvider>
    </AuthProvider>
  );
}
function useSessionPreferences() {
  return { auth: useAuth(), commerce: useCommerce() };
}

it('replays pending account preferences before reading the profile and ignores an older cloud snapshot', async () => {
  writePendingCommercePreference('member', { preferredCurrency: 'LYD', preferredCountry: 'TN' });
  const write = gate();
  customerRequest
    .mockResolvedValueOnce({ user: user('member') })
    .mockReturnValueOnce(write.promise)
    .mockResolvedValueOnce(profile('USD', 'LY'));
  const { result } = renderHook(useCommerce, { wrapper: Providers });
  await waitFor(() => expect(result.current.countryCode).toBe('TN'));
  expect(customerRequest).toHaveBeenCalledTimes(2);
  expect(customerRequest).toHaveBeenLastCalledWith(
    'profile',
    expect.objectContaining({ userId: 'member', body: profile('LYD', 'TN') }),
  );
  await act(async () => {
    write.resolve(profile('LYD', 'TN'));
  });
  expect(customerRequest).toHaveBeenCalledTimes(3);
  expect(result.current).toMatchObject({
    currency: 'LYD',
    countryCode: 'TN',
    preferenceStatus: 'synced',
  });
});

it('aborts preference replay on logout and retries the original changes on the next sign-in', async () => {
  const blocked = gate();
  writePendingCommercePreference('owner', { preferredCountry: 'TN' });
  customerRequest
    .mockResolvedValueOnce({ user: user('owner') })
    .mockReturnValueOnce(blocked.promise)
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ user: user('owner') })
    .mockResolvedValueOnce({ preferred_country: 'TN' })
    .mockResolvedValueOnce(profile('USD', 'TN'));
  const { result } = renderHook(useSessionPreferences, { wrapper: Providers });
  await waitFor(() => expect(result.current.commerce.countryCode).toBe('TN'));
  const old = customerRequest.mock.lastCall[1];
  await act(async () => {
    await result.current.auth.signOut();
  });
  expect(old.signal.aborted).toBe(true);
  await act(async () => {
    blocked.resolve({ preferred_country: 'TN' });
  });
  expect(customerRequest).toHaveBeenCalledTimes(3);
  expect(result.current.commerce).toMatchObject({ countryCode: '', preferenceStatus: 'local' });
  await act(async () => {
    await result.current.auth.signIn('owner@example.invalid', 'fixture');
  });
  await waitFor(() => expect(result.current.commerce.preferenceStatus).toBe('synced'));
  expect(customerRequest.mock.calls[4][1]).toMatchObject({
    userId: 'owner',
    body: { preferred_country: 'TN' },
  });
  expect(result.current.commerce.countryCode).toBe('TN');
});

it('preserves offline state and explicit edits when a profile fetch overlaps a reconnect', async () => {
  const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const initial = gate(),
    reconnected = gate();
  customerRequest
    .mockResolvedValueOnce({ user: user('member') })
    .mockReturnValueOnce(initial.promise)
    .mockReturnValueOnce(reconnected.promise);
  const { result } = renderHook(useCommerce, { wrapper: Providers });
  await waitFor(() => expect(customerRequest).toHaveBeenCalledTimes(2));
  network.mockReturnValue(false);
  await act(async () => {
    initial.reject(new Error('offline'));
  });
  expect(result.current.preferenceStatus).toBe('offline');
  network.mockReturnValue(true);
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  await act(async () => {
    result.current.setCountryCode('TN');
  });
  await act(async () => {
    reconnected.resolve(profile('LYD', 'LY'));
  });
  expect(result.current).toMatchObject({
    currency: 'LYD',
    countryCode: 'TN',
    preferenceStatus: 'syncing',
  });
  expect(readCountryPreference('member')).toBe('TN');
  expect(readCurrencyPreference('member')).toBe('LYD');
});

it('keeps the newest profile when the superseded read fails after recovery', async () => {
  const initial = gate();
  customerRequest
    .mockResolvedValueOnce({ user: user('member') })
    .mockReturnValueOnce(initial.promise)
    .mockResolvedValueOnce(profile('LYD', 'TN'));
  const { result } = renderHook(useCommerce, { wrapper: Providers });
  await waitFor(() => expect(customerRequest).toHaveBeenCalledTimes(2));
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  await act(async () => {
    initial.reject(new Error('stale failure'));
  });
  expect(result.current).toMatchObject({
    currency: 'LYD',
    countryCode: 'TN',
    preferenceStatus: 'synced',
  });
});
it('uses the shopper country for the bag until a delivery address is selected', async () => {
  customerRequest.mockResolvedValueOnce({ user: null });
  const wrapper = ({ children }) => (
    <LanguageProvider>
      <Providers>{children}</Providers>
    </LanguageProvider>
  );
  localStorage.setItem('lha-display-currency:guest', '"USD"');
  const transport = fetch.getMockImplementation();
  fetch.mockImplementation((url, options) =>
    url === '/api/geo' ? Response.json({ country: 'LY' }) : transport(url, options),
  );
  const { result, rerender } = renderHook((country) => useBagQuote(country), { wrapper });
  expect(result.current).toMatchObject({
    displaySubtotal: 24,
    displayShipping: null,
    displayTotal: null,
  });
  await act(async () => {
    window.dispatchEvent(new Event('pointerdown'));
  });
  expect(fetch).toHaveBeenCalledWith('/api/geo', expect.objectContaining({ cache: 'no-store' }));
  await waitFor(() =>
    expect(result.current).toMatchObject({
      displaySubtotal: 24,
      displayShipping: 2,
      displayTotal: 26,
    }),
  );
  rerender('TN');
  expect(result.current).toMatchObject({
    displaySubtotal: 24,
    displayShipping: null,
    displayTotal: null,
  });
  rerender(undefined);
  expect(result.current.displayTotal).toBe(26);
});
it('fails clearly if a commerce consumer is rendered outside the provider tree', () => {
  function Consumer() {
    const { currency } = useCommerce();
    return <span>{currency}</span>;
  }
  expect(() => renderToStaticMarkup(<Consumer />)).toThrow(
    'useCommerce must be used inside CommerceProvider',
  );
});
