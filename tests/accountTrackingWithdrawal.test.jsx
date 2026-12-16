import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { CookieProvider, useCookies } from '../src/context/CookieContext';
import { usePageTracking } from '../src/hooks/usePageTracking';
import { captureActivity, revokeAnalyticsConsent } from '../src/utils/analytics';

const key = 'lha-cookie-consent';
function Wrapper({ children }) {
  return (
    <CookieProvider>
      <MemoryRouter>{children}</MemoryRouter>
    </CookieProvider>
  );
}
function useProbe() {
  usePageTracking();
  return useCookies();
}
const mount = () => renderHook(useProbe, { wrapper: Wrapper });
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  localStorage.setItem(
    key,
    JSON.stringify({ necessary: true, analytics: true, revision: 'before' }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  revokeAnalyticsConsent();
  localStorage.clear();
  sessionStorage.clear();
});
it.each([true, false])(
  'never restores withdrawn analytics after quota failure, can remove=%s',
  (canRemove) => {
    const first = mount();
    const other = mount();
    const delayed = captureActivity('order_confirmed');
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (name, value) {
      if (this === localStorage) throw new DOMException('quota', 'QuotaExceededError');
      return set.call(this, name, value);
    });
    if (!canRemove)
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw Error('denied');
      });
    act(() => first.result.current.save(false));
    act(() => window.dispatchEvent(new StorageEvent('storage', { key })));
    expect(first.result.current.analyticsAllowed).toBe(false);
    expect(other.result.current.analyticsAllowed).toBe(false);
    first.unmount();
    other.unmount();
    fetch.mockClear();
    vi.restoreAllMocks();
    const reloaded = mount();
    expect(reloaded.result.current.analyticsAllowed).toBe(false);
    delayed();
    expect(fetch).not.toHaveBeenCalled();
  },
);
it('honors refusal from a visible tab when consent remains stale in local storage', () => {
  const ui = mount();
  const delayed = captureActivity('add_to_cart');
  const notify = (type) =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:lha-consent',
        newValue: JSON.stringify({ type, originTabId: 'other', messageId: type }),
      }),
    );
  act(() => {
    notify('ignored');
  });
  expect(ui.result.current.analyticsAllowed).toBe(true);
  fetch.mockClear();
  act(() => {
    notify('refused');
  });
  delayed();
  expect(fetch).not.toHaveBeenCalled();
  expect(ui.result.current.analyticsAllowed).toBe(false);
  ui.unmount();
  expect(mount().result.current.analyticsAllowed).toBe(false);
});
it('retains the refusal in this tab when storage silently ignores writes and removals', () => {
  const ui = mount();
  const set = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (name, value) {
    if (this !== localStorage) set.call(this, name, value);
  });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {});
  act(() => ui.result.current.save(false));
  expect(JSON.parse(localStorage.getItem(key)).analytics).toBe(true);
  expect(ui.result.current.analyticsAllowed).toBe(false);
  ui.unmount();
  vi.restoreAllMocks();
  expect(mount().result.current.analyticsAllowed).toBe(false);
});
it.each(['denied', 'ignored'])(
  'keeps refusal through stale storage notifications and a remount when all writes are %s',
  (failure) => {
    const ui = mount();
    const delayed = captureActivity('order_confirmed');
    const block = () => {
      if (failure === 'denied') throw new DOMException('Denied', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(block);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(block);
    act(() => ui.result.current.save(false));
    fetch.mockClear();
    expect(JSON.parse(localStorage.getItem(key)).analytics).toBe(true);
    expect(sessionStorage.getItem(key + ':refused')).toBeNull();
    act(() => window.dispatchEvent(new StorageEvent('storage', { key })));
    expect(ui.result.current.analyticsAllowed).toBe(false);
    ui.unmount();
    vi.restoreAllMocks();
    const resumed = mount();
    expect(resumed.result.current.analyticsAllowed).toBe(false);
    expect(captureActivity('order_confirmed')).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    act(() => resumed.result.current.save(true));
    expect(resumed.result.current.analyticsAllowed).toBe(true);
    fetch.mockClear();
    delayed();
    expect(fetch).not.toHaveBeenCalled();
  },
);
it.each(['revision', 'updatedAt'])(
  'requires a matching %s before accepting the opt-in receipt',
  (field) => {
    const ui = mount();
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (name, value) {
      if (this === localStorage && name === key)
        return set.call(this, name, JSON.stringify({ ...JSON.parse(value), [field]: 'stale' }));
      set.call(this, name, value);
    });
    act(() => ui.result.current.save(true));
    expect(ui.result.current.analyticsAllowed).toBe(false);
    expect(localStorage.getItem(key)).toBeNull();
  },
);
it('rechecks the active grant before a late event, even before a storage event arrives', () => {
  mount();
  const delayed = captureActivity('order_confirmed');
  fetch.mockClear();
  localStorage.setItem(key, JSON.stringify({ necessary: true, analytics: false }));
  delayed();
  expect(fetch).not.toHaveBeenCalled();
  expect(captureActivity('order_confirmed')).toBeUndefined();
});
it('fails closed when the previously readable consent becomes unavailable', () => {
  const ui = mount();
  const delayed = captureActivity('add_to_cart');
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error('blocked');
  });
  fetch.mockClear();
  delayed();
  act(() => ui.result.current.save(true));
  expect(ui.result.current.analyticsAllowed).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});
