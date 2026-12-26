import * as catalog from '../src/data/products';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SITE, STORAGE_KEYS } from '../src/config';
import { LanguageProvider } from '../src/context/LanguageContext';
import { CookieProvider } from '../src/context/CookieContext';
import { CartProvider, useCart } from '../src/context/CartContext';
import { CompareProvider } from '../src/context/CompareContext';
import { UserDataProvider } from '../src/context/UserDataContext';
import { products } from '../src/data/products';
import { translations } from '../src/data/translations';
import ProductPage from '../src/pages/ProductPage';
import MediaLightbox from '../src/components/media/MediaLightbox';
import ProductCard from '../src/components/shop/ProductCard';
import CartLine from '../src/components/cart/CartLine';

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({ user: null, loading: false, sessionConfirmed: true }),
}));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({
    currency: 'USD',
    countryCode: 'LY',
    format: String,
    convert: (value) => value,
  }),
}));

const tee = products.find((p) => p.sku === 'LHA-TEE-WIN');
const route = '/products/' + tee.slug;
const offers = [
  { sku: 'LHA-TEE-WIN-BL-M', available: 3, price: 19.25 },
  { sku: 'LHA-TEE-WIN-BL-XL', available: 1, price: 20.5 },
  { sku: 'LHA-TEE-WIN-WH-M', available: 2, price: 24 },
];
const inventory = (variants = offers) => Response.json({ authority: 'center-vision', variants });
const request = vi.fn();
const cartKey = STORAGE_KEYS.cart + ':guest';
const cart = () => JSON.parse(localStorage.getItem(cartKey) || '[]');
const button = (name, scope = screen) => scope.getByRole('button', { name });
const click = (name, scope = screen) => fireEvent.click(button(name, scope));
const info = () => within(document.querySelector('.product-info'));
const gallery = () => within(document.querySelector('.product-gallery'));
const radio = (name) => info().getByRole('radio', { name });
const dialog = () => within(screen.getByRole('dialog'));
const params = () => new URLSearchParams(router.state.location.search);
const schema = () =>
  [...document.head.querySelectorAll('script[type="application/ld+json"]')]
    .map((tag) => JSON.parse(tag.textContent))
    .find((s) => s['@type'] === 'Product');
