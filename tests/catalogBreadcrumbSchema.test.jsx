import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { SITE, STORAGE_KEYS } from '../src/config';
import { CookieProvider } from '../src/context/CookieContext';
import { LanguageProvider } from '../src/context/LanguageContext';
import { translations } from '../src/data/translations';
import ShopPage from '../src/pages/ShopPage';
import ProductPage from '../src/pages/ProductPage';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../src/context/CartContext', () => ({ useCart: () => ({}) }));
vi.mock('../src/context/CompareContext', () => ({ useCompare: () => ({ has: () => false }) }));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({ currency: 'USD', format: String }),
}));
vi.mock('../src/hooks/useCatalogInventory', async (load) => ({
  ...(await load()),
  useCatalogInventory: () => null,
}));

const scripts = 'script[type="application/ld+json"]';

afterEach(() => {
  localStorage.removeItem(STORAGE_KEYS.language);
  cleanup();
  expect(document.head.querySelectorAll(scripts)).toHaveLength(0);
});

for (const lang of ['en', 'ar']) {
  it.each([
    ['/shop?filter=best', ['']],
    ['/shop/clothing?sort=new', ['', '/shop']],
    ['/shop/clothing/t-shirts?size=XL', ['', '/shop', '/shop/clothing']],
    [
      '/products/all-i-know-is-win-tee?color=white',
      ['', '/shop', '/shop/clothing', '/shop/clothing/t-shirts'],
    ],
  ])('publishes localized canonical ' + lang + ' breadcrumbs for %s', async (path, ancestors) => {
    localStorage.setItem(STORAGE_KEYS.language, lang);
    render(
      <HelmetProvider>
        <MemoryRouter initialEntries={[path]}>
          <LanguageProvider>
            <CookieProvider>
              <Routes>
                <Route path="/shop/:category?/:subcategory?" element={<ShopPage />} />
                <Route path="/products/:slug" element={<ProductPage />} />
              </Routes>
            </CookieProvider>
          </LanguageProvider>
        </MemoryRouter>
      </HelmetProvider>,
    );
    const nav = screen.getByRole('navigation', { name: translations[lang].a11y.breadcrumb });
    const labels = [...nav.querySelectorAll('a, [aria-current="page"]')].map(
      (el) => el.textContent,
    );
    expect(labels[0]).toBe(translations[lang].nav.home);
    expect(labels).toHaveLength(ancestors.length + 1);
    const trail = await waitFor(() => {
      const lists = [...document.head.querySelectorAll(scripts)]
        .map((node) => JSON.parse(node.textContent))
        .filter((schema) => schema['@type'] === 'BreadcrumbList');
      expect(lists).toHaveLength(1);
      return lists[0];
    });
    expect(trail.itemListElement).toEqual(
      labels.map((name, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name,
        ...(index < ancestors.length ? { item: SITE.domain + ancestors[index] } : {}),
      })),
    );
  });
}
