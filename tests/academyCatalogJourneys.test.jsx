import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { convertPrice } from '../src/services/money';
import { STORAGE_KEYS } from '../src/config';
import { LanguageProvider } from '../src/context/LanguageContext';
import { CookieProvider } from '../src/context/CookieContext';
import { CompareProvider } from '../src/context/CompareContext';
import { products } from '../src/data/products';
import { translations } from '../src/data/translations';
import ShopPage from '../src/pages/ShopPage';
import ComparePage from '../src/pages/ComparePage';

const session = vi.hoisted(() => ({ user: null, currency: 'USD', addItem: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({ user: session.user, loading: false }),
}));
vi.mock('../src/context/CartContext', async (load) => ({
  ...(await load()),
  useCart: () => ({ addItem: session.addItem }),
}));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({
    currency: session.currency,
    usdToLydRate: 9,
    format: (value) =>
      String(session.currency === 'LYD' ? convertPrice(value, 'USD', 'LYD', 9) : value),
  }),
}));

// Only three variants have a positive central balance. The prices intentionally
// differ from the catalog and from other colors of the same product.
const offers = [
  { sku: 'LHA-TEE-WIN-BL-M', available: 2, price: 28.5 },
  { sku: 'LHA-TEE-WIN-WH-L', available: 1, price: 18 },
  { sku: 'LHA-TEE-TROOPS-BL-M', available: 3, price: 11 },
];
const inventory = (variants = offers) => Response.json({ authority: 'center-vision', variants });
const supply = vi.fn();
const tee = products.find((p) => p.sku === 'LHA-TEE-WIN');
const other = products.find((p) => p.sku === 'LHA-TEE-TROOPS');
const path = '/shop/clothing/t-shirts';
const compareKey = STORAGE_KEYS.compare + ':guest';
const button = (name, scope = screen) => scope.getByRole('button', { name });
const click = (name, scope = screen) => fireEvent.click(button(name, scope));
const gallery = () => [...document.querySelectorAll('article[data-catalog-entry]')];
const links = () =>
  gallery().map((item) => item.querySelector('[data-catalog-link=name]').getAttribute('href'));