let router;
async function visit(url, { lang = 'en', fixture = null } = {}) {
  localStorage.setItem(STORAGE_KEYS.language, lang);
  router = createMemoryRouter(
    [
      { path: '/products/:slug', element: <ProductPage /> },
      { path: '/fixture', element: fixture },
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
                <UserDataProvider>
                  <RouterProvider router={router} />
                </UserDataProvider>
              </CartProvider>
            </CompareProvider>
          </CookieProvider>
        </LanguageProvider>
      </HelmetProvider>,
    );
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal(
    'fetch',
    request.mockReset().mockImplementation(async (url) => {
      if (url !== '/api/center-vision-inventory') throw Error('unexpected request');
      return inventory();
    }),
  );
});
afterEach(() => {
  cleanup();
  router?.dispose();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('requires a stocked size, skips disabled options on the keyboard, and writes one quoted SKU on rapid add', async () => {
  await visit(route + '?color=black&size=L');
  expect(radio('L unavailable')).toBeDisabled();
  click('Select a size', info());
  expect(info().getByRole('alert')).toHaveTextContent(translations.en.product.chooseSize);
  expect(radio('M')).toHaveFocus();
  expect(cart()).toEqual([]);
  fireEvent.keyDown(radio('M'), { key: 'ArrowRight' });
  expect(radio('XL')).toHaveFocus();
  expect(radio('XL')).toBeChecked();
  expect(params().get('size')).toBe('XL');
  expect(info().queryByRole('alert')).toBeNull();
  expect(button('Increase quantity', info())).toBeDisabled();
  fireEvent.keyDown(radio('XL'), { key: 'Home' });
  expect(radio('M')).toBeChecked();
  click('Increase quantity', info());
  click('Increase quantity', info());
  expect(button('Increase quantity', info())).toBeDisabled();
  click('Decrease quantity', info());
  const add = button('Add to bag', info());
  fireEvent.click(add);
  expect(add).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(add);
  await waitFor(() => expect(add).toBeEnabled());
  expect(cart()).toEqual([
    expect.objectContaining({
      sku: offers[0].sku,
      id: tee.id,
      price: 19.25,
      quantity: 2,
      maxStock: 3,
      size: 'M',
      color: 'black',
      href: route + '?color=black&size=M',
    }),
  ]);
});

it.each(['en', 'ar'])(
  'keeps sold-out colours previewable and limits low-stock notices to the selected size in %s',
  async (lang) => {
    const t = translations[lang];
    request.mockResolvedValueOnce(inventory([offers[0], { ...offers[1], available: 12 }]));
    await visit(route + '?color=black&size=M', { lang });
    const white = radio(tee.colors.find((c) => c.key === 'white').name[lang]);
    expect(white).toBeEnabled();
    expect(white).toHaveAccessibleDescription(t.badge.soldOut);
    expect(info().getByRole('status')).toHaveTextContent(t.product.lowStock);
    fireEvent.click(radio('XL'));
    expect(info().queryByText(t.product.lowStock)).toBeNull();
    fireEvent.click(white);
    expect(white).toBeChecked();
    expect(gallery().queryByText(t.badge.new)).toBeNull();
    expect(info().queryByRole('group', { name: t.a11y.quantity })).toBeNull();
    expect(button(t.badge.soldOut, info())).toBeDisabled();
    fireEvent.click(radio(tee.colors.find((c) => c.key === 'black').name[lang]));
    fireEvent.click(radio('M'));
    expect(info().getByRole('group', { name: t.a11y.quantity })).toBeVisible();
    expect(cart()).toEqual([]);
  },
);

it('keeps only available sizes after swatch changes and withdraws public offers until reconnection', async () => {
  await visit(route + '?color=black&size=M&src=campaign');
  expect(schema()).toMatchObject({
    sku: offers[0].sku,
    offers: { price: 19.25, priceCurrency: 'USD' },
  });
  click('Increase quantity', info());
  fireEvent.click(radio('White'));
  expect(radio('M')).toBeChecked();
  expect(button('Decrease quantity', info())).toBeDisabled();
  expect(schema()).toMatchObject({
    sku: offers[2].sku,
    offers: {
      price: 24,
      url: SITE.domain + route + '?color=white&size=M',
      availability: 'https://schema.org/InStock',
    },
  });
  fireEvent.click(radio('Black'));
  fireEvent.click(radio('XL'));
  fireEvent.click(radio('White'));
  expect(params().has('size')).toBe(false);
  expect(params().get('src')).toBe('campaign');
  expect(button('Select a size', info())).toBeEnabled();
  fireEvent.click(radio('M'));
  fireEvent(window, new Event('offline'));
  expect(schema()).not.toHaveProperty('offers');
  const reply = Promise.withResolvers();
  request.mockReturnValueOnce(reply.promise);
  fireEvent(window, new Event('online'));
  expect(schema()).not.toHaveProperty('offers');
  await act(async () => reply.resolve(inventory([{ ...offers[2], price: 27.5 }])));
  expect(schema()).toMatchObject({ sku: offers[2].sku, offers: { price: 27.5 } });
  expect(document.querySelector('.product-price-row .price-now')).toHaveTextContent('27.5');
});

it('clamps a selected quantity to the refreshed ceiling and disables checkout on depletion', async () => {
  await visit(route + '?size=M');
  click('Increase quantity', info());
  click('Increase quantity', info());
  request.mockResolvedValueOnce(inventory([{ ...offers[0], available: 1 }]));
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(button('Decrease quantity', info())).toBeDisabled();
  expect(button('Increase quantity', info())).toBeDisabled();
  request.mockResolvedValueOnce(inventory([{ ...offers[0], available: 0 }]));
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(button(translations.en.badge.soldOut, info())).toBeDisabled();
  expect(
    info().getByRole('link', { name: translations.en.common.continueShopping }),
  ).toHaveAttribute('href', '/shop');
  // An invalidated selection no longer has an exact public quote. Once the
  // fallback SKU is itself quoted, it may only be advertised as out of stock.
  expect(schema()).not.toHaveProperty('offers');
  const fallback = tee.variants[0];
  request.mockResolvedValueOnce(inventory([{ sku: fallback.sku, price: 19.5, available: 0 }]));
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(schema()).toMatchObject({
    sku: fallback.sku,
    offers: { price: 19.5, availability: 'https://schema.org/OutOfStock' },
  });
  expect(cart()).toEqual([]);
});

it('uses the selected size for the measurement guide, converts units and restores trigger focus', async () => {
  await visit(route + '?size=M');
  const opener = button('Size Guide', info());
  fireEvent.click(opener);
  const row = () => dialog().getByRole('rowheader', { name: 'M' }).closest('tr');
  expect(row()).toHaveAttribute('aria-current', 'true');
  expect(within(row()).getByText('104')).toBeInTheDocument();
  fireEvent.click(dialog().getByLabelText('inches'));
  expect(within(row()).getByText('40.9')).toBeInTheDocument();
  expect(sessionStorage.getItem('lha-size-guide-unit')).toBe('in');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(opener).toHaveFocus();
  fireEvent.click(opener);
  expect(dialog().getByLabelText('inches')).toBeChecked();
  click('Close', dialog());
  click('Features', info());
  expect(info().getByRole('region', { name: 'Features' })).toHaveTextContent(tee.features.en[0]);
  click('Features', info());
  expect(button('Features', info())).toHaveAttribute('aria-expanded', 'false');
});

it('saves choices for each list and shares only canonical product selections', async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { onLine: true, clipboard: { writeText } });
  await visit(route + '?color=white&size=M&email=private@example.invalid#private');
  click('Save to favorites', info());
  click('Compare product', info());
  for (const list of ['favorites', 'compare', 'recent']) {
    expect(
      JSON.parse(localStorage.getItem('lha.catalog.' + list + '.' + tee.id + ':guest')),
    ).toEqual({ color: 'white', size: 'M' });
  }
  expect(button('Remove from favorites', info())).toHaveAttribute('aria-pressed', 'true');
  expect(button('Remove from compare', info())).toHaveAttribute('aria-pressed', 'true');
  click('Remove from favorites', info());
  click('Remove from compare', info());
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.compare + ':guest'))).toEqual([]);
  click('Share this product', info());
  await act(async () => {
    click('Copy Link', dialog());
  });
  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    location.origin + route + '?color=white&size=M',
  );
  expect(dialog().getByRole('status')).toHaveTextContent(translations.en.common.copied);
});

