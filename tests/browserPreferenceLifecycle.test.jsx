import { useRef } from 'react';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/config';
import { CookieProvider, useCookies } from '../src/context/CookieContext';
import { LanguageProvider, useLanguage } from '../src/context/LanguageContext';
import { useDialogFocus } from '../src/hooks/useDialogFocus';
import { useReducedMotion } from '../src/hooks/useReducedMotion';
import { captureActivity, initAnalytics } from '../src/utils/analytics';

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 204 })),
  );
});
afterEach(() => {
  cleanup();
  initAnalytics(false);
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('refreshes the pre-rendered root, keyboard skip link and language fallback when locale changes', () => {
  const root = document.documentElement;
  const initial = { lang: root.lang, dir: root.dir, bodyDir: document.body.dir };
  try {
    render(
      <>
        <a id="skip-link" href="#content">
          Skip to content
        </a>
        <main id="root" />
      </>,
    );
    const { result } = renderHook(useLanguage, { wrapper: LanguageProvider });
    const skip = document.getElementById('skip-link');
    const content = document.getElementById('root');
    expect(skip.textContent).toBe(result.current.t.a11y.skip);
    const english = skip.textContent;
    act(() => result.current.setLang('ar'));
    expect([root.lang, root.dir, document.body.dir, content.dir]).toEqual([
      'ar',
      'rtl',
      'rtl',
      'rtl',
    ]);
    expect(skip.textContent).toBe(result.current.t.a11y.skip);
    expect(skip.textContent).not.toBe(english);
    const { pick } = result.current;
    expect(pick({ en: 'Fallback only' })).toBe('Fallback only');
    expect(pick({ en: 'Fallback', ar: '' })).toBe('');
    expect(pick({})).toBe('');
    expect(pick('LYD')).toBe('LYD');
    expect(pick(null)).toBe('');
    act(() => result.current.setLang('en'));
    expect([root.lang, root.dir, document.body.dir, content.dir]).toEqual([
      'en',
      'ltr',
      'ltr',
      'ltr',
    ]);
    expect(skip.textContent).toBe(english);
  } finally {
    root.lang = initial.lang;
    root.dir = initial.dir;
    document.body.dir = initial.bodyDir;
  }
});

it('revokes queued activity on a cross-tab storage clear, even if another tab opts in again', () => {
  const { result } = renderHook(useCookies, { wrapper: CookieProvider });
  const notify = (key) =>
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key }));
    });
  const allow = () => {
    localStorage.setItem(
      STORAGE_KEYS.consent,
      JSON.stringify({ necessary: true, analytics: true }),
    );
    notify(STORAGE_KEYS.consent);
    expect(result.current.analyticsAllowed).toBe(true);
    initAnalytics(result.current.analyticsAllowed);
  };
  allow();
  const queued = captureActivity('add_to_cart');
  expect(queued).toBeTypeOf('function');
  notify(STORAGE_KEYS.language);
  expect(result.current.analyticsAllowed).toBe(true);
  expect(captureActivity('add_to_cart')).toBeTypeOf('function');
  localStorage.clear();
  notify(null);
  expect(result.current.analyticsAllowed).toBe(false);
  expect(captureActivity('add_to_cart')).toBeUndefined();
  allow();
  queued();
  expect(fetch).not.toHaveBeenCalled();
  captureActivity('add_to_cart')();
  expect(fetch).toHaveBeenCalledOnce();
});

it('supports a browser without matchMedia throughout mount and cleanup', () => {
  vi.stubGlobal('matchMedia', undefined);
  const { result, unmount } = renderHook(useReducedMotion);
  expect(result.current).toBe(false);
  unmount();
});

function keydown(key, options = {}) {
  const event = new KeyboardEvent('keydown', { key, cancelable: true, ...options });
  document.dispatchEvent(event);
  return event;
}

function Dialog({ open = true, onClose, children }) {
  const ref = useRef(null);
  useDialogFocus(open, ref, onClose);
  return open ? (
    <div role="dialog" tabIndex={-1} ref={ref}>
      {children}
    </div>
  ) : null;
}

it('routes keyboard actions to the top dialog and keeps scrolling locked until the last one closes', () => {
  const original = document.body.style.overflow;
  document.body.style.overflow = 'auto';
  try {
    const { getByTestId } = render(<button data-testid="launcher" />);
    const launcher = getByTestId('launcher');
    launcher.focus();
    const closeOuter = vi.fn(),
      closeInner = vi.fn();
    const parent = render(<Dialog open={false} onClose={closeOuter} />);
    expect(launcher).toHaveFocus();
    parent.rerender(
      <Dialog onClose={closeOuter}>
        <button data-testid="confirm" />
        <button data-testid="close" />
      </Dialog>,
    );
    const confirm = getByTestId('confirm'),
      close = getByTestId('close');
    for (const button of [confirm, close]) vi.spyOn(button, 'getClientRects').mockReturnValue([{}]);
    expect(confirm).toHaveFocus();
    expect(keydown('Tab').defaultPrevented).toBe(false);
    close.focus();
    const child = render(<Dialog onClose={closeInner} />);
    const inner = child.container.firstElementChild;
    expect(inner).toHaveFocus();
    expect(keydown('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(inner).toHaveFocus();
    expect(keydown('Escape').defaultPrevented).toBe(true);
    expect(closeInner).toHaveBeenCalledOnce();
    expect(closeOuter).not.toHaveBeenCalled();
    child.unmount();
    expect(close).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    keydown('Escape');
    expect(closeOuter).toHaveBeenCalledOnce();
    parent.unmount();
    expect(launcher).toHaveFocus();
    expect(document.body.style.overflow).toBe('auto');
  } finally {
    cleanup();
    document.body.style.overflow = original;
  }
});

it('respects a consumed Escape and does not restore focus behind a newly inert region', () => {
  const { getByTestId } = render(
    <div data-testid="section">
      <button data-testid="launch" />
    </div>,
  );
  const launch = getByTestId('launch');
  launch.focus();
  const close = vi.fn();
  const { unmount } = render(
    <Dialog onClose={close}>
      <button />
    </Dialog>,
  );
  const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
  event.preventDefault();
  document.dispatchEvent(event);
  expect(close).not.toHaveBeenCalled();
  getByTestId('section').setAttribute('inert', '');
  unmount();
  expect(launch).not.toHaveFocus();
});
