import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { SITE, STORAGE_KEYS } from '../src/config';
import { CookieProvider } from '../src/context/CookieContext';
import { LanguageProvider, useLanguage } from '../src/context/LanguageContext';
import { getProduct } from '../src/data/products';
import { translations } from '../src/data/translations';
import OfflinePage from '../src/pages/OfflinePage';
import OrderDetailPage from '../src/pages/OrderDetailPage';
import ProductPage from '../src/pages/ProductPage';
import ShopPage from '../src/pages/ShopPage';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: null, loading: true }) }));
vi.mock('../src/context/CartContext', () => ({ useCart: () => ({}) }));
vi.mock('../src/context/CompareContext', () => ({ useCompare: () => ({ has: () => false }) }));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({ currency: 'USD', format: String }),
}));

const data = () =>
  [...document.head.querySelectorAll('script[type="application/ld+json"]')].map((tag) =>
    JSON.parse(tag.textContent),
  );
const product = () => data().find((schema) => schema['@type'] === 'Product');
const tags = (selector) =>
  [...document.head.querySelectorAll(selector)].map((node) => node.content || node.href);
function SwitchLanguage() {
  const { setLang } = useLanguage();
  return <button onClick={() => setLang('ar')}>Arabic</button>;
}
function renderPath(path) {
  document.head.insertAdjacentHTML(
    'beforeend',
    '<script type="application/ld+json" data-static-schema>{"@type":"Previous"}</script>',
  );
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <LanguageProvider>
          <CookieProvider>
            <SwitchLanguage />
            <Routes>
              <Route path="/shop/:category/:subcategory" element={<ShopPage />} />
              <Route path="/products/:slug" element={<ProductPage />} />
              <Route path="/order-tracking/:orderNumber" element={<OrderDetailPage />} />
              <Route path="/offline" element={<OfflinePage />} />
            </Routes>
          </CookieProvider>
        </LanguageProvider>
      </MemoryRouter>
    </HelmetProvider>,
  );
}
afterEach(() => {
  cleanup();
  expect(data()).toEqual([]);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

it('publishes the displayed SKU quote and withdraws it on disconnection or a stock-only refresh', async () => {
  const tee = getProduct('all-i-know-is-win-tee');
  const path = '/products/' + tee.slug;
  const black = tee.variants.find((v) => v.color === 'black' && v.size === 'L');
  const white = tee.variants.find((v) => v.color === 'white' && v.size === 'L');
  const firstWhite = tee.variants.find((v) => v.color === 'white');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const receive = (...rows) =>
    fetch.mockImplementation(async () =>
      Response.json({
        authority: 'center-vision',
        variants: [{ sku: black.sku, price: 12, available: 6 }, ...rows],
      }),
    );
  receive({ sku: firstWhite.sku, price: 20, available: 0 });
  const view = renderPath(path + '?color=white&size=L&email=private#private');
  expect(product()).not.toHaveProperty('offers');
  await waitFor(() =>
    expect(product()).toMatchObject({
      sku: firstWhite.sku,
      offers: { priceCurrency: 'USD', price: 20, availability: 'https://schema.org/OutOfStock' },
    }),
  );
  expect(data()).toHaveLength(2);
  act(() => window.dispatchEvent(new Event('offline')));
  expect(product()).not.toHaveProperty('offers');
  receive({ sku: white.sku, price: 25, available: 3 });
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() =>
    expect(product()).toMatchObject({
      sku: white.sku,
      offers: {
        priceCurrency: 'USD',
        price: 25,
        availability: 'https://schema.org/InStock',
        url: SITE.domain + path + '?color=white&size=L',
      },
    }),
  );
  expect(view.container.querySelector('.piece-heading .price-now')).toHaveTextContent('25');
  expect(tags('link[rel=canonical]')).toEqual([SITE.domain + path]);
  expect(document.head.innerHTML).not.toContain('private');
  receive({ sku: white.sku, available: 3 });
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(product()).not.toHaveProperty('offers'));
});

it('replaces static metadata with one localized collection, preserving its specific image', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ authority: 'not-enabled', variants: [] })),
  );
  const path = '/shop/clothing/t-shirts';
  const view = renderPath(path + '?size=L&q=private');
  for (const [lang, locale, alternate] of [
    ['en', 'en_US', 'ar_LY'],
    ['ar', 'ar_LY', 'en_US'],
  ]) {
    if (lang === 'ar') fireEvent.click(view.getByText('Arabic'));
    await waitFor(() => expect(tags('[property="og:locale"]')).toEqual([locale]));
    expect(tags('[property="og:locale:alternate"]')).toEqual([alternate]);
    expect(tags('link[rel=canonical]')).toEqual([SITE.domain + path]);
    expect(tags('[property="og:image"]')).toEqual([
      SITE.domain + '/images/products/lha-logo-performance-tee-black.webp',
    ]);
    expect(tags('[name="twitter:image"]')).toEqual(tags('[property="og:image"]'));
    expect(data().map((s) => s['@type'])).toEqual(['CollectionPage', 'BreadcrumbList']);
    expect(data()[1].itemListElement[0].name).toBe(translations[lang].nav.home);
    expect(document.head.innerHTML).not.toContain('private');
  }
});

it.each([
  ['/order-tracking/LH-ORD-0009999', '/order-tracking'],
  ['/products/missing', '/404'],
  ['/offline', '/offline'],
])('keeps %s out of indexes and clears previous structured data', async (path, canonical) => {
  localStorage.setItem(STORAGE_KEYS.language, 'ar');
  renderPath(path + '?email=private#private');
  await waitFor(() => expect(tags('link[rel=canonical]')).toEqual([SITE.domain + canonical]));
  expect(tags('[property="og:url"]')).toEqual([SITE.domain + canonical]);
  expect(tags('meta[name=robots]')).toEqual(['noindex, nofollow']);
  expect(tags('meta[name=description]')[0]?.trim()).toBeTruthy();
  expect(document.head.innerHTML).not.toMatch(/LH-ORD-0009999|private|missing/);
  expect(data()).toEqual([]);
});