it('keeps full-screen gallery, thumbnails and the selected purchase color independent', async () => {
  await visit(route + '?color=black&size=M');
  const view = button('View full screen', gallery());
  click('Previous image', gallery());
  expect(gallery().getByText('White')).toBeInTheDocument();
  click('Next image', gallery());
  expect(gallery().queryByText('White')).toBeNull();
  fireEvent.click(document.querySelectorAll('.gallery-thumb')[1]);
  fireEvent.click(view);
  expect(dialog().getByRole('img')).toHaveAttribute('src', tee.colors[1].image);
  expect(button('Close', dialog())).toHaveFocus();
  click('Next image', dialog());
  expect(dialog().getByRole('img')).toHaveAttribute('src', tee.colors[0].image);
  click('Previous image', dialog());
  click('Close', dialog());
  expect(view).toHaveFocus();
  expect(document.querySelectorAll('.gallery-thumb')[1]).toHaveAttribute('aria-pressed', 'true');
  expect(radio('Black')).toBeChecked();
  expect(schema().sku).toBe(offers[0].sku);
});

it('keeps upcoming products unpurchasable and unavailable slugs out of product metadata', async () => {
  const future = products.find((p) => p.sku === 'LHA-BAG-ELITE');
  await visit('/products/' + future.slug);
  expect(button('Coming soon', info())).toBeDisabled();
  expect(info().queryByRole('group', { name: translations.en.a11y.quantity })).toBeNull();
  expect(schema()).not.toHaveProperty('offers');
  await act(async () => {
    await router.navigate('/products/not-a-product');
  });
  expect(
    screen.getByRole('heading', { name: translations.en.errors.notFoundTitle }),
  ).toBeInTheDocument();
  expect(schema()).toBeUndefined();
  expect(cart()).toEqual([]);
});

