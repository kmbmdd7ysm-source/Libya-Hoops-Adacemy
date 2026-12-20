import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Academy from '../src/Academy';
import PwaPrompt from '../src/components/pwa/PwaPrompt';
import PremiumCursor from '../src/components/common/PremiumCursor';
import DeferredFooter from '../src/components/layout/DeferredFooter';
import { CookieProvider } from '../src/context/CookieContext';
import { LanguageProvider } from '../src/context/LanguageContext';
import { releaseCopy } from '../src/data/sectionReleases';
import { products } from '../src/data/products';
import { enabledPrograms } from '../src/data/programs';
import { events } from '../src/data/events';
import { legal } from '../src/data/legal';
import { suppliedTrainingPrograms } from '../src/data/onlineTraining';
import { translations } from '../src/data/translations';

const worker = vi.hoisted(() => ({
  listeners: new Set(),
  registerPwa: vi.fn(),
  promptInstall: vi.fn(),
  applyPwaUpdate: vi.fn(),
  isStandalone: vi.fn(),
}));
vi.mock('../src/utils/registerPwa', () => ({
  ...worker,
  onPwaEvent: (fn) => {
    worker.listeners.add(fn);
    return () => worker.listeners.delete(fn);
  },
}));

const undo = [];
let router;
function property(target, key, descriptor) {
  const previous = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, ...descriptor });
  undo.push(() => {
    if (previous) Object.defineProperty(target, key, previous);
    else delete target[key];
  });
}

function observeNearViewport() {
  const observed = new Map();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(listener) {
        this.listener = listener;
      }
      observe(node) {
        observed.set(node, this.listener);
      }
      disconnect() {
        for (const [node, fn] of observed) if (fn === this.listener) observed.delete(node);
      }
    },
  );
  return observed;
}

beforeEach(() => {
  vi.clearAllMocks();
  worker.isStandalone.mockReturnValue(false);
  // jsdom has no media engine. Keep the real mount and cleanup paths.
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      if (url === '/api/customer?action=session') return Response.json({ user: null });
      if (url === '/api/commerce-settings') return Response.json({ ok: true, usdToLydRate: 9 });
      if (url === '/api/commerce-settings?view=payment-methods')
        return Response.json({ methods: ['cash_on_delivery'] });
      if (url === '/api/geo') return Response.json({ country: 'LY' });
      if (url === '/api/center-vision-inventory')
        return Response.json({ authority: 'center-vision', variants: [] });
      return Response.json({ ok: false }, { status: 503 });
    }),
  );
});

afterEach(() => {
  cleanup();
  router?.dispose();
  router = undefined;
  while (undo.length) undo.pop()();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  localStorage.clear();
  sessionStorage.clear();
  document.body.removeAttribute('dir');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
  expect(worker.listeners.size).toBe(0);
});

