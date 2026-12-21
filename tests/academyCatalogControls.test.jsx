import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/config';
import { LanguageProvider } from '../src/context/LanguageContext';
import { CookieProvider } from '../src/context/CookieContext';
import { CompareProvider } from '../src/context/CompareContext';
import { CartProvider } from '../src/context/CartContext';
import {
  categories,
  findSubcategoryAnywhere,
  getCategory,
  getSubcategory,
} from '../src/data/categories';
import {
  countries,
  getAddressRequirements,
  getCountryName,
  getLocalizedCountries,
  isCashEligibleCountry,
  normalizeCountrySearch,
} from '../src/data/countries';
import {
  bestSellers,
  featuredProducts,
  getCartColorName,
  getProductById,
  isLowStock,
  newArrivals,
  products,
  productsByCategory,
  productsBySubcategory,
  relatedProducts,
} from '../src/data/products';
import { sizeGuides } from '../src/data/sizeGuide';
import { translations } from '../src/data/translations';
import { ColorSelector, SizeSelector } from '../src/components/shop/VariantSelector';
import CategoryCard from '../src/components/shop/CategoryCard';
import ShopPage from '../src/pages/ShopPage';
import SizeGuidePage from '../src/pages/SizeGuidePage';
import FavoritesPage from '../src/pages/FavoritesPage';
import ProductPage from '../src/pages/ProductPage';

const account = vi.hoisted(() => ({ user: { id: 'member' }, data: null }));
vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({ user: account.user, sessionConfirmed: true, loading: false }),
}));
vi.mock('../src/context/UserDataContext', () => ({ useUserData: () => account.data }));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({
    currency: 'USD',
    format: String,
    usdToLydRate: 9,
    convert: (value) => value,
  }),
}));

const tee = products.find((item) => item.sku === 'LHA-TEE-WIN');
const path = '/products/' + tee.slug;
const stock = [
  { sku: 'LHA-TEE-WIN-BL-M', price: 16.25, available: 2 },
  { sku: 'LHA-TEE-WIN-BL-XL', price: 19, available: 1 },
];
const flight = {
  publicId: 'LHA-ONLINE-OT10',
  currency: 'USD',
  price: 37,
  tiers: { monthly: 37, annual: 274 },
};
const request = vi.fn();
let router;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  account.data = {
    status: 'ready',
    wishlist: [],
    recentlyViewed: [],
    retrySync: vi.fn(),
    recordViewed: vi.fn(),
  };
  vi.stubGlobal(
    'fetch',
    request.mockReset().mockImplementation(async (url) => {
      if (url === '/api/center-vision-inventory')
        return Response.json({ authority: 'center-vision', variants: stock });
      if (url === '/api/commerce-settings?view=training-offers')
        return Response.json({ offers: [flight] });
      throw Error('Unexpected request');
    }),
  );
});