const store = (ids) => localStorage.setItem(compareKey, JSON.stringify(ids));
let router;
async function visit(url, lang = 'en') {
  localStorage.setItem(STORAGE_KEYS.language, lang);
  router = createMemoryRouter(
    [
      { path: '/shop/:category?/:subcategory?', element: <ShopPage /> },
      { path: '/compare', element: <ComparePage /> },
      { path: '/products/:slug', element: <h1>Product destination</h1> },
    ],
    { initialEntries: [url] },
  );
  await act(async () => {
    render(
      <HelmetProvider>
        <LanguageProvider>
          <CookieProvider>
            <CompareProvider>
              <RouterProvider router={router} />
            </CompareProvider>
          </CookieProvider>
        </LanguageProvider>
      </HelmetProvider>,
    );
  });
}
const params = () => new URLSearchParams(router.state.location.search);
const dialog = () => within(screen.getByRole('dialog'));
const pills = () => within(document.querySelector('.mobile-filter-pills'));
const sidebar = () => within(screen.getByRole('complementary'));
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  session.user = null;
  session.currency = 'USD';
  session.addItem.mockReset();
  vi.stubGlobal(
    'fetch',
    supply.mockReset().mockImplementation(async (url) => {
      if (url !== '/api/center-vision-inventory') throw Error('Unexpected endpoint');
      return inventory();
    }),
  );
});
afterEach(() => {
  cleanup();
  router?.dispose();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it('applies a phone filter draft once, using LYD bounds, selected SKU and central stock', async () => {
  session.currency = 'LYD';
  await visit(path + '?instock=1&ref=mail');
  expect(gallery()).toHaveLength(2);
  const opener = button(/Filters/, pills());
  fireEvent.click(opener);
  expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
  expect(document.body.style.overflow).toBe('hidden');
  click('Size', dialog());
  click('L', dialog());
  click('M', dialog());
  click('L', dialog());
  expect(button('M', dialog())).toHaveAttribute('aria-pressed', 'true');
  click('Back', dialog());
  click('Colour', dialog());
  click('White', dialog());
  click('Black', dialog());
  click('White', dialog());
  click('Back', dialog());
  click('Price range', dialog());
  click(/0 LYD.+225 LYD/, dialog());
  expect(params().has('min')).toBe(false);
  expect(gallery()).toHaveLength(2);
  click('1 result', dialog());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.body.style.overflow).toBe('');
  expect(opener).toHaveFocus();
  expect(Object.fromEntries(params())).toEqual({
    instock: '1',
    ref: 'mail',
    size: 'M',
    color: 'black',
    min: '0',
    max: '225',
    priceCurrency: 'LYD',
  });
  expect(links()).toEqual(['/products/' + other.slug + '?color=black&size=M']);
  expect(gallery()[0].querySelector('.price-now')).toHaveTextContent(/^100$/);
});

it('discards a dismissed draft and restores the original history entry on Back', async () => {
  await visit(path + '?instock=1&filter=new&size=M&color=black&sort=price-desc');
  const original = router.state.location.search;
  const opener = document.querySelector('.shop-filter-btn');
  fireEvent.click(opener);
  click(/Availability/, dialog());
  expect(dialog().getByLabelText('In stock only')).toBeChecked();
  fireEvent.click(dialog().getByLabelText('In stock only'));
  fireEvent.click(dialog().getByLabelText('Best sellers'));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(router.state.location.search).toBe(original);
  expect(opener).toHaveFocus();
  fireEvent.click(opener);
  click('Clear all filters', dialog());
  click(/^\d+ results?$/, dialog());
  expect(router.state.location.search).toBe('?sort=price-desc');
  await act(async () => {
    await router.navigate(-1);
  });
  expect(router.state.location.search).toBe(original);
  expect(gallery()).toHaveLength(2);
});

it.each(['en', 'ar'])(
  'sorts actual variant quotes, preserves repeat filters and resets featured ordering (%s)',
  async (lang) => {
    await visit(path + '?instock=1&size=M&size=L&sort=unknown', lang);
    const t = translations[lang];
    expect(screen.getByRole('combobox')).toHaveValue('featured');
    click(t.shop.sortBy, pills());
    expect(dialog().getByRole('radio', { name: t.shop.sortFeatured })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    fireEvent.click(dialog().getByRole('radio', { name: t.shop.sortPriceAsc }));
    expect(params().getAll('size')).toEqual(['M', 'L']);
    expect(links()).toEqual([
      '/products/' + other.slug + '?color=black',
      '/products/' + tee.slug + '?color=white',
      '/products/' + tee.slug + '?color=black',
    ]);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'price-desc' } });
    expect(links()[0]).toBe('/products/' + tee.slug + '?color=black');
    click(
      lang === 'ar' ? 'إزالة M' : 'Remove M',
      within(document.querySelector('.catalog-applied')),
    );
    expect(params().getAll('size')).toEqual(['L']);
    expect(links()).toEqual(['/products/' + tee.slug + '?color=white&size=L']);
    click(t.shop.sortBy, pills());
    fireEvent.click(dialog().getByRole('radio', { name: t.shop.sortFeatured }));
    expect(params().has('sort')).toBe(false);
    expect(params().getAll('size')).toEqual(['L']);
  },
);

it('retains query context when switching categories, supports a shared socks path and recovers from an empty result', async () => {
  await visit(path + '?instock=1&ref=saved&sort=newest');
  click('Accessories', within(screen.getByRole('navigation', { name: 'Shop categories' })));
  click('Socks', within(screen.getByRole('navigation', { name: 'Accessories subcategories' })));
  expect(router.state.location.pathname).toBe('/shop/accessories/socks');
  expect(screen.getByText(translations.en.shop.empty)).toBeInTheDocument();
  click(/Filters/, pills());
  expect(dialog().queryByText('Size')).toBeNull();
  click('Close', dialog());
  click('Clear all filters', within(screen.getByText(translations.en.shop.empty).parentElement));
  expect(Object.fromEntries(params())).toEqual({ ref: 'saved', sort: 'newest' });
  expect(gallery()).toHaveLength(1);
  expect(links().every((href) => href.includes('performance-basketball-socks'))).toBe(true);
  click(
    'All Accessories',
    within(screen.getByRole('navigation', { name: 'Accessories subcategories' })),
  );
  expect(router.state.location.pathname).toBe('/shop/accessories');
  click('All', within(screen.getByRole('navigation', { name: 'Shop categories' })));
  expect(router.state.location.pathname).toBe('/shop');
});