const frame = (x, y = 50) => ({ clientX: x, clientY: y });
it.each([
  ['en', 'ltr', 1, 2],
  ['ar', 'rtl', 2, 1],
])(
  'honors %s directional keys and distinct swipe, scroll and multi-touch gestures',
  async (lang, dir, forward, backward) => {
    const items = ['/one.jpg', '/two.jpg', '/three.jpg'];
    const changed = vi.fn();
    await visit('/fixture', {
      lang,
      fixture: (
        <MediaLightbox
          open
          items={items}
          triggerRef={{ current: null }}
          onClose={vi.fn()}
          onIndexChange={changed}
        />
      ),
    });
    const viewer = screen.getByRole('dialog');
    const image = dialog().getByRole('img');
    const stage = viewer.querySelector('.lightbox-stage');
    expect(viewer).toHaveAttribute('dir', dir);
    fireEvent.keyDown(viewer, { key: 'Home' });
    expect(changed).not.toHaveBeenCalled();
    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(image).toHaveAttribute('src', items[forward]);
    fireEvent.keyDown(viewer, { key: 'ArrowLeft' });
    expect(image).toHaveAttribute('src', items[0]);
    const start = () => fireEvent.touchStart(stage, { touches: [frame(100)] });
    const end = (point) => fireEvent.touchEnd(stage, { touches: [], changedTouches: [point] });
    start();
    expect(fireEvent.touchMove(stage, { cancelable: true, touches: [frame(20, 145)] })).toBe(true);
    end(frame(20, 145));
    start();
    end(frame(51));
    start();
    fireEvent.touchCancel(stage);
    end(frame(0));
    fireEvent.touchStart(stage, { touches: [frame(100), frame(150)] });
    end(frame(0));
    expect(changed).toHaveBeenCalledTimes(2);
    start();
    expect(fireEvent.touchMove(stage, { cancelable: true, touches: [frame(170)] })).toBe(false);
    end(frame(170));
    expect(image).toHaveAttribute('src', items[backward]);
    start();
    end(frame(50));
    expect(image).toHaveAttribute('src', items[0]);
    expect(changed.mock.calls.map(([n]) => n)).toEqual([forward, 0, backward, 0]);
  },
);

it('bounds zoom, does not consume browser zoom, and suppresses swipe navigation while panning', async () => {
  const changed = vi.fn();
  await visit('/fixture', {
    fixture: (
      <MediaLightbox
        open
        items={['/one.jpg', '/two.jpg']}
        triggerRef={{ current: null }}
        onClose={vi.fn()}
        onIndexChange={changed}
      />
    ),
  });
  const stage = document.querySelector('.lightbox-stage');
  const level = dialog().getByLabelText('Zoom level');
  expect(button('Zoom out', dialog())).toBeDisabled();
  fireEvent.wheel(stage, { deltaY: -20, ctrlKey: true });
  fireEvent.wheel(stage, { deltaY: 0 });
  expect(level).toHaveTextContent('100%');
  click('Zoom in', dialog());
  expect(level).toHaveTextContent('125%');
  click('Zoom out', dialog());
  fireEvent.doubleClick(stage);
  expect(level).toHaveTextContent('200%');
  fireEvent.touchStart(stage, { touches: [frame(160)] });
  fireEvent.touchEnd(stage, { touches: [], changedTouches: [frame(10)] });
  expect(changed).not.toHaveBeenCalled();
  fireEvent.doubleClick(stage);
  expect(level).toHaveTextContent('100%');
  for (let i = 0; i < 10; i++) fireEvent.wheel(stage, { deltaY: -10 });
  expect(level).toHaveTextContent('300%');
  expect(button('Zoom in', dialog())).toBeDisabled();
  fireEvent.wheel(stage, { deltaY: 10 });
  expect(level).toHaveTextContent('275%');
  click('Next image', dialog());
  expect(level).toHaveTextContent('100%');
  expect(changed).toHaveBeenCalledExactlyOnceWith(1);
});

it('bounds a stale lightbox index and never navigates a single image', async () => {
  const changed = vi.fn();
  await visit('/fixture', {
    fixture: (
      <MediaLightbox
        open
        items={['/single.jpg']}
        index={7}
        triggerRef={{ current: null }}
        onClose={vi.fn()}
        onIndexChange={changed}
      />
    ),
  });
  expect(dialog().getByRole('img', { name: 'Image 1 of 1' })).toHaveAttribute('src', '/single.jpg');
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
  expect(changed).not.toHaveBeenCalled();
  expect(dialog().queryByRole('button', { name: 'Next image' })).toBeNull();
});