afterEach(() => {
  cleanup();
  router?.dispose();
  router = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

async function visit(url, lang = 'en') {
  const category = getCategory('clothing');
  localStorage.setItem(STORAGE_KEYS.language, lang);
  router = createMemoryRouter(
    [
      {
        path: '/categories',
        element: (
          <CategoryCard
            to="/shop/clothing/t-shirts?instock=1&size=M&color=black&source=category"
            name={category.name}
            image={category.image}
          />
        ),
      },
      { path: '/shop/:category?/:subcategory?', element: <ShopPage /> },
      { path: '/size-guide', element: <SizeGuidePage /> },
      { path: '/favorites', element: <FavoritesPage /> },
      { path: '/products/:slug', element: <ProductPage /> },
    ],
    { initialEntries: [url] },
  );
  await act(async () => {
    render(
      <HelmetProvider>
        <LanguageProvider>
          <CookieProvider>
            <CompareProvider>
              <CartProvider>
                <RouterProvider router={router} />
              </CartProvider>
            </CompareProvider>
          </CookieProvider>
        </LanguageProvider>
      </HelmetProvider>,
    );
  });
}
const params = () => new URLSearchParams(router.state.location.search);
const sidebar = () => within(screen.getByRole('complementary'));

it('navigates through a localized category card and scopes desktop reset actions to the selected filters', async () => {
  await visit('/categories', 'ar');
  const t = translations.ar;
  const card = screen.getByRole('link');
  expect(within(card).getByRole('img', { name: 'الملابس' })).toHaveAttribute('loading', 'lazy');
  await act(async () => {
    fireEvent.click(card);
  });
  expect(router.state.location.pathname).toBe('/shop/clothing/t-shirts');
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(sidebar().getByRole('button', { name: 'M' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(sidebar().getByRole('button', { name: 'M' }));
  expect(params().has('size')).toBe(false);
  expect(params().get('color')).toBe('black');
  fireEvent.click(sidebar().getByRole('button', { name: 'M' }));
  expect(params().get('size')).toBe('M');
  const choose = (group, name) =>
    fireEvent.click(
      within(sidebar().getByRole('group', { name: group })).getByRole('radio', { name }),
    );
  choose(t.shop.subcategory, t.common.all);
  expect(router.state.location.pathname).toBe('/shop/clothing');
  expect(params().get('size')).toBe('M');
  choose(t.shop.category, getCategory('accessories').name.ar);
  expect(router.state.location.pathname).toBe('/shop/accessories');
  expect(sidebar().queryByRole('group', { name: t.shop.sizeFilter })).toBeNull();
  choose(t.shop.category, t.common.all);
  expect(router.state.location.pathname).toBe('/shop');
  expect(Object.fromEntries(params())).toEqual({
    instock: '1',
    size: 'M',
    color: 'black',
    source: 'category',
  });
  fireEvent.click(sidebar().getByRole('button', { name: t.common.clearAll }));
  expect(Object.fromEntries(params())).toEqual({ source: 'category' });
  expect(sidebar().getByRole('button', { name: 'M' })).toHaveAttribute('aria-pressed', 'false');
});

it('preserves physical catalog ownership and directional category lookup across overlapping subcategories', () => {
  expect(findSubcategoryAnywhere('bags')).toMatchObject({ category: 'accessories', slug: 'bags' });
  expect(findSubcategoryAnywhere('unknown')).toBeUndefined();
  expect(getSubcategory('clothing', 'socks')).toBeDefined();
  expect(getSubcategory('accessories', 'socks')).toBeDefined();
  const grouped = categories.flatMap(({ slug }) => productsByCategory(slug));
  expect(grouped.map((p) => p.id).sort()).toEqual(products.map((p) => p.id).sort());
  for (const item of products) {
    expect(productsBySubcategory(item.category, item.subcategory)).toContain(item);
    expect(getProductById(item.id)).toBe(item);
  }
  expect(productsBySubcategory('accessories', 't-shirts')).toEqual([]);
  expect(productsBySubcategory('clothing', 't-shirts')).toContain(tee);
  expect(productsByCategory('retired')).toEqual([]);
});

it('keeps featured, best-seller and new-arrival membership separate and checks the low stock boundary', () => {
  for (const [selector, flag] of [
    [featuredProducts, 'featured'],
    [bestSellers, 'bestSeller'],
    [newArrivals, 'newArrival'],
  ]) {
    const group = selector();
    expect(new Set(group).size).toBe(group.length);
    for (const item of products) expect(group.includes(item)).toBe(Boolean(item[flag]));
  }
  const limit = tee.lowStockThreshold;
  expect(isLowStock({ ...tee, availability: 'in-stock', stock: limit })).toBe(true);
  expect(isLowStock({ ...tee, availability: 'in-stock', stock: limit + 1 })).toBe(false);
  expect(isLowStock({ ...tee, availability: 'sold-out', stock: 0 })).toBe(false);
});

it('keeps Libya the sole eligible cash destination across localized country lists and unavailable region names', () => {
  for (const lang of ['ar', 'en']) {
    const entries = getLocalizedCountries(lang);
    expect(entries.map((item) => item.code).sort()).toEqual(
      countries.map((item) => item.code).sort(),
    );
    expect(
      entries
        .filter((item) => isCashEligibleCountry(item.code.toLowerCase()))
        .map((item) => item.code),
    ).toEqual(['LY']);
    expect(entries.filter((item) => item.cashEligible).map((item) => item.code)).toEqual(['LY']);
  }
  expect(getAddressRequirements('ly')).toMatchObject({
    regionRequired: false,
    postalCodeRequired: false,
  });
  expect(getAddressRequirements('US')).toMatchObject({
    regionRequired: true,
    postalCodeRequired: true,
  });
  expect(getAddressRequirements('LBA')).toBeNull();
  expect(isCashEligibleCountry('')).toBe(false);
  expect(getCountryName(null, 'ar')).toBe('');
  expect(getCountryName('LY', 'ar')).toBe('ليبيا');
  expect(normalizeCountrySearch(null)).toBe('');
  expect(normalizeCountrySearch(' إِمَارَات ')).toBe(normalizeCountrySearch('امارات'));
  vi.stubGlobal('Intl', Object.create(Intl, { DisplayNames: { value: undefined } }));
  expect(getCountryName('ly', 'ar')).toBe('LY');
  expect(getCountryName('gb', 'en')).toBe('GB');
});

it('keeps the chosen unit usable when storage denies access and restores guide selection with browser history', async () => {
  const get = Storage.prototype.getItem;
  const set = Storage.prototype.setItem;
  const key = 'lha-size-guide-unit';
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (k) {
    if (this === sessionStorage && k === key) throw Error('private storage');
    return get.call(this, k);
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (k, v) {
    if (this === sessionStorage && k === key) throw Error('private storage');
    return set.call(this, k, v);
  });
  await visit('/size-guide?guide=obsolete&source=details');
  const picker = screen.getByRole('combobox', { name: 'Garment type' });
  expect(picker).toHaveValue('t-shirts');
  expect(screen.getByLabelText('cm')).toBeChecked();
  fireEvent.click(screen.getByLabelText('inches'));
  expect(screen.getByLabelText('inches')).toBeChecked();
  expect(screen.getByText('40.9')).toBeInTheDocument();
  fireEvent.change(picker, { target: { value: 'shorts' } });
  expect(screen.getByRole('table', { name: 'Shorts' })).toBeInTheDocument();
  expect(Object.fromEntries(params())).toEqual({ guide: 'shorts', source: 'details' });
  fireEvent.change(picker, { target: { value: 'all' } });
  expect(screen.getAllByRole('table')).toHaveLength(sizeGuides.length);
  expect(screen.getByLabelText('inches')).toBeChecked();
  await act(async () => {
    await router.navigate(-1);
  });
  expect(picker).toHaveValue('shorts');
  expect(screen.getAllByRole('table')).toHaveLength(1);
});

it('retains scoped selections and exact quotes in offline favorites without showing unknown entries', async () => {
  account.data.status = 'offline';
  account.data.wishlist = ['retired-item', tee.id, 'ot10'];
  localStorage.setItem(
    'lha.catalog.favorites.' + tee.id + ':user:member',
    JSON.stringify({ color: 'black', size: 'M' }),
  );
  localStorage.setItem(
    'lha.catalog.favorites.' + tee.id + ':guest',
    JSON.stringify({ color: 'white', size: 'L' }),
  );
  localStorage.setItem('lha.training-plan.ot10:user:member', JSON.stringify('annual'));
  await visit('/favorites');
  expect(screen.getByText('Favorites are available offline')).toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(screen.getByRole('link', { name: tee.name.en })).toHaveAttribute(
    'href',
    path + '?color=black&size=M',
  );
  expect(screen.getByText('16.25')).toBeInTheDocument();
  const program = document.querySelector('[data-training="vert-code-elite"]');
  await waitFor(() =>
    expect(program.querySelector('[data-catalog-link=annual]')).toHaveTextContent('274'),
  );
  expect(program.querySelector('[data-catalog-link=name]')).toHaveAttribute(
    'href',
    '/online-training/vert-code-elite?plan=annual',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(account.data.retrySync).toHaveBeenCalledOnce();
  expect(screen.getAllByRole('article')).toHaveLength(2);
});

it.each([
  ['syncing', 'Loading saved items…'],
  ['error', 'No local favorites are available'],
  ['ready', 'No saved items yet'],
])('distinguishes %s favorites from an empty synchronized list', async (status, title) => {
  account.data.status = status;
  await visit('/favorites');
  expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
  if (status === 'error') {
    expect(screen.getByText('Favorites sync is temporarily unavailable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(account.data.retrySync).toHaveBeenCalledOnce();
  } else expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  if (status === 'ready')
    expect(screen.getByRole('link', { name: 'Browse shop' })).toHaveAttribute('href', '/shop');
});

it('restores a recent selection, skips disabled sizes by keyboard and honors comparison capacity', async () => {
  const recent = products.find((item) => item.sku === 'LHA-TEE-TROOPS');
  account.data.recentlyViewed = [tee.id, 'retired-item', recent.id];
  localStorage.setItem(
    'lha.catalog.recent.' + recent.id + ':user:member',
    JSON.stringify({ color: 'grey' }),
  );
  localStorage.setItem(
    STORAGE_KEYS.compare + ':user:member',
    JSON.stringify(products.slice(1, 5).map((item) => item.id)),
  );
  await visit(path + '?color=white&size=L');
  const details = within(document.querySelector('.product-info'));
  expect(details.getByRole('button', { name: 'Comparison is full' })).toBeDisabled();
  const sizes = details.getByRole('radiogroup', { name: 'Select size' });
  expect(
    within(sizes)
      .getAllByRole('radio')
      .every((option) => option.disabled),
  ).toBe(true);
  sizes.focus();
  fireEvent.keyDown(sizes, { key: 'ArrowRight' });
  expect(sizes).toHaveFocus();
  expect(params().get('size')).toBe('L');
  expect(details.getByRole('button', { name: translations.en.badge.soldOut })).toBeDisabled();
  fireEvent.click(details.getByRole('radio', { name: 'Black' }));
  expect(params().has('size')).toBe(false);
  const medium = details.getByRole('radio', { name: 'M' });
  fireEvent.keyDown(medium, { key: 'End' });
  expect(details.getByRole('radio', { name: 'XL' })).toBeChecked();
  fireEvent.keyDown(details.getByRole('radio', { name: 'XL' }), { key: 'ArrowUp' });
  expect(medium).toHaveFocus();
  expect(params().get('size')).toBe('M');
  fireEvent.keyDown(medium, { key: 'Tab' });
  expect(medium).toBeChecked();
  fireEvent.click(details.getByRole('button', { name: 'Increase quantity' }));
  const selection = router.state.location.key;
  fireEvent.click(details.getByRole('radio', { name: 'Black' }));
  fireEvent.click(medium);
  expect(router.state.location.key).toBe(selection);
  expect(details.getByRole('button', { name: 'Increase quantity' })).toBeDisabled();
  expect(details.getByRole('button', { name: 'Decrease quantity' })).toBeEnabled();
  expect(account.data.recordViewed).toHaveBeenCalledWith(tee.id);
  const recentGroup = screen.getByRole('heading', { name: 'Recently Viewed' }).closest('section');
  expect(within(recentGroup).getAllByRole('article')).toHaveLength(1);
  expect(within(recentGroup).getByRole('link', { name: recent.name.en })).toHaveAttribute(
    'href',
    '/products/' + recent.slug + '?color=grey',
  );
});

it('omits unconfigured or one-size selectors and gives the first unselected color keyboard focus in RTL', () => {
  const change = vi.fn();
  const selector = (colors, sizes) => (
    <LanguageProvider>
      <ColorSelector colors={colors} onChange={change} />
      <SizeSelector sizes={sizes} onChange={change} />
    </LanguageProvider>
  );
  localStorage.setItem(STORAGE_KEYS.language, 'ar');
  const { rerender } = render(selector());
  expect(screen.queryByRole('radio')).toBeNull();
  rerender(selector(tee.colors, ['OS']));
  const groups = screen.getAllByRole('radiogroup');
  expect(groups).toHaveLength(1);
  groups[0].style.direction = 'rtl';
  const options = within(groups[0]).getAllByRole('radio');
  expect(options).toHaveLength(tee.colors.length);
  expect(options.filter((option) => option.tabIndex === 0)).toEqual([options[0]]);
  expect(options[0]).not.toBeChecked();
  fireEvent.keyDown(options[0], { key: 'ArrowLeft' });
  expect(options[1]).toHaveFocus();
  expect(change).toHaveBeenCalledWith(tee.colors[1].key);
});

it('defers public price and stock on an offline deep link until a fresh central quote returns', async () => {
  const schema = () =>
    [...document.head.querySelectorAll('script[type="application/ld+json"]')]
      .map((tag) => JSON.parse(tag.textContent))
      .find((s) => s['@type'] === 'Product');
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await visit(path + '?color=black&size=M');
  expect(schema()).toBeDefined();
  expect(schema()).not.toHaveProperty('offers');
  expect(request).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(schema()).toMatchObject({
    sku: stock[0].sku,
    offers: { price: stock[0].price, priceCurrency: 'USD' },
  });
  expect(params().get('size')).toBe('M');
});

it('resolves old bag color labels and keeps retired recommendations out of live suggestions', () => {
  const archived = {
    id: 'retired-item',
    slug: 'retired-slug',
    color: 'black',
    colorName: 'Archived black',
  };
  expect(getCartColorName({ ...archived, id: tee.id })).toEqual({ en: 'Black', ar: 'أسود' });
  expect(getCartColorName(archived)).toBe('Archived black');
  expect(getCartColorName({ color: 'grey' })).toEqual({ en: 'Grey', ar: 'رمادي' });
  expect(getCartColorName({ color: 'ocean-blue' })).toBe('ocean-blue');
  expect(getCartColorName({ colorName: 'Navy' })).toBe('Navy');
  expect(getCartColorName({})).toBe('');
  expect(relatedProducts(archived)).toEqual([]);
  expect(relatedProducts({ related: [archived.id, products[0].id, products[1].id] }, 1)).toEqual([
    products[0],
  ]);
});

it('restores inches from the same tab and persists a switch back to metric units', async () => {
  sessionStorage.setItem('lha-size-guide-unit', 'in');
  await visit('/size-guide');
  expect(screen.getByLabelText('inches')).toBeChecked();
  expect(screen.getByText('40.9')).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('cm'));
  expect(screen.getByLabelText('cm')).toBeChecked();
  expect(screen.queryByText('40.9')).toBeNull();
  expect(sessionStorage.getItem('lha-size-guide-unit')).toBe('cm');
});

it('rechecks an expired inventory snapshot on a click before a suspended timer can run', async () => {
  await visit(path + '?color=black&size=M');
  const add = document.querySelector('.product-info .add-btn');
  expect(add).toBeEnabled();
  const previous = localStorage.getItem(STORAGE_KEYS.cart);
  // A suspended phone can advance wall time without running expiry timers.
  const resumed = Date.now() + 136_000;
  vi.spyOn(Date, 'now').mockReturnValue(resumed);
  fireEvent.click(add);
  expect(localStorage.getItem(STORAGE_KEYS.cart)).toBe(previous);
  expect(document.querySelector('.product-info .add-btn')).toBeDisabled();
  expect(router.state.location.pathname).toBe(path);
  expect(request.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
});
