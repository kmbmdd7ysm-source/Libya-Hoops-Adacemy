import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Academy from '../src/Academy';
import ReleaseHero from '../src/components/academy/ReleaseHero';
import Logo from '../src/components/common/Logo';
import SectionHeading from '../src/components/common/SectionHeading';
import ShareButtons from '../src/components/common/ShareButtons';
import CurrencySelector from '../src/components/common/CurrencySelector';
import Reveal from '../src/components/experience/Reveal';
import CookieBanner from '../src/components/layout/CookieBanner';
import Footer from '../src/components/layout/Footer';
import LegalPage from '../src/pages/LegalPage';
import OfflinePage from '../src/pages/OfflinePage';
import { LanguageProvider } from '../src/context/LanguageContext';
import { CookieProvider } from '../src/context/CookieContext';
import { AuthProvider } from '../src/context/AuthContext';
import { CommerceProvider } from '../src/context/CommerceContext';
import { usePageTracking } from '../src/hooks/usePageTracking';
import { STORAGE_KEYS } from '../src/config';
import { releaseArt } from '../src/data/sectionReleases';
import { translations } from '../src/data/translations';
import { readCurrencyPreference } from '../src/services/commercePreferences';
import { revokeAnalyticsConsent } from '../src/utils/analytics';

const en = translations.en;
const restore = [];
function define(object, key, value) {
  const original = Object.getOwnPropertyDescriptor(object, key);
  Object.defineProperty(object, key, { configurable: true, value });
  restore.push(() => {
    if (original) Object.defineProperty(object, key, original);
    else delete object[key];
  });
}
function mount(children, path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HelmetProvider>
        <LanguageProvider>
          <CookieProvider>{children}</CookieProvider>
        </LanguageProvider>
      </HelmetProvider>
    </MemoryRouter>,
  );
}
function observe() {
  const targets = new Map();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(fn) {
        this.fn = fn;
      }
      observe(el) {
        targets.set(el, this.fn);
      }
      unobserve(el) {
        targets.delete(el);
      }
      disconnect() {
        for (const [node, callback] of targets) if (callback === this.fn) targets.delete(node);
      }
    },
  );
  return targets;
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      if (url === '/api/customer?action=session') return Response.json({ user: null });
      if (url === '/api/commerce-settings') return Response.json({ ok: true, usdToLydRate: 9 });
      if (url === '/api/storefront?action=activity') return Response.json({ ok: true });
      return Response.json({ ok: false }, { status: 503 });
    }),
  );
});
afterEach(() => {
  cleanup();
  revokeAnalyticsConsent();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  while (restore.length) restore.pop()();
  localStorage.clear();
  sessionStorage.clear();
  document.body.removeAttribute('dir');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

describe('editorial content delivery', () => {
  it('gives up the failed mobile crop before hiding the fallback, retaining navigation', () => {
    const view = mount(
      <ReleaseHero
        art={releaseArt.accessories}
        title="Accessories"
        description="Equipment"
        primary={{ to: '#items', label: 'See equipment' }}
        secondary={{ to: '/shop', label: 'Shop' }}
      />,
    );
    const img = view.container.querySelector('picture img');
    const source = view.container.querySelector('source');
    define(img, 'currentSrc', new URL(releaseArt.accessories.mobileSrc, location.origin).href);
    fireEvent.error(img);
    expect(source.media).toBe('not all');
    expect(img).toHaveAttribute('src', releaseArt.accessories.src);
    expect(img).toBeVisible();
    fireEvent.error(img);
    expect(img).not.toBeVisible();
    expect(screen.getByRole('link', { name: 'See equipment' })).toHaveAttribute('href', '#items');
    expect(screen.getByRole('link', { name: 'Shop' })).toHaveAttribute('href', '/shop');
    fireEvent.load(img);
    expect(img).toBeVisible();
  });

  it('tries the full-size WebP exactly once after losing the optimized cover', () => {
    const view = mount(
      <ReleaseHero
        art={releaseArt.programs}
        title="Training"
        description="Programs"
        primary={{ to: '/programs', label: 'View programs' }}
      />,
    );
    const img = view.container.querySelector('picture img');
    fireEvent.error(img);
    expect(img).toHaveAttribute('src', '/images/programs/shooting-lab.webp');
    expect(img).toBeVisible();
    fireEvent.error(img);
    expect(img).not.toBeVisible();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/programs');
  });

  it('gives the primary mark an accessible name without announcing repeated decorative branding', () => {
    mount(
      <>
        <Logo size={42} priority />
        <Logo variant="horizontal" colorMode="white" width={180} height={50} decorative />
        <SectionHeading
          title="Plans"
          label="Academy"
          sub="Find your program"
          link="/programs"
          linkLabel="Browse plans"
        />
        <SectionHeading title="Equipment" link="/shop" />
      </>,
    );
    const mark = screen.getByRole('img', { name: 'Libya Hoops Academy' });
    expect(mark).toHaveAttribute('src', '/brand/lha-mark-black.png');
    expect(mark).toHaveAttribute('loading', 'eager');
    expect(mark).toHaveAttribute('fetchpriority', 'high');
    expect(mark).toHaveStyle({ width: '42px', height: 'auto' });
    const wordmark = screen.getByAltText('');
    expect(wordmark).toHaveAttribute('aria-hidden', 'true');
    expect(wordmark).toHaveAttribute('src', '/brand/lha-wordmark-white.svg');
    expect(wordmark).toHaveAttribute('loading', 'lazy');
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2);
    expect(screen.getByRole('link')).toHaveAccessibleName('Browse plans');
    expect(screen.getByRole('link')).toHaveAttribute('href', '/programs');
  });

  it('reveals once on approach and releases observation even when unmounted early', () => {
    const targets = observe();
    const view = render(
      <>
        <Reveal delay={80}>First</Reveal>
        <Reveal>Next</Reveal>
      </>,
    );
    const first = screen.getByText('First');
    const second = screen.getByText('Next');
    expect(first.style.getPropertyValue('--reveal-delay')).toBe('80ms');
    targets.get(first)([{ isIntersecting: false }]);
    expect(first).not.toHaveClass('is-visible');
    targets.get(first)([{ isIntersecting: true }]);
    expect(first).toHaveClass('is-visible');
    expect(targets.has(first)).toBe(false);
    expect(targets.has(second)).toBe(true);
    view.unmount();
    expect(targets.size).toBe(0);
  });

  it.each([false, true])(
    'keeps the deferred gear and story reachable with observer support %s',
    async (supported) => {
      const targets = supported ? observe() : null;
      if (!('innerText' in HTMLElement.prototype)) {
        Object.defineProperty(HTMLElement.prototype, 'innerText', {
          configurable: true,
          get() {
            return this.textContent;
          },
        });
        restore.push(() => delete HTMLElement.prototype.innerText);
      }
      const view = render(
        <MemoryRouter>
          <HelmetProvider>
            <Academy />
          </HelmetProvider>
        </MemoryRouter>,
      );
      const anchor = view.container.querySelector('.home-deferred-anchor');
      if (targets) {
        const notify = targets.get(anchor);
        act(() => notify([{ isIntersecting: false }]));
        expect(anchor).toBeEmptyDOMElement();
        act(() => notify([{ isIntersecting: true }]));
        expect(targets.has(anchor)).toBe(false);
      }
      const gear = await within(anchor).findByRole('region', { name: 'Gear picks' });
      expect(within(gear).getByRole('heading', { name: 'Gear picks', level: 2 })).toBeVisible();
      expect(within(gear).getByRole('link', { name: 'Visit the store' })).toHaveAttribute(
        'href',
        '/shop',
      );
      expect(gear.querySelector('a[href^="/products/"]')).toBeVisible();
      expect(within(anchor).getByRole('link', { name: 'About the academy' })).toHaveAttribute(
        'href',
        '/about',
      );
    },
  );

  it('shows content immediately on browsers without observers', () => {
    render(<Reveal>Available now</Reveal>);
    expect(screen.getByText('Available now')).toHaveClass('is-visible');
  });
});

describe('sharing controls and modal focus', () => {
  const button = (name) => screen.getByRole('button', { name });
  const publicUrl = () => location.origin + '/products/jersey?color=black&size=M';
  function sheet() {
    mount(
      <ShareButtons title="Jersey" text="Team shirt" color="black" size="M" />,
      '/products/jersey?account_action=private&size=L#session',
    );
    const trigger = button(en.common.share);
    trigger.focus();
    fireEvent.click(trigger);
    return trigger;
  }

  it('selects only the public product link when clipboard access fails and restores focus after backdrop dismissal', async () => {
    define(navigator, 'clipboard', { writeText: vi.fn().mockRejectedValue(new Error('denied')) });
    const trigger = sheet();
    const dialog = screen.getByRole('dialog', { name: en.common.share });
    expect(button(en.common.close)).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'More sharing options' })).toBeNull();
    fireEvent.click(button(en.common.copy));
    const manual = await screen.findByRole('textbox', { name: 'Link to copy' });
    expect(manual).toHaveFocus();
    expect(manual).toHaveValue(publicUrl());
    expect(manual.readOnly).toBe(true);
    expect([manual.selectionStart, manual.selectionEnd]).toEqual([0, publicUrl().length]);
    fireEvent.mouseDown(manual);
    expect(dialog).toBeInTheDocument();
    fireEvent.mouseDown(dialog.parentElement);
    expect(dialog).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('keeps cancellation silent and closes only after a successful native handoff', async () => {
    const share = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'))
      .mockRejectedValueOnce(new Error('unsupported'))
      .mockResolvedValueOnce(undefined);
    define(navigator, 'share', share);
    const trigger = sheet();
    const more = button('More sharing options');
    await act(async () => {
      fireEvent.click(more);
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await act(async () => {
      fireEvent.click(more);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Sharing is unavailable');
    await act(async () => {
      fireEvent.click(more);
    });
    expect(share).toHaveBeenLastCalledWith({
      title: 'Jersey',
      text: 'Team shirt',
      url: publicUrl(),
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
  });

  it.each(['resolve', 'reject'])(
    'ignores a stale clipboard %s after closing and reopening the dialog',
    async (method) => {
      const pending = Promise.withResolvers();
      define(navigator, 'clipboard', {
        writeText: vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined),
      });
      const trigger = sheet();
      fireEvent.click(button(en.common.copy));
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(trigger);
      await act(async () => {
        pending[method]();
      });
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      expect(screen.queryByRole('textbox')).toBeNull();
      await act(async () => {
        fireEvent.click(button(en.common.copy));
      });
      expect(screen.getByRole('status')).toHaveTextContent(en.common.copied);
    },
  );

  it('preserves the routed public URL and isolates a new social window', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    sheet();
    await act(async () => {
      fireEvent.click(button(en.common.whatsapp));
    });
    const [href, target, features] = open.mock.calls[0];
    expect(new URL(href).origin).toBe('https://wa.me');
    expect(new URL(href).searchParams.get('text')).toBe('Jersey\n' + publicUrl());
    expect([target, features]).toEqual(['_blank', 'noopener,noreferrer']);
  });
});

describe('customer choice and recovery', () => {
  function Tracking() {
    usePageTracking();
    return null;
  }
  it('keeps analytics disabled when a first-visit opt-in cannot be persisted', () => {
    const save = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === STORAGE_KEYS.consent) throw new DOMException('quota', 'QuotaExceededError');
      return save.call(this, key, value);
    });
    mount(
      <>
        <Tracking />
        <CookieBanner />
        <Footer />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: en.cookie.accept }));
    expect(localStorage.getItem(STORAGE_KEYS.consent)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en.common.changePreferences }));
    expect(screen.getByRole('checkbox', { name: /Analytics/ })).not.toBeChecked();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('honors initial refusal, explicit opt-in and later withdrawal across footer and policy controls', () => {
    mount(
      <>
        <Tracking />
        <Footer />
        <CookieBanner />
      </>,
      '/cookies?private=ignored',
    );
    const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
    const social = document.querySelector('.footer-social a[target="_blank"]');
    social.addEventListener('click', (event) => event.preventDefault());
    const reports = () =>
      fetch.mock.calls.filter(
        ([url, options]) =>
          url === '/api/storefront?action=activity' &&
          JSON.parse(options.body).event === 'outbound_social',
      );
    click(en.cookie.reject);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.consent))).toMatchObject({
      necessary: true,
      analytics: false,
    });
    fireEvent.click(social);
    expect(fetch).not.toHaveBeenCalled();
    click(en.common.changePreferences);
    const analytics = () => screen.getByRole('checkbox', { name: /Analytics/ });
    expect(analytics()).not.toBeChecked();
    fireEvent.click(analytics());
    click(en.cookie.save);
    fireEvent.click(social);
    expect(reports()).toEqual([
      [
        '/api/storefront?action=activity',
        expect.objectContaining({
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          body: JSON.stringify({ event: 'outbound_social' }),
        }),
      ],
    ]);
    click(en.common.changePreferences);
    fireEvent.click(analytics());
    click(en.cookie.save);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.consent)).analytics).toBe(false);
    // Exercise withdrawal after the rapid-click suppression window, so
    // a duplicate-event filter alone cannot make this assertion pass.
    const later = Date.now() + 1000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    fireEvent.click(social);
    expect(reports()).toHaveLength(1);
  });

  it('keeps the policy index open on modified clicks and closes it on in-page navigation', () => {
    localStorage.setItem(
      STORAGE_KEYS.consent,
      JSON.stringify({ necessary: true, analytics: false }),
    );
    const view = mount(
      <>
        <LegalPage docKey="cookies" />
        <CookieBanner />
      </>,
      '/cookies',
    );
    const index = view.container.querySelector('details');
    index.open = true;
    const link = within(index).getAllByRole('link')[0];
    // Keep jsdom on this document. The real fragment must map to a focusable section.
    link.addEventListener('click', (event) => event.preventDefault());
    expect(document.querySelector(link.hash)).toHaveAttribute('tabindex', '-1');
    for (const modifier of ['ctrlKey', 'altKey', 'shiftKey', 'metaKey']) {
      fireEvent.click(link, { [modifier]: true });
      expect(index.open).toBe(true);
    }
    fireEvent.click(link);
    expect(index.open).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: en.cookie.manage }));
    expect(screen.getByRole('dialog', { name: en.a11y.cookieDialog })).toBeVisible();
  });

  it('refuses to present a non-existent policy as an approved document', () => {
    mount(<LegalPage docKey="retired-policy" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.errors.notFoundTitle);
    expect(screen.queryByText('On this page')).toBeNull();
  });

  it('keeps an explicit guest currency across a late geo default without writing to another account', async () => {
    const geo = Promise.withResolvers();
    const base = fetch.getMockImplementation();
    fetch.mockImplementation((url, options) =>
      url === '/api/geo' ? geo.promise : base(url, options),
    );
    localStorage.setItem(STORAGE_KEYS.language, 'ar');
    await act(async () => {
      mount(
        <AuthProvider>
          <CommerceProvider>
            <CurrencySelector compact />
          </CommerceProvider>
        </AuthProvider>,
      );
    });
    const select = screen.getByRole('combobox', { name: /USD/ });
    fireEvent.pointerDown(select);
    expect(fetch.mock.calls.some(([url]) => url === '/api/geo')).toBe(true);
    fireEvent.change(select, { target: { value: 'LYD' } });
    expect(select).toHaveAccessibleName('عملة العرض الحالية LYD');
    expect(readCurrencyPreference(null)).toBe('LYD');
    expect(readCurrencyPreference('another-account')).toBe('USD');
    fireEvent.change(select, { target: { value: 'USD' } });
    await act(async () => {
      geo.resolve(Response.json({ country: 'LY' }));
    });
    expect(select).toHaveValue('USD');
    expect(readCurrencyPreference(null)).toBe('USD');
  });

  it('announces connection loss and restoration in Arabic without losing the return link', () => {
    localStorage.setItem(STORAGE_KEYS.language, 'ar');
    const connectivity = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    mount(<OfflinePage />, '/offline');
    const title = screen.getByRole('heading', { name: 'أنت غير متصل' });
    expect(title).toHaveAttribute('aria-live', 'polite');
    connectivity.mockReturnValue(true);
    fireEvent(window, new Event('online'));
    expect(title).toHaveTextContent('الاتصال متاح');
    connectivity.mockReturnValue(false);
    fireEvent(window, new Event('offline'));
    expect(title).toHaveTextContent('أنت غير متصل');
    expect(screen.getByRole('link')).toHaveAttribute('href', '/');
  });
});
