import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const originalServiceWorker = navigator.serviceWorker;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: originalServiceWorker,
  });
  document.head
    .querySelectorAll('[data-lha-analytics],[data-lha-heatmap]')
    .forEach((x) => x.remove());
  delete window.gtag;
  delete window.clarity;
  delete window.ApplePaySession;
  delete window.PaymentRequest;
});

describe('analytics consent lifecycle', () => {
  beforeEach(() => {
    vi.resetModules();
  });
  it('counts an allowed action once without sending customer fields or a page URL', async () => {
    const fetcher = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));
    const mod = await import('../src/utils/analytics');
    mod.trackPage('/account?token=private');
    expect(fetcher).not.toHaveBeenCalled();
    mod.initAnalytics(true);
    mod.trackEvent('search_query', { query: 'private' });
    mod.trackEvent('search_query');
    mod.trackEvent('unknown');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      body: '{"event":"search_query"}',
    });
    mod.revokeAnalyticsConsent();
    mod.trackPage();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('central payment routing', () => {
  it('sends enabled online methods through the storefront gateway only', async () => {
    const transport = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ ok: true, url: 'https://checkout.example.test' }));
    const { createCheckoutSession } = await import('../src/utils/payments');
    await expect(createCheckoutSession({ cart: [] }, ['libyan_card'])).resolves.toEqual({
      url: 'https://checkout.example.test',
    });
    expect(transport).toHaveBeenCalledWith(
      '/api/storefront?action=payment',
      expect.objectContaining({ method: 'POST' }),
    );
  });
  it('keeps checkout closed when the merchant is unavailable', async () => {
    const transport = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 503 }));
    const { createCheckoutSession } = await import('../src/utils/payments');
    await expect(createCheckoutSession({}, ['cash_on_delivery'])).rejects.toMatchObject({
      code: 'not_configured',
    });
    expect(transport).not.toHaveBeenCalled();
    await expect(createCheckoutSession({}, ['libyan_card'])).rejects.toMatchObject({
      code: 'session_failed',
    });
  });
});

describe('PWA registration lifecycle', () => {
  it('registers, emits install/update/controller events, prompts and applies updates', async () => {
    vi.stubEnv('DEV', false);
    const waiting = { postMessage: vi.fn() };
    let updateFound;
    let stateChange;
    const installing = {
      state: 'installing',
      addEventListener: vi.fn((name, fn) => {
        if (name === 'statechange') stateChange = fn;
      }),
    };
    const registration = {
      waiting,
      installing,
      addEventListener: vi.fn((name, fn) => {
        if (name === 'updatefound') updateFound = fn;
      }),
    };
    let controllerChange;
    const sw = {
      controller: {},
      register: vi.fn().mockResolvedValue(registration),
      addEventListener: vi.fn((name, fn) => {
        if (name === 'controllerchange') controllerChange = fn;
      }),
    };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw });
    const events = new Map();
    vi.stubGlobal(
      'addEventListener',
      vi.fn((name, fn) => events.set(name, fn)),
    );
    const mod = await import('../src/utils/registerPwa.js');
    const received = [];
    const unsubscribe = mod.onPwaEvent((event) => received.push(event.type));
    mod.registerPwa();
    await vi.waitFor(() => expect(sw.register).toHaveBeenCalled());
    expect(received).toContain('update-ready');

    const prompt = vi.fn();
    events.get('beforeinstallprompt')({
      preventDefault: vi.fn(),
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    expect(await mod.promptInstall()).toBe(true);
    expect(prompt).toHaveBeenCalled();
    events.get('appinstalled')();
    updateFound();
    installing.state = 'installed';
    stateChange();
    controllerChange();
    expect(received).toContain('installed');
    expect(received).toContain('controller-changed');
    mod.applyPwaUpdate();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    unsubscribe();
  });

  it('warns on registration failure and supports dismissed install/standalone fallback', async () => {
    vi.stubEnv('DEV', false);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sw = { register: vi.fn().mockRejectedValue(new Error('no sw')) };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw });
    const events = new Map();
    vi.stubGlobal(
      'addEventListener',
      vi.fn((name, fn) => events.set(name, fn)),
    );
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false })),
    );
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: false });
    const mod = await import('../src/utils/registerPwa.js');
    mod.registerPwa();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    events.get('beforeinstallprompt')({
      preventDefault() {},
      prompt: vi.fn(),
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    expect(await mod.promptInstall()).toBe(false);
    expect(mod.isStandalone()).toBe(false);
  });
});

describe('PWA defensive branches', () => {
  it('skips registration in development and without service worker, and handles empty actions', async () => {
    vi.stubEnv('DEV', true);
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: undefined });
    const mod = await import('../src/utils/registerPwa.js?defensive=1');
    expect(mod.registerPwa()).toBeUndefined();
    expect(await mod.promptInstall()).toBe(false);
    expect(mod.applyPwaUpdate()).toBeUndefined();
  });

  it('covers installed worker without controller and standalone true branches', async () => {
    vi.stubEnv('DEV', false);
    let stateChange;
    const installing = {
      state: 'installing',
      addEventListener: vi.fn((_, fn) => {
        stateChange = fn;
      }),
    };
    const registration = { waiting: null, installing, addEventListener: vi.fn((_, fn) => fn()) };
    const sw = {
      controller: null,
      register: vi.fn().mockResolvedValue(registration),
      addEventListener: vi.fn(),
    };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw });
    vi.stubGlobal('addEventListener', vi.fn());
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true })),
    );
    const mod = await import('../src/utils/registerPwa.js?defensive=2');
    mod.registerPwa();
    await vi.waitFor(() => expect(sw.register).toHaveBeenCalled());
    installing.state = 'installed';
    stateChange();
    expect(mod.isStandalone()).toBe(true);
  });
});