describe('full provider tree and route boundaries', () => {
  function open(path) {
    observeNearViewport();
    // Plain-text heading announcements use innerText, which jsdom lacks.
    if (!('innerText' in HTMLElement.prototype))
      property(HTMLElement.prototype, 'innerText', {
        get() {
          return this.textContent;
        },
      });
    router = createMemoryRouter([{ path: '*', element: <Academy /> }], { initialEntries: [path] });
    render(
      <HelmetProvider>
        <RouterProvider router={router} />
      </HelmetProvider>,
    );
    return within(document.querySelector('#main-content'));
  }
  // React Router can commit its URL while the lazy route is still
  // transforming. Wait for the actual module graph, then test the DOM.
  const settle = () => act(async () => vi.dynamicImportSettled());
  const go = async (path) => {
    await act(async () => {
      await router.navigate(path);
    });
    await settle();
    expect(router.state.location.pathname).toBe(path);
  };

  it('renders the home immediately, distinguishes a missing URL and recovers to the real empty checkout', async () => {
    const content = open('/');
    expect(content.getByRole('heading', { level: 1 })).toBeVisible();
    expect(content.queryByRole('status')).not.toBeInTheDocument();
    await go('/missing-page-for-routing');
    expect(await content.findByText('404')).toBeVisible();
    expect(content.getByRole('heading', { level: 1 })).toHaveTextContent(
      translations.en.errors.notFoundTitle,
    );
    await go('/checkout');
    expect(await content.findByText(translations.en.checkout.emptyCart)).toBeVisible();
    expect(content.getByRole('heading', { level: 1 })).toHaveTextContent(
      translations.en.checkout.title,
    );
    expect(content.queryByText('404')).not.toBeInTheDocument();
    expect(fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });

  it('opens the real lazy drawer only on request and closes it without leaving the current route', async () => {
    open('/cart');
    await settle();
    expect(await screen.findByRole('heading', { name: translations.en.cart.title })).toBeVisible();
    expect(screen.queryByRole('dialog', { name: translations.en.a11y.cartDialog })).toBeNull();
    fireEvent.click(document.querySelector('.cart-btn'));
    await settle();
    const drawer = await screen.findByRole('dialog', { name: translations.en.a11y.cartDialog });
    expect(drawer).toHaveTextContent(translations.en.cart.empty);
    fireEvent.click(within(drawer).getByRole('button', { name: translations.en.a11y.closeCart }));
    expect(drawer).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/cart');
  });

  it('links the story to training and keeps unpublished events and unknown coaches private', async () => {
    const content = open('/about');
    await settle();
    expect(
      await content.findByRole('heading', { level: 1, name: /Basketball,\s*from Libya\./ }),
    ).toBeVisible();
    expect(document.querySelector('.story-link')).toHaveAttribute('href', '/online-training');
    for (const path of [
      '/coaches/nonexistent-coach',
      '/events/' + events.find((e) => !e.verified).slug,
    ]) {
      await go(path);
      expect(await content.findByText('404')).toBeVisible();
      expect(content.getByRole('heading', { level: 1 })).toHaveTextContent(
        translations.en.errors.notFoundTitle,
      );
      await go('/offline');
      expect(await content.findByRole('heading', { name: 'Connection available' })).toBeVisible();
    }
  });
  const en = translations.en;
  const program = enabledPrograms()[0];
  const training = suppliedTrainingPrograms[0];
  const tee = products.find((p) => p.sku === 'LHA-TEE-WIN');
  it.each([
    [
      'store and products',
      [
        ['/shop', en.shop.allTitle],
        ['/products/' + tee.slug, tee.name.en],
      ],
    ],
    [
      'programs and terms',
      [
        ['/programs', releaseCopy.programs.title.en],
        ['/programs/' + program.slug, program.name.en],
        ['/terms', legal.terms.title.en],
      ],
    ],
    [
      'event and coach announcements',
      [
        ['/events', releaseCopy.events.title.en],
        ['/coaches', releaseCopy.coaches.title.en],
      ],
    ],
    [
      'order recovery',
      [
        ['/checkout/cancelled', en.checkoutStatus.cancelledTitle],
        ['/checkout/success', en.checkoutStatus.unverifiedTitle],
        ['/order-tracking/LH-ORD-1234567', 'Order Details'],
      ],
    ],
    [
      'customer support',
      [
        ['/help', 'How can we help?'],
        ['/shipping-returns', legal['shipping-returns'].title.en],
        ['/refund-policy', legal['refund-policy'].title.en],
      ],
    ],

    [
      'privacy and consent',
      [
        ['/privacy-policy', legal['privacy-policy'].title.en],
        ['/cookies', legal.cookies.title.en],
      ],
    ],
    [
      'nested collections',
      [
        ['/shop/clothing', 'Clothing'],
        ['/shop/clothing/t-shirts', 'T-Shirts'],
      ],
    ],
    [
      'customer help',
      [
        ['/faq', en.faq.title],
        ['/size-guide', en.sizeGuide.title],
        ['/contact', en.contact.title],
      ],
    ],
    [
      'discovery',
      [
        ['/search', en.search.title],
        ['/favorites', 'Favorites'],
        ['/compare', 'Compare products'],
      ],
    ],
    [
      'training and recovery',
      [
        ['/online-training', en.training.title],
        ['/online-training/' + training.slug, training.title.en],
        ['/offline', 'Connection available'],
      ],
    ],
  ])('resolves %s deep links to distinct, announced pages', async (_, entries) => {
    const content = open(entries[0][0]);
    for (const [path, title] of entries) {
      if (router.state.location.pathname !== path) await go(path);
      else await settle();
      const heading = await content.findByRole('heading', { name: title, level: 1 });
      expect(router.state.location.pathname).toBe(path);
      expect(heading).toBeVisible();
      expect(document.querySelector('#route-announcer')).toHaveTextContent(title);
      expect(content.queryByText('404')).toBeNull();
    }
  });

  it('replaces the legacy orders URL with account history and keeps guests behind sign-in', async () => {
    const content = open('/orders');
    await settle();
    expect(await content.findByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect(router.state.location).toMatchObject({
      pathname: '/account',
      search: '?section=orders',
    });
    expect(router.state.historyAction).toBe('REPLACE');
    expect(fetch.mock.calls.some(([url]) => String(url).includes('action=orders'))).toBe(false);
    await go('/order-tracking');
    expect(
      await content.findByRole('heading', { name: translations.en.orderTracking.title }),
    ).toBeVisible();
    expect(content.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument();
  });
});

describe('deferred footer lifecycle', () => {
  function mount() {
    return render(
      <MemoryRouter>
        <LanguageProvider>
          <CookieProvider>
            <DeferredFooter />
          </CookieProvider>
        </LanguageProvider>
      </MemoryRouter>,
    );
  }

  it('loads once on approach, exposes the real support links and releases its observer', async () => {
    const observed = observeNearViewport();
    mount();
    const anchor = document.querySelector('.deferred-footer');
    const listener = observed.get(anchor);
    act(() => listener([{ target: anchor, isIntersecting: false }]));
    expect(screen.queryByRole('contentinfo')).toBeNull();
    act(() => listener([{ target: anchor, isIntersecting: true }]));
    const footer = await screen.findByRole('contentinfo');
    expect(footer.querySelector('a[href="/contact"]')).toBeInTheDocument();
    expect(observed.size).toBe(0);
  });

  it('loads even when intersection tracking is unavailable', async () => {
    mount();
    expect(await screen.findByRole('contentinfo')).toBeVisible();
  });

  it.each(['initial', 'hashchange'])(
    'handles a newsletter action from %s without scrolling or deleting unrelated fragments',
    async (mode) => {
      const observed = observeNearViewport();
      const fragment = '#newsletter_action=invalid&keep=ok';
      if (mode === 'initial') history.replaceState(null, '', fragment);
      mount();
      if (mode === 'hashchange') {
        history.replaceState(null, '', '#keep=ok');
        fireEvent(window, new Event('hashchange'));
        expect(screen.queryByRole('contentinfo')).toBeNull();
        history.replaceState(null, '', fragment);
        fireEvent(window, new Event('hashchange'));
      }
      expect(await screen.findByRole('contentinfo')).toBeVisible();
      await waitFor(() => expect(location.hash).toBe('#keep=ok'));
      expect(fetch).not.toHaveBeenCalled();
      expect(observed.size).toBe(0);
    },
  );
});

describe('visitor control over installation and updates', () => {
  function emit(type) {
    act(() => worker.listeners.forEach((listener) => listener({ type })));
  }
  const button = (name) => screen.getByRole('button', { name });

  it('keeps offline warnings available in standalone mode without offering a second install', () => {
    worker.isStandalone.mockReturnValue(true);
    localStorage.setItem('lha-language', 'ar');
    const view = render(
      <LanguageProvider>
        <PwaPrompt />
      </LanguageProvider>,
    );
    emit('install-available');
    expect(view.container).toBeEmptyDOMElement();
    fireEvent(window, new Event('offline'));
    expect(screen.getByText(/أنت غير متصل/).parentElement).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent(window, new Event('online'));
    expect(view.container).toBeEmptyDOMElement();
    emit('update-ready');
    fireEvent.click(button('لاحقًا'));
    expect(view.container).toBeEmptyDOMElement();
    expect(worker.applyPwaUpdate).not.toHaveBeenCalled();
  });

  it('dismisses without prompting and consumes a later install offer exactly once', async () => {
    render(
      <LanguageProvider>
        <PwaPrompt />
      </LanguageProvider>,
    );
    emit('install-available');
    fireEvent.click(button('Dismiss'));
    expect(worker.promptInstall).not.toHaveBeenCalled();
    emit('install-available');
    worker.promptInstall.mockResolvedValueOnce(true);
    await act(async () => {
      fireEvent.click(button('Install'));
    });
    expect(worker.promptInstall).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('protects a focused form and permits just one reload after explicit approval', () => {
    const reload = vi.fn();
    // jsdom's non-configurable Location reports attempts to navigate through
    // its virtual console. Observe only that signal, forwarding all other errors.
    const events = globalThis.jsdom.virtualConsole;
    const original = events.emit.bind(events);
    vi.spyOn(events, 'emit').mockImplementation((name, ...args) => {
      if (
        name === 'jsdomError' &&
        args[0].type === 'not-implemented' &&
        /navigation/.test(args[0].message)
      ) {
        reload();
        return true;
      }
      return original(name, ...args);
    });
    render(
      <LanguageProvider>
        <form>
          <input aria-label="Address" />
        </form>
        <PwaPrompt />
      </LanguageProvider>,
    );
    emit('controller-changed');
    expect(reload).not.toHaveBeenCalled();
    emit('update-ready');
    const address = screen.getByRole('textbox');
    address.focus();
    fireEvent.click(button('Update'));
    expect(worker.applyPwaUpdate).not.toHaveBeenCalled();
    emit('controller-changed');
    expect(reload).not.toHaveBeenCalled();
    button('Update').focus();
    fireEvent.click(button('Update'));
    expect(worker.applyPwaUpdate).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    emit('controller-changed');
    emit('controller-changed');
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('pointer and motion preferences', () => {
  it('tracks a fine pointer and stops scheduling frames as soon as reduced motion is enabled', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    const motion = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal('matchMedia', (query) =>
      query === '(pointer:fine)' ? { matches: true } : motion,
    );
    const { container } = render(
      <>
        <PremiumCursor />
        <button>
          <span>Next</span>
        </button>
      </>,
    );
    const dot = container.querySelector('.premium-cursor-dot');
    const ring = container.querySelector('.premium-cursor-ring');
    const move = (x) =>
      fireEvent(window, new MouseEvent('pointermove', { clientX: x, clientY: 60 }));
    move(100);
    expect(dot.style.transform).toBe('translate3d(100px,60px,0)');
    vi.advanceTimersByTime(16);
    const first = ring.style.transform;
    vi.advanceTimersByTime(16);
    expect(ring.style.transform).not.toBe(first);
    fireEvent.pointerOver(screen.getByText('Next'));
    expect(ring).toHaveClass('is-active');
    expect(dot).toHaveClass('is-active');
    fireEvent.pointerOver(document.body);
    expect(ring).not.toHaveClass('is-active');
    act(() => motion.dispatchEvent(Object.assign(new Event('change'), { matches: true })));
    expect(container.querySelector('.premium-cursor-dot')).toBeNull();
    move(150);
    expect(dot.style.transform).toBe('translate3d(100px,60px,0)');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not follow a coarse pointer', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    const { container } = render(<PremiumCursor />);
    fireEvent(window, new MouseEvent('pointermove', { clientX: 99, clientY: 52 }));
    expect(container.querySelector('.premium-cursor-dot').style.transform).toBe('');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('document bootstrap', () => {
  // The entry is intentionally a once-per-document side effect. Recreate that
  // boundary and release its document-lifetime listeners after every import.
  let root, replay;
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, fn, options) => {
      add(type, fn, options);
      undo.push(() => window.removeEventListener(type, fn, options));
    });
    root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
    undo.push(() => root.remove());
    replay = vi.fn().mockResolvedValue(undefined);
    vi.doMock('../src/services/formspree', () => ({ retryPendingFormspree: replay }));
    vi.doMock('../src/Academy', () => ({ default: () => <span>Loaded</span> }));
    vi.doMock('react-dom/client', async (load) => {
      const real = await load();
      function track(appRoot) {
        undo.push(() => act(() => appRoot.unmount()));
        return appRoot;
      }
      return {
        createRoot: (...args) => track(real.createRoot(...args)),
        hydrateRoot: (...args) => track(real.hydrateRoot(...args)),
      };
    });
    undo.push(() => {
      vi.doUnmock('../src/services/formspree');
      vi.doUnmock('../src/Academy');
      vi.doUnmock('react-dom/client');
    });
  });
  async function boot() {
    await act(async () => {
      await import('../src/main.jsx');
    });
    expect(root).toHaveTextContent('Loaded');
  }
  function styles(home = false) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/assets/index-1234abcd.css';
    if (home) {
      link.id = 'home-sheet';
      link.media = 'print';
      const critical = document.createElement('style');
      critical.id = 'home-first';
      const template = document.createElement('template');
      template.id = 'home-first-visit';
      document.head.append(critical);
      document.body.append(template);
      undo.push(() => {
        critical.remove();
        template.remove();
      });
    }
    document.head.append(link);
    undo.push(() => link.remove());
    return link;
  }
  it('hydrates the marked pre-render without replacing the first screen and clears the single-retry guard', async () => {
    const link = styles(true);
    document.getElementById('home-first-visit').remove();
    root.setAttribute('data-home-start', '');
    root.innerHTML = '<span>Loaded</span>';
    const existing = root.firstChild;
    sessionStorage.setItem('lha-entry-recovery', '1');
    await boot();
    expect(root.firstChild).toBe(existing);
    expect(link.getAttribute('href')).toBe('/assets/index-1234abcd.css');
    expect(link.media).toBe('print');
    expect(root).not.toHaveAttribute('data-home-start');
    expect(root).toHaveAttribute('data-home-hydrating');
    expect(sessionStorage.getItem('lha-entry-recovery')).toBeNull();
  });
  it('renders normally under denied storage and retries the pending queue on first interaction and reconnection', async () => {
    property(window, 'sessionStorage', {
      get() {
        throw new Error('denied');
      },
    });
    root.innerHTML = '<span>Previous visit</span>';
    await boot();
    expect(worker.registerPwa).not.toHaveBeenCalled();
    replay.mockRejectedValueOnce(new Error('offline'));
    fireEvent(window, new Event('online'));
    await vi.dynamicImportSettled();
    expect(replay).toHaveBeenCalledTimes(1);
    expect(worker.registerPwa).not.toHaveBeenCalled();
    fireEvent.keyDown(window);
    fireEvent.pointerDown(window);
    vi.advanceTimersByTime(20000);
    await vi.dynamicImportSettled();
    expect(worker.registerPwa).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledTimes(2);
    fireEvent(window, new Event('online'));
    await vi.dynamicImportSettled();
    expect(worker.registerPwa).toHaveBeenCalledTimes(2);
    expect(replay).toHaveBeenCalledTimes(3);
  });
  it('keeps installation off the critical path and starts once on the idle deadline', async () => {
    await boot();
    replay.mockRejectedValueOnce(new Error('queue temporarily unavailable'));
    vi.advanceTimersByTime(19999);
    expect(worker.registerPwa).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    fireEvent.keyDown(window);
    await vi.dynamicImportSettled();
    expect(worker.registerPwa).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledTimes(1);
  });
  it('waits for the original home sheet before retrying and retains the first paint until success', async () => {
    const link = styles(true);
    property(document, 'readyState', { value: 'interactive' });
    property(link, 'sheet', {
      get() {
        throw new Error('unreadable');
      },
    });
    await boot();
    expect(link.media).toBe('all');
    expect(document.getElementById('home-first-visit')).toBeNull();
    expect(link.href).not.toContain('?');
    fireEvent(window, new Event('load'));
    expect(link.getAttribute('href')).toBe(
      location.origin + '/assets/index-1234abcd.css?lha_css_retry=1',
    );
    fireEvent(window, new Event('online'));
    expect(link.href).toMatch(/retry=1$/);
    fireEvent.error(link);
    expect(document.getElementById('home-first')).not.toBeNull();
    fireEvent(window, new Event('online'));
    expect(link.href).toMatch(/retry=2$/);
    fireEvent.load(link);
    expect(document.getElementById('home-first')).toBeNull();
    fireEvent(window, new Event('online'));
    await vi.dynamicImportSettled();
    expect(link.href).toMatch(/retry=2$/);
  });
  it('never redownloads an already usable home stylesheet', async () => {
    const link = styles(true);
    property(link, 'sheet', { value: { cssRules: [{}] } });
    await boot();
    expect(document.getElementById('home-first')).toBeNull();
    expect(link.getAttribute('href')).toBe('/assets/index-1234abcd.css');
  });
  it('recovers an interrupted deep-link sheet only when online', async () => {
    const link = styles();
    let online = false;
    property(navigator, 'onLine', { get: () => online });
    await boot();
    expect(link.href).not.toContain('?');
    online = true;
    fireEvent(window, new Event('online'));
    await vi.dynamicImportSettled();
    expect(link.href).toBe(location.origin + '/assets/index-1234abcd.css?lha_css_retry=1');
  });
  it('rejects a cross-origin stylesheet resolved through a substituted base URI', async () => {
    const base = document.createElement('base');
    base.href = 'https://other.example/';
    document.head.prepend(base);
    undo.push(() => base.remove());
    const link = styles();
    await boot();
    expect(link.href).toBe('https://other.example/assets/index-1234abcd.css');
  });
});
