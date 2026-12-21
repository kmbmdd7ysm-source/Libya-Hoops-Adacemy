import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLayoutEffect } from 'react';
import { LanguageProvider, useLanguage } from '../src/context/LanguageContext';
const key = 'lha-language';
let context;
const seen = [];
function Current() {
  context = useLanguage();
  useLayoutEffect(() => {
    seen.push(context.lang);
  });
  return <span>{context.lang}</span>;
}
function open() {
  return render(
    <LanguageProvider>
      <Current />
    </LanguageProvider>,
  );
}
function broadcast(value) {
  act(() => window.dispatchEvent(new StorageEvent('storage', { key, newValue: value })));
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  seen.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  document.getElementById('root')?.remove();
});
it('hydrates the anonymous English home before adopting a change made by another tab during download', () => {
  const root = document.createElement('div');
  root.id = 'root';
  root.setAttribute('data-home-hydrating', '');
  document.body.append(root);
  localStorage.setItem(key, 'ar');
  open();
  expect(seen[0]).toBe('en');
  expect(screen.getByText('ar')).toBeVisible();
  expect(document.documentElement.dir).toBe('rtl');
  expect(root.hasAttribute('data-home-hydrating')).toBe(false);
});
it('adopts the last durable selection despite out-of-order messages, invalid data and a suspended tab', () => {
  const view = open();
  localStorage.setItem(key, 'ar');
  broadcast('en');
  expect(screen.getByText('ar')).toBeVisible();
  const write = vi.spyOn(Storage.prototype, 'setItem');
  act(() => context.setLang('invalid'));
  expect(write).not.toHaveBeenCalled();
  window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
  localStorage.setItem(key, 'bad');
  broadcast('bad');
  expect(screen.getByText('ar')).toBeVisible();
  localStorage.setItem(key, 'en');
  act(() => window.dispatchEvent(new Event('pageshow')));
  expect(screen.getByText('en')).toBeVisible();
  expect(document.documentElement.dir).toBe('ltr');
  const remove = vi.spyOn(window, 'removeEventListener');
  view.unmount();
  for (const event of ['pageshow', 'storage'])
    expect(remove).toHaveBeenCalledWith(event, expect.any(Function));
});
it('recovers a recent choice in the same tab after a local storage write fails without overriding a newer selection', () => {
  localStorage.setItem(key, 'en');
  const view = open();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw Error('quota');
  });
  act(() => context.setLang('ar'));
  expect(screen.getByText('ar')).toBeVisible();
  view.unmount();
  open();
  expect(screen.getByText('ar')).toBeVisible();
  localStorage.setItem(key, 'ar');
  broadcast('ar');
  localStorage.setItem(key, 'en');
  broadcast('en');
  expect(screen.getByText('en')).toBeVisible();
});
it('discards corrupt fallback data and preserves the active selection when neither store accepts writes', () => {
  sessionStorage.setItem(key, 'broken');
  open();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  act(() => context.setLang('ar'));
  expect(screen.getByText('ar')).toBeVisible();
  act(() => window.dispatchEvent(new Event('pageshow')));
  expect(screen.getByText('ar')).toBeVisible();
});
it('keeps the current selection when both stores have a stale value and deny further writes', () => {
  localStorage.setItem(key, 'en');
  const fallback = document.createElement('a');
  fallback.id = 'skip-link';
  document.body.append(fallback);
  try {
    open();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw Error('full');
    });
    act(() => context.setLang('ar'));
    act(() => window.dispatchEvent(new Event('pageshow')));
    expect(screen.getByText('ar')).toBeVisible();
    expect(fallback.textContent).toBe(context.t.a11y.skip);
    expect(context.pick({ ar: 'عربي', en: 'English' })).toBe('عربي');
    expect(context.pick({ en: 'English' })).toBe('English');
    expect(context.pick({})).toBe('');
    expect(context.pick('shared')).toBe('shared');
    expect(context.pick(null)).toBe('');
  } finally {
    fallback.remove();
  }
});
it('restores English from a failed write, then clears pending fallback on an explicit change', () => {
  localStorage.setItem(key, 'ar');
  const view = open();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw Error('quota');
  });
  act(() => context.setLang('en'));
  view.unmount();
  open();
  expect(document.documentElement.lang).toBe('en');
  act(() => context.setLang('ar'));
  expect(document.documentElement.lang).toBe('ar');
  expect(sessionStorage.getItem(key)).toBeNull();
});

it('uses the shared home language without changing the stored language or replaying it on pageshow', () => {
  const original = location.href;
  try {
    localStorage.setItem(key, 'en');
    window.history.replaceState({}, '', '/?lang=ar');
    open();
    act(() => window.dispatchEvent(new Event('pageshow')));
    expect(screen.getByText('ar')).toBeVisible();
    expect(localStorage.getItem(key)).toBe('en');
  } finally {
    window.history.replaceState({}, '', original);
  }
});
