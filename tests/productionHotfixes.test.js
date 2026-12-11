import { sendFormspree } from '../src/services/formspree';
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8');

describe('production deployment hotfixes', () => {
  it('routes contact, newsletter and orders through Center Vision only', () => {
    const service = read('src/services/formspree.js');
    const contact = read('src/pages/ContactPage.jsx');
    const newsletter = read('src/components/common/Newsletter.jsx');
    const checkout = read('src/pages/CheckoutPage.jsx');
    expect(service).not.toContain('https://formspree.io');
    expect(read('api/formspree.js')).toContain('/v1/public/inquiries');
    expect(read('api/order-notification.js')).not.toContain('https://formspree.io');
    expect(contact).toContain('sendContactInquiry');
    expect(newsletter).toContain("newsletterRequest('newsletter'");
    expect(checkout).toContain('New LHA order');
    expect(checkout).toContain('orderNumber: confirmedNumber');
  });

  it('shows both physical products and online training in favorites', () => {
    const favorites = read('src/pages/FavoritesPage.jsx');
    expect(favorites).toContain("from '../data/onlineTraining'");
    expect(favorites).toContain('<TrainingCard');
    expect(favorites).toContain('savedCount');
  });

  it('keeps prices and cash checkout functional when cloud commerce settings are unavailable', () => {
    const commerce = read('src/context/CommerceContext.jsx');
    expect(commerce).toContain('SAFE_USD_TO_LYD_FALLBACK = 9');
    expect(commerce).toContain("rateStatus === 'fallback'");
  });

  it('uses the central account service for signup and login', () => {
    const auth = read('src/context/AuthContext.jsx');
    expect(auth).toContain("perform('register'");
    expect(auth).toContain("perform('login'");
    expect(auth).not.toContain('LOCAL_ACCOUNTS_KEY');
  });

  it('contains the mobile filter, colour and RTL containment corrections', () => {
    const css = read('src/styles/global.css');
    expect(css).toContain('.filters-drawer-panel.mobile-filter-sheet');
    expect(css).toContain('.color-dots');
    expect(css).toContain("html[dir='rtl'] #root");
  });
});

it('portals mobile filter and sort sheets to document.body and removes off-screen transforms', () => {
  const shop = read('src/pages/ShopPage.jsx');
  const css = read('src/styles/global.css');
  expect(shop).toContain("import { createPortal } from 'react-dom'");
  expect(shop.match(/createPortal\(/g)?.length).toBe(2);
  expect(shop).toContain('document.body');
  expect(css).toContain('z-index: 2147483000 !important');
  expect(css).toContain('transform: none !important');
});

it('sends the reply address and retries an order only through its persistence endpoint', async () => {
  vi.useFakeTimers();
  const transport = vi.fn(async () => new Response('', { status: 503 }));
  vi.stubGlobal('fetch', transport);
  try {
    const pending = expect(
      sendFormspree({ formType: 'order', email: 'qa@lha.example' }),
    ).rejects.toThrow();
    await vi.runAllTimersAsync();
    await pending;
    expect(transport).toHaveBeenCalledTimes(3);
    for (const [url, request] of transport.mock.calls) {
      expect(url).toBe('/api/order-notification');
      expect(JSON.parse(request.body)._replyto).toBe('qa@lha.example');
    }
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('hard-locks English and Arabic layouts to the viewport without horizontal page movement', () => {
  const css = read('src/styles/global.css');
  expect(css).toContain('overscroll-behavior-x: none');
  expect(css).toContain("html[dir='rtl'] .site-shell");
  expect(css).toContain('overflow-x: hidden !important');
});