it('restores a card preview on history Back and never imports a different color’s saved size', async () => {
  localStorage.setItem(
    'lha.catalog.favorites.' + tee.id + ':guest',
    JSON.stringify({ color: 'black', size: 'M' }),
  );
  await visit('/fixture', { fixture: <ProductCard product={tee} savedList="favorites" /> });
  const tile = () => within(screen.getByRole('article'));
  const productLink = () => tile().getByRole('link', { name: tee.name.en });
  expect(productLink()).toHaveAttribute('href', route + '?color=black&size=M');
  click('White', tile());
  expect(productLink()).toHaveAttribute('href', route + '?color=white');
  click('Add to wishlist', tile());
  expect(button('Remove from wishlist', tile())).toHaveAttribute('aria-pressed', 'true');
  click('Compare product', tile());
  expect(button('Remove from compare', tile())).toHaveAttribute('aria-pressed', 'true');
  // The displayed preview must survive Back independently of the saved list.
  localStorage.setItem(
    'lha.catalog.favorites.' + tee.id + ':guest',
    JSON.stringify({ color: 'black', size: 'M' }),
  );
  click('Choose options', tile());
  expect(router.state.location.pathname).toBe(route);
  expect(params().get('color')).toBe('white');
  expect(params().has('size')).toBe(false);
  expect(cart()).toEqual([]);
  await act(async () => {
    await router.navigate(-1);
  });
  expect(button('White', tile())).toHaveAttribute('aria-pressed', 'true');
  click('Remove from wishlist', tile());
  click('Remove from compare', tile());
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.wishlist + ':guest'))).toEqual([]);
});

it('adds the only available option at its central price and respects a full comparison list', async () => {
  const single = {
    ...tee,
    colors: [tee.colors[0]],
    sizes: ['M'],
    variants: tee.variants.filter((v) => v.sku === offers[0].sku),
  };
  localStorage.setItem(
    STORAGE_KEYS.compare + ':guest',
    JSON.stringify(products.slice(1, 5).map((p) => p.id)),
  );
  await visit('/fixture', { fixture: <ProductCard product={single} /> });
  expect(button('Comparison is full')).toBeDisabled();
  click('Quick Add');
  expect(cart()).toEqual([
    expect.objectContaining({
      quantity: 1,
      sku: offers[0].sku,
      maxStock: 3,
      price: 19.25,
      href: route + '?color=black&size=M',
    }),
  ]);
});

function Lines() {
  const { items } = useCart();
  return (
    <main>
      {items.length ? (
        <ul>
          {items.map((item) => (
            <CartLine key={item.key} item={item} />
          ))}
        </ul>
      ) : (
        <div className="empty-state">
          <a href="/shop">Shop</a>
        </div>
      )}
    </main>
  );
}
const garment = {
  key: 'tee-black',
  id: tee.id,
  type: 'product',
  name: tee.name,
  color: 'black',
  size: 'M',
  sku: offers[0].sku,
  quantity: 1,
  price: 7,
  image: tee.image,
  href: route + '?color=black&size=M',
};
const training = {
  key: 'online',
  id: 'course',
  type: 'training',
  name: 'Training plan',
  quantity: 1,
  price: 49,
  image: null,
};
const pass = {
  key: 'game',
  id: 'match',
  type: 'event',
  registrationId: 'LHA-EVR-1234567',
  name: 'Day pass',
  quantity: 3,
  price: 12,
  image: null,
};

