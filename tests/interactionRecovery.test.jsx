import { afterEach, beforeEach, vi, it, expect } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useDialogFocus } from '../src/hooks/useDialogFocus';
import { CommerceProvider, useCommerce } from '../src/context/CommerceContext';
import { CookieProvider, useCookies } from '../src/context/CookieContext';
import { usePaymentMethods } from '../src/utils/payments';
const test = vi.hoisted(() => ({ user: null, profile: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: test.user }) }));
vi.mock('../src/services/sync/cloudState', () => ({ fetchProfile: test.profile }));
beforeEach(() => {
  localStorage.clear();
  test.user = null;
  test.profile.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ usdToLydRate: 9, country: 'LY' })),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});
it('keeps tab focus on visible controls and returns focus to the opener', () => {
  const panel = document.createElement('div');
  const opener = document.createElement('button');
  panel.tabIndex = -1;
  panel.innerHTML = '<button>A</button><button disabled>B</button><button>C</button>';
  document.body.append(opener, panel);
  opener.focus();
  const ref = { current: panel };
  const [first, , last] = panel.children;
  for (const element of panel.children) element.getClientRects = () => [{}];
  const trigger = { current: opener };
  const { unmount } = renderHook(() => useDialogFocus(true, ref, () => {}, { trigger }));
  const press = (key, shiftKey = false) =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, cancelable: true }));
  try {
    expect(document.activeElement).toBe(first);
    press('Tab', true);
    expect(document.activeElement).toBe(last);
    press('Tab');
    expect(document.activeElement).toBe(first);
    press('ArrowRight');
    expect(document.activeElement).toBe(first);
    first.disabled = true;
    last.disabled = true;
    press('Tab');
    expect(document.activeElement).toBe(panel);
    panel.remove();
    unmount();
    expect(document.activeElement).toBe(opener);
  } finally {
    opener.remove();
    panel.remove();
  }
});
it('recovers from malformed cookie preferences with analytics off', () => {
  localStorage.setItem('lha-cookie-consent', '{');
  const { result } = renderHook(useCookies, { wrapper: CookieProvider });
  expect(result.current.analyticsAllowed).toBe(false);
});
it('does not preserve a payment authorization after settings stop responding', async () => {
  fetch
    .mockResolvedValueOnce(Response.json({ methods: ['libyan_card'] }))
    .mockRejectedValueOnce(new Error('offline'));
  const { result } = renderHook(usePaymentMethods);
  await waitFor(() => expect(result.current).toEqual(['libyan_card']));
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(result.current).toEqual([]);
});
it('keeps tab preferences scoped and avoids unnecessary exchange-rate requests', async () => {
  localStorage.setItem('lha-checkout-country:guest', '"US"');
  localStorage.setItem('lha-display-currency:guest', '"USD"');
  const { result: r } = renderHook(useCommerce, { wrapper: CommerceProvider });
  expect(fetch).not.toHaveBeenCalled();
  const send = (type, payload, scope = 'guest') =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:lha-commerce',
        newValue: JSON.stringify({
          messageId: scope + type,
          originTabId: 'another',
          scope,
          type,
          payload,
        }),
      }),
    );
  act(() => send('currency', 'LYD', 'foreign'));
  expect(r.current.currency).toBe('USD');
  await act(async () => {
    send('country', 'LY');
    send('currency', 'LYD');
  });
  expect(r.current.currency).toBe('LYD');
  expect(r.current.countryCode).toBe('LY');
  expect(r.current.convert(10)).toBe(90);
});
it('distinguishes an offline account from a failed preference read', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValueOnce(false).mockReturnValue(true);
  test.user = { id: 'user' };
  test.profile.mockRejectedValueOnce(new Error('profile unavailable'));
  const { result: r } = renderHook(useCommerce, { wrapper: CommerceProvider });
  expect(r.current.preferenceStatus).toBe('offline');
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(r.current.preferenceStatus).toBe('error');
});
it('starts the country lookup on direct checkout navigation', async () => {
  window.history.replaceState({}, '', '/checkout');
  const { result } = renderHook(useCommerce, { wrapper: CommerceProvider });
  await waitFor(() => expect(result.current.currency).toBe('LYD'));
  expect(fetch.mock.calls.some(([url]) => url === '/api/geo')).toBe(true);
});

it.each([
  [true, false, 317, true],
  [true, false, 0, false],
  [false, false, 317, false],
  [true, true, 317, false],
])(
  'restores only the displaced search opener on the same route (%s, %s, %s)',
  (restoreScroll, navigated, displacement, expected) => {
    const panel = document.createElement('section');
    const opener = document.createElement('button');
    panel.innerHTML = '<input>';
    document.body.append(opener, panel);
    const scroll = vi.fn();
    vi.stubGlobal('scrollTo', scroll);
    vi.stubGlobal('scrollY', 245);
    const trigger = { current: opener };
    const ref = { current: panel };
    try {
      const { unmount } = renderHook(() =>
        useDialogFocus(true, ref, () => {}, { initial: 'input', restoreScroll, trigger }),
      );
      expect(document.activeElement).toBe(panel.firstElementChild);
      vi.stubGlobal('scrollY', 245 + displacement);
      if (navigated) window.history.replaceState({}, '', '/search');
      unmount();
      expect(scroll).toHaveBeenCalledTimes(expected ? 1 : 0);
      if (expected) expect(scroll).toHaveBeenCalledWith({ top: 245, left: 0, behavior: 'instant' });
    } finally {
      opener.remove();
      panel.remove();
    }
  },
);