it('preserves account-specific color and size when a compared product needs selection', async () => {
  session.user = { id: 'shopper' };
  store([other.id]);
  localStorage.setItem(
    'lha.catalog.compare.' + tee.id + ':guest',
    JSON.stringify({ color: 'black', size: 'M' }),
  );
  await visit(path + '?instock=1&color=white&size=L');
  expect(gallery()).toHaveLength(1);
  click('Compare product', within(gallery()[0]));
  await act(async () => {
    await router.navigate('/compare');
  });
  const expected = '/products/' + tee.slug + '?color=white&size=L';
  expect(screen.getByRole('link', { name: tee.name.en })).toHaveAttribute('href', expected);
  expect(screen.getByText('18')).toBeInTheDocument();
  expect(screen.queryByText(other.name.en)).toBeNull();
  click('Choose options: ' + tee.name.en);
  expect(screen.getByRole('heading', { name: 'Product destination' })).toBeInTheDocument();
  expect(router.state.location).toMatchObject({
    pathname: '/products/' + tee.slug,
    search: '?color=white&size=L',
    state: { from: '/compare', compareIds: [tee.id] },
  });
  expect(JSON.parse(localStorage.getItem(compareKey))).toEqual([other.id]);
  expect(session.addItem).not.toHaveBeenCalled();
});

it('filters differences, preserves focus on removal and clears the list only after confirmation', async () => {
  store([tee.id, other.id, 'retired']);
  await visit('/compare');
  expect(screen.getByText('Category')).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Show differences only'));
  expect(screen.queryByText('Category')).toBeNull();
  expect(screen.getByText('Colors')).toBeInTheDocument();
  click('Remove ' + tee.name.en + ' from comparison');
  await waitFor(() => expect(button('Remove ' + other.name.en + ' from comparison')).toHaveFocus());
  expect(screen.getByText('Category')).toBeInTheDocument();
  expect(screen.queryByLabelText('Show differences only')).toBeNull();
  click('Clear all');
  click('Cancel', dialog());
  expect(button('Clear all')).toHaveFocus();
  expect(JSON.parse(localStorage.getItem(compareKey))).toContain(other.id);
  click('Clear all');
  click('Clear comparison', dialog());
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  expect(screen.getByText('No products selected')).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(compareKey))).toEqual([]);
  expect(screen.getByRole('link', { name: 'Browse shop' })).toHaveAttribute('href', '/shop');
});

it('applies inclusive desktop price bounds to the selected SKU and clears currency when the final bound is removed', async () => {
  session.currency = 'LYD';
  await visit(path + '?instock=1&filter=new');
  const filters = sidebar();
  const low = filters.getByLabelText('Min');
  const high = filters.getByLabelText('Max');
  // Center Vision quotes in USD. At 9 LYD per dollar both bounds round up to the next 5 LYD.
  fireEvent.change(low, { target: { value: '100' } });
  fireEvent.change(high, { target: { value: '165' } });
  expect(Object.fromEntries(params())).toMatchObject({
    min: '100',
    max: '165',
    priceCurrency: 'LYD',
  });
  expect(links().sort()).toEqual(
    ['/products/' + tee.slug + '?color=white', '/products/' + other.slug + '?color=black'].sort(),
  );
  click('Black', filters);
  click('M', filters);
  expect(links()).toEqual(['/products/' + other.slug + '?color=black&size=M']);
  fireEvent.change(low, { target: { value: '101' } });
  expect(gallery()).toHaveLength(0);
  fireEvent.change(low, { target: { value: '-1' } });
  expect(params().has('min')).toBe(false);
  expect(params().get('priceCurrency')).toBe('LYD');
  fireEvent.change(high, { target: { value: '' } });
  expect(params().has('priceCurrency')).toBe(false);
  expect(gallery()).toHaveLength(2);
  fireEvent.click(filters.getByLabelText('New arrivals'));
  expect(params().has('filter')).toBe(false);
  fireEvent.click(filters.getByLabelText('Best sellers'));
  expect(params().get('best')).toBe('1');
  expect(gallery()).toHaveLength(0);
  fireEvent.click(filters.getByLabelText('Best sellers'));
  fireEvent.click(filters.getByLabelText('In stock only'));
  expect(Object.fromEntries(params())).toEqual({ size: 'M', color: 'black' });
});

it('keeps Arabic search and category changes in history while enabling an empty query recovery', async () => {
  const q = 'تيشيرت تدريب بطبعة';
  const t = translations.ar;
  await visit(path + '?instock=1&q=' + encodeURIComponent(q), 'ar');
  expect(links()).toEqual(['/products/' + other.slug + '?color=black']);
  fireEvent.click(sidebar().getByLabelText('شورتات'));
  expect(router.state.location.pathname).toBe('/shop/clothing/shorts');
  expect(params().get('q')).toBe(q);
  expect(screen.getByText(t.shop.empty)).toBeInTheDocument();
  fireEvent.click(sidebar().getByLabelText('تيشيرتات'));
  expect(gallery()).toHaveLength(1);
  click('إزالة ' + q, within(document.querySelector('.catalog-applied')));
  expect(params().has('q')).toBe(false);
  expect(gallery()).toHaveLength(2);
  await act(async () => {
    await router.navigate(-1);
  });
  expect(router.state.location.pathname).toBe('/shop/clothing/shorts');
  expect(params().get('q')).toBe(q);
});