it('updates the line price from central stock, enforces quantity bounds, and focuses the next removal target', async () => {
  localStorage.setItem(cartKey, JSON.stringify([garment, training, pass]));
  await visit('/fixture', { fixture: <Lines /> });
  const [product, plan, event] = screen.getAllByRole('listitem');
  expect(product).toHaveTextContent('Size: M');
  expect(product).toHaveTextContent('Colour: Black');
  expect(product).toHaveTextContent('19.25');
  expect(plan).toHaveTextContent('Digital program');
  expect(event).toHaveTextContent('Event registration');
  expect(event).toHaveTextContent('Qty: 1');
  expect(within(plan).getByText(training.name).closest('a')).toHaveAttribute(
    'href',
    '/online-training',
  );
  expect(within(event).getByText(pass.name).closest('a')).toHaveAttribute('href', '/events');
  expect(screen.getAllByRole('group')).toHaveLength(1);
  expect(button('Decrease quantity')).toBeDisabled();
  click('Increase quantity');
  click('Increase quantity');
  expect(button('Increase quantity')).toBeDisabled();
  expect(product).toHaveTextContent('57.75');
  click('Decrease quantity');
  expect(product).toHaveTextContent('38.50');
  expect(cart()[0].quantity).toBe(2);
  click('Remove · ' + tee.name.en);
  await waitFor(() => expect(button('Remove · ' + training.name)).toHaveFocus());
  click('Remove · ' + pass.name);
  await waitFor(() => expect(button('Remove · ' + training.name)).toHaveFocus());
  click('Remove · ' + training.name);
  await waitFor(() => expect(screen.getByRole('link', { name: 'Shop' })).toHaveFocus());
  expect(cart()).toEqual([]);
});

it('avoids zero price and irrelevant size labels on incomplete one-size lines', async () => {
  const unknown = {
    ...garment,
    id: 'unknown',
    sku: null,
    size: 'OS',
    color: null,
    price: null,
    href: null,
  };
  localStorage.setItem(cartKey, JSON.stringify([unknown]));
  await visit('/fixture', { fixture: <Lines /> });
  const item = screen.getByRole('listitem');
  expect(item).toHaveTextContent('Price unavailable');
  expect(item).not.toHaveTextContent('Size: OS');
  expect(within(item).getByText(tee.name.en).closest('a')).toHaveAttribute('href', '/shop');
});

it('rejects an unlabelled variant from a legacy catalog until a real color is selected', async () => {
  const broken = {
    ...tee,
    colors: tee.colors.map((c, i) => (i === 0 ? { ...c, key: '' } : c)),
    variants: tee.variants.map((v) => (v.color === tee.colors[0].key ? { ...v, color: '' } : v)),
  };
  vi.spyOn(catalog, 'getProduct').mockImplementation((slug) =>
    slug === tee.slug ? broken : products.find((p) => p.slug === slug),
  );
  await visit(route);
  click('Select a size', info());
  expect(info().getByRole('alert')).toHaveTextContent(translations.en.product.chooseColor);
  expect(cart()).toEqual([]);
  fireEvent.click(radio('White'));
  expect(params().get('color')).toBe('white');
  expect(info().queryByRole('alert')).toBeNull();
});

it('shows only the selected colour gallery in staff order and uses that colour’s photo for the bag', async () => {
  const picture = (ch) => '/api/center-vision-inventory?image=g-' + ch.repeat(64);
  const galleryRows = [
    { image: picture('a'), color: 'black' },
    { image: picture('b'), color: 'black' },
    { image: picture('c'), color: 'white' },
    { image: picture('d'), color: 'all' },
  ];
  request.mockResolvedValueOnce(
    Response.json({
      authority: 'center-vision',
      variants: offers,
      editions: [
        {
          slug: tee.slug,
          variants: [],
          fields: {
            nameAr: 'قميص',
            nameEn: 'Published tee',
            descriptionAr: 'الوصف',
            descriptionEn: 'Soft',
            image: picture('e'),
            category: 'clothing',
            subcategory: 't-shirts',
            gallery: galleryRows,
          },
        },
      ],
    }),
  );
  await visit(route + '?color=black&size=M');
  const thumbnails = () =>
    Array.from(
      document.querySelectorAll('.gallery-thumb img'),
      (x) => x.getAttribute('src').split('&v=')[0],
    );
  expect(thumbnails()).toEqual(['a', 'b', 'd', 'e'].map(picture));
  fireEvent.click(radio('White'));
  expect(thumbnails()).toEqual(['c', 'd', 'e'].map(picture));
  fireEvent.click(radio('M'));
  click('Add to bag', info());
  await waitFor(() => expect(cart()[0]).toMatchObject({ sku: offers[2].sku, image: picture('c') }));
});