it('distinguishes missing categories, future collections and unavailable previews', async () => {
  await visit('/shop/accessories/unlisted');
  expect(
    screen.getByRole('heading', { name: translations.en.errors.notFoundTitle }),
  ).toBeInTheDocument();
  expect(gallery()).toHaveLength(0);
  await act(async () => {
    await router.navigate('/shop/accessories/balls');
  });
  expect(screen.queryByText('404')).toBeNull();
  expect(screen.getByRole('link', { name: 'Explore accessories' })).toHaveAttribute(
    'href',
    '/shop/accessories',
  );
  expect(screen.getByRole('link', { name: translations.en.nav.onlineTraining })).toHaveAttribute(
    'href',
    '/online-training',
  );
  expect(gallery()).toHaveLength(0);
  await act(async () => {
    await router.navigate('/shop/accessories/bags');
  });
  expect(screen.getByRole('link', { name: 'Preview the pieces' })).toHaveAttribute(
    'href',
    '#collection-products',
  );
  expect(gallery().length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'Choose options' })).toBeNull();
});

it('follows inventory changes in comparison without unlocking upcoming products or guessing a size', async () => {
  const upcoming = products.find((p) => p.sku === 'LHA-BAG-ELITE');
  const shorts = products.find((p) => p.sku === 'LHA-SHT-PERF');
  store([shorts.id, upcoming.id]);
  await visit('/compare');
  const blocked = 'Unavailable: ' + shorts.name.en;
  const future = 'Unavailable: ' + upcoming.name.en;
  expect(button(blocked)).toBeDisabled();
  expect(button(future)).toBeDisabled();
  expect(screen.getByText('Sold out')).toBeInTheDocument();
  supply.mockResolvedValueOnce(
    inventory([
      { sku: shorts.variants[0].sku, available: 1, price: 13.75 },
      { sku: upcoming.variants[0].sku, available: 9, price: 30 },
    ]),
  );
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(button(future)).toBeDisabled();
  expect(button('Choose options: ' + shorts.name.en)).toBeEnabled();
  expect(screen.getByText('13.75')).toBeInTheDocument();
  supply.mockResolvedValueOnce(
    inventory([{ sku: shorts.variants[0].sku, available: 0, price: 13.75 }]),
  );
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(button(blocked)).toBeDisabled();
  expect(session.addItem).not.toHaveBeenCalled();
});

it('removes the last Arabic comparison by keyboard-accessible controls and returns focus to the heading', async () => {
  store([other.id]);
  await visit('/compare', 'ar');
  click('مسح الكل');
  expect(screen.getByRole('dialog').closest('[dir]')).toHaveAttribute('dir', 'rtl');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(button('مسح الكل')).toHaveFocus();
  click('إزالة ' + other.name.ar + ' من المقارنة');
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  expect(screen.getByRole('link', { name: 'تصفح المتجر' })).toHaveAttribute('href', '/shop');
  expect(JSON.parse(localStorage.getItem(compareKey))).toEqual([]);
});

it('restores filter and sort history on unchanged apply, backdrop dismissal and close', async () => {
  await visit(path + '?instock=1&filter=best&min=15&sort=price-asc');
  const original = router.state.location.search;
  click(/Filters/, pills());
  expect(dialog().getByText(/∞/)).toBeInTheDocument();
  click('0 results', dialog());
  expect(screen.queryByRole('dialog')).toBeNull();
  for (const label of [/Filters/, 'Sort by']) {
    const opener = button(label, pills());
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('dialog').querySelector('.filters-drawer-backdrop'));
    expect(opener).toHaveFocus();
    expect(router.state.location.search).toBe(original);
  }
  click('Sort by', pills());
  click('Close', dialog());
  expect(router.state.location.search).toBe(original);
  const filters = sidebar();
  fireEvent.click(filters.getByLabelText('Best sellers'));
  expect(params().has('filter')).toBe(false);
  expect(gallery()).toHaveLength(2);
  fireEvent.click(filters.getByLabelText('New arrivals'));
  expect(params().get('new')).toBe('1');
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'featured' } });
  expect(params().has('sort')).toBe(false);
});

it('adds the exact single variant from comparison with its central price and stock', async () => {
  // Current catalog products all require selection. Exercise the supported
  // one-option path with a temporary fixture, leaving the real catalog intact.
  const variant = { sku: 'TEST-ONLY-BL-M', size: 'M', color: 'black', stock: 0 };
  const single = {
    ...tee,
    id: 'fixture-only',
    slug: 'fixture-only',
    colors: tee.colors.filter((c) => c.key === 'black'),
    sizes: ['M'],
    variants: [variant],
  };
  products.push(single);
  try {
    supply.mockResolvedValueOnce(inventory([{ sku: variant.sku, available: 4, price: 12.75 }]));
    store([single.id]);
    await visit('/compare');
    click('Add to bag: ' + single.name.en);
    expect(session.addItem).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id: single.id,
        sku: variant.sku,
        color: 'black',
        size: 'M',
        price: 12.75,
        maxStock: 4,
        quantity: 1,
        href: '/products/fixture-only?color=black&size=M',
      }),
    );
    expect(router.state.location.pathname).toBe('/compare');
  } finally {
    products.splice(products.indexOf(single), 1);
  }
});

it('recovers an empty unfiltered catalog when inventory arrives and the customer reopens the shop', async () => {
  const saved = products.splice(0);
  try {
    await visit('/shop');
    expect(screen.getByText(translations.en.shop.empty)).toBeInTheDocument();
    expect(gallery()).toHaveLength(0);
  } finally {
    products.push(...saved);
  }
  click(
    translations.en.nav.shop,
    within(screen.getByText(translations.en.shop.empty).parentElement),
  );
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(router.state.location.pathname).toBe('/shop');
  expect(screen.queryByText(translations.en.shop.empty)).toBeNull();
  expect(links()).toContain('/products/' + tee.slug + '?color=white');
});

it('shows a small collection in full and keeps its preview sample through filters and Back', async () => {
  await visit('/shop');
  const first = links();
  expect(first.length).toBeGreaterThan(12);
  expect(screen.queryByRole('button', { name: 'Load More' })).toBeNull();
  click(/Filters/, pills());
  expect(links()).toEqual(first);
  click('Close', dialog());
  const expanded = links();
  expect(expanded).toEqual(first);
  expect(new Set(expanded).size).toBe(expanded.length);
  const positions = expanded.flatMap((href, index) =>
    products.some((p) => p.comingSoon && href.startsWith('/products/' + p.slug + '?'))
      ? [index]
      : [],
  );
  expect(positions).toHaveLength(2);
  expect(positions[0]).toBeGreaterThanOrEqual(6);
  expect(positions[1] - positions[0]).toBeGreaterThanOrEqual(7);
  // A different price on a second colour must never create a second model card.
  for (const p of products.filter((item) => !item.comingSoon)) {
    expect(expanded.filter((link) => link.startsWith('/products/' + p.slug + '?'))).toHaveLength(1);
  }
  expect(router.state.location.search).toBe('');
  await act(async () => {
    await router.navigate(expanded.at(-1));
    await router.navigate(-1);
  });
  expect(links()).toEqual(expanded);
});

it('loads 36 at a time, attaches a short last row and retains the full selection on Back', async () => {
  const saved = products.splice(0);
  try {
    for (let i = 0; i < 79; i++) {
      products.push({ ...tee, id: 'long-' + i, slug: 'long-' + i });
    }
    await visit('/shop');
    const first = links();
    expect(first).toHaveLength(36);
    click('Load More');
    const expanded = links();
    expect(expanded.slice(0, first.length)).toEqual(first);
    expect(new Set(expanded).size).toBe(79);
    expect(screen.queryByRole('button', { name: 'Load More' })).toBeNull();
    await act(async () => {
      await router.navigate(expanded.at(-1));
      await router.navigate(-1);
    });
    expect(links()).toEqual(expanded);
  } finally {
    products.splice(0, products.length, ...saved);
  }
});

it('updates the quote and link on the same card when the shopper switches colours', async () => {
  await visit(path + '?instock=1');
  const item = gallery().find((el) => el.textContent.includes(tee.name.en));
  for (const [color, price] of [
    ['White', '18'],
    ['Black', '28.5'],
  ]) {
    click(color, within(item));
    expect(item.querySelector('.price-now').textContent).toBe(price);
    expect(item.querySelector('[data-catalog-link=name]')).toHaveAttribute(
      'href',
      '/products/' + tee.slug + '?color=' + color.toLowerCase(),
    );
    expect(gallery()).toHaveLength(2);
  }
});
