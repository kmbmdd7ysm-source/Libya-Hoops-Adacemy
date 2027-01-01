import {
  assertProduct,
  inventoryFixture,
  productPath,
  tee,
  secondTee,
} from './fixtures/catalog.js';
import { test, expect } from '@playwright/test';
import { getProduct } from '../src/data/products.js';

async function dismissCookie(page) {
  const reject = page.getByRole('button', { name: /reject|رفض/i });
  if (await reject.isVisible().catch(() => false)) await reject.click();
}

async function openHeaderSettings(page) {
  const menu = page.getByRole('button', { name: /open menu|فتح القائمة/i });
  if (await menu.isVisible()) {
    await menu.click();
    return page.getByRole('dialog');
  }
  return page.getByRole('banner');
}

test.beforeEach(async ({ page }) => {
  // Playwright isolates storage per test. Do not clear on every navigation/reload,
  // or persistence tests will invalidate their own state.
  await page.goto('/');
  await dismissCookie(page);
});

test('homepage, currency persistence, RTL and catalog deep links', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1, name: /built to.*hoop/i })).toBeVisible();
  const settings = await openHeaderSettings(page);
  const currency = settings.getByRole('combobox', { name: /currency|عملة/i });
  await currency.selectOption('LYD');
  await expect(currency).toHaveValue('LYD');
  await page.reload();
  await dismissCookie(page);
  const restored = await openHeaderSettings(page);
  await expect(restored.getByRole('combobox', { name: /currency|عملة/i })).toHaveValue('LYD');
  await restored.getByRole('button', { name: 'العربية', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

  await inventoryFixture(page);
  await page.goto(productPath(tee));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await assertProduct(page, productPath(tee), 'ar');
});

test('an unknown deep link renders a 404 instead of a product', async ({ page }) => {
  await page.goto('/definitely-not-a-real-route');
  await expect(page.locator('main .notfound-code')).toHaveText('404');
  await expect(page.locator('.purchase-primary')).toHaveCount(0);
  await expect(page.locator('main')).toBeVisible();
});

test('shop, wishlist, comparison, cart and checkout country/cash flows', async ({ page }) => {
  await page.goto('/shop');
  await dismissCookie(page);
  // Select a stocked product through its current catalog option controls.
  const card = page
    .locator('.product-card')
    .filter({ has: page.locator('.tile-choose') })
    .first();
  await expect(card).toBeVisible();
  const addedProductName = (await card.locator('.product-card-name').textContent())?.trim();
  await card.locator('.wishlist-btn').click();
  await expect(card.locator('.wishlist-btn')).toHaveAttribute('aria-pressed', 'true');
  await card.locator('.compare-btn').click();
  await expect(card.locator('.compare-btn')).toHaveAttribute('aria-pressed', 'true');
  await card.locator('.product-card-name').click();
  await page.locator('.size-pill:enabled').first().click();
  await page.locator('.purchase-primary').click();
  const drawer = page.locator('.cart-drawer');
  // The button may be busy before the Web Lock is granted. Confirm the
  // selected line, then verify it also survives a new document.
  await expect(drawer.locator('.cart-line-name')).toContainText(addedProductName);
  await drawer.getByRole('button', { name: /close|إغلاق/i }).click();
  await page.goto('/cart');
  expect(addedProductName).toBeTruthy();
  await expect(page.locator('main')).toContainText(addedProductName);
  await page.goto('/checkout');
  const guestChoice = page.getByRole('button', { name: /Continue as guest|المتابعة كضيف/i });
  await expect(guestChoice).toBeVisible();
  await guestChoice.click();
  await expect(page.locator('.checkout-form .country-combobox__trigger').first()).toBeVisible();

  const countryTrigger = page.locator('.checkout-form .country-combobox__trigger').first();
  await countryTrigger.click();
  const search = page.locator('.country-combobox__popover [role="combobox"]');
  await search.fill('United States');
  await page.getByRole('option', { name: /United States/i }).click();
  await expect(page.locator('body')).toContainText(
    /cannot deliver outside Libya|التوصيل غير متاح خارج ليبيا/i,
  );
  const cash = page.getByRole('radio', { name: /Cash|نقد/i });
  if (await cash.count()) await expect(cash).not.toBeChecked();

  // Switching countries can retain the open picker while shipping recalculates.
  // Avoid toggling an already-open picker closed; still verify the second choice.
  if ((await countryTrigger.getAttribute('aria-expanded')) !== 'true') {
    await countryTrigger.click();
  }
  await expect(search).toBeVisible();
  await search.fill('Libya');
  await page.getByRole('option', { name: /Libya|ليبيا/i }).click();
  if (await cash.count()) await expect(cash).toBeChecked();
});

test('favorite state is immediate, persistent and reversible', async ({ page }) => {
  await page.goto('/shop');
  await dismissCookie(page);
  const card = page.locator('.product-card').first();
  const entry = await card.getAttribute('data-catalog-entry');
  const button = card.locator('.wishlist-btn');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button).toHaveClass(/active/);
  await expect(button.locator('svg')).toHaveCSS('fill', 'rgb(17, 17, 17)');
  await page.reload();
  await dismissCookie(page);
  const persisted = page.locator(`[data-catalog-entry="${entry}"] .wishlist-btn`);
  // The fixture now fits in one batch. The saved card can change position
  // after reload, but it must be directly reachable without another click.
  await expect(page.locator('#shop-products .catalog-tile').nth(12)).toBeAttached();
  await expect(page.locator('.catalog-more button')).toHaveCount(0);
  await expect(persisted).toHaveAttribute('aria-pressed', 'true');
  await persisted.click();
  await expect(persisted).toHaveAttribute('aria-pressed', 'false');
});

test('physical product keeps its variant through cart drawer checkout', async ({ page }) => {
  // Stub only this browser session's trusted warehouse response. Never create
  // actual orders or imply any live product has this inventory.
  const testItem = getProduct('hoopers-long-sleeve-performance');
  await page.route('**/api/center-vision-inventory', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authority: 'center-vision',
        variants: testItem.variants.map((variant) => ({
          sku: variant.sku,
          available: ['L', 'XL', 'XXL'].includes(variant.size) ? 3 : 0,
        })),
      }),
    }),
  );
  await page.goto('/products/hoopers-long-sleeve-performance');
  await dismissCookie(page);
  // Use the inventory contract of this fixture once the product has hydrated.
  const color = page.getByRole('radio', { name: 'Grey', exact: true });
  await color.click();
  await expect(color).toBeChecked();
  await expect(page.getByRole('radio', { name: 'M unavailable', exact: true })).toBeDisabled();
  const size = page.getByRole('radio', { name: 'L', exact: true });
  await size.click();
  await expect(size).toBeChecked();
  await page.getByRole('button', { name: 'Add to bag', exact: true }).click();
  const drawer = page.locator('.cart-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.cart-line')).toHaveCount(1);
  const sizeText = await drawer.locator('.cart-line-variant').first().textContent();
  await drawer.getByRole('button', { name: /checkout|إتمام الطلب/i }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.locator('main')).toBeVisible();
  const guestChoice = page.getByRole('button', { name: /Continue as guest|المتابعة كضيف/i });
  await expect(guestChoice).toBeVisible();
  await guestChoice.click();
  if (sizeText) await expect(page.locator('main')).toContainText(sizeText.split(':').pop().trim());
  await expect(page.locator('.checkout-form .country-combobox__trigger').first()).toBeVisible();
});

test('search, comparison, recently viewed and reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/search?q=tee');
  await dismissCookie(page);
  await expect(page.locator('#main-content')).toContainText(/tee|تيشيرت/i);
  await inventoryFixture(page);
  await page.goto(productPath(tee));
  await assertProduct(page, productPath(tee));
  await page.goto(productPath(secondTee));
  await assertProduct(page, productPath(secondTee));
  await page.goto('/compare');
  await expect(page.locator('main')).toBeVisible();
});

test.describe('final mobile hardening', () => {
  for (const width of [320, 390]) {
    test(`mobile header, search history and footer at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/');
      await dismissCookie(page);
      await expect(page.locator('.mobile-more-action')).toHaveCount(1);
      await expect(page.locator('.mobile-account-action')).toBeVisible();
      await expect(page.locator('.cart-btn')).toBeVisible();
      await page.locator('.mobile-more-action').click();
      await expect(page.locator('#mobile-menu')).toHaveClass(/open/);
      await expect(
        page.locator('#mobile-menu .mobile-quick-actions a[href="/account"]'),
      ).toHaveCount(1);
      await page.getByRole('button', { name: /close menu|إغلاق القائمة/i }).click();

      const searchTrigger = page.getByRole('button', { name: /open search|فتح البحث/i });
      await searchTrigger.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const input = dialog.getByRole('combobox');
      await expect(input).toBeFocused();
      await input.fill('hoopers');
      await expect(dialog.getByText(/Top Suggestions|أفضل الاقتراحات/i)).toBeVisible();
      await page.goBack();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(/\/$/);

      await page.locator('.deferred-footer').scrollIntoViewIfNeeded();
      await expect(page.locator('footer')).toBeVisible({ timeout: 12000 });
      await expect(page.locator('footer .footer-brand-wordmark')).toHaveCount(1);
      await expect(page.locator('footer .footer-brand-mark')).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
    });
  }

  test('help search and accordion use translated explicit links', async ({ page }) => {
    await page.goto('/help');
    await dismissCookie(page);
    const search = page.locator('#help-search-input');
    await search.fill('refund');
    await expect(page.getByRole('button', { name: /Returns & Exchanges/i })).toBeVisible();
    await page.getByRole('button', { name: /Returns & Exchanges/i }).click();
    await expect(
      page.locator('#help-returns').getByRole('link', { name: 'Refund Policy' }),
    ).toHaveAttribute('href', '/refund-policy');
  });

  test('guest order detail requires email verification', async ({ page }) => {
    await page.goto('/order-tracking/LHA-NOT-VERIFIED');
    await dismissCookie(page);
    await expect(page.getByRole('heading', { name: /Order Details|تفاصيل الطلب/i })).toBeVisible();
    await expect(page.getByLabel(/Order email|بريد الطلب/i)).toBeVisible();
  });
});

test('footer contact icons stay visible and accessible at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/');
  await dismissCookie(page);
  const footer = page.locator('footer');
  await page.locator('.deferred-footer').scrollIntoViewIfNeeded();
  await expect(footer).toBeVisible();
  const links = footer.locator('.footer-social a');
  await expect(links).toHaveCount(4);
  for (let index = 0; index < 4; index += 1) {
    await expect(links.nth(index)).toBeVisible();
    const box = await links.nth(index).boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(40);
    expect(box.height).toBeGreaterThanOrEqual(40);
  }
  await expect(
    footer.getByRole('link', { name: 'Follow Libya Hoops Academy on Instagram' }),
  ).toHaveAttribute('target', '_blank');
  await expect(
    footer.getByRole('link', { name: 'Follow Libya Hoops Academy on Instagram' }),
  ).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(
    footer.getByRole('link', { name: 'Open the Libya Hoops Academy contact form' }),
  ).toHaveAttribute('href', '/contact#contact-form');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test.describe('mandatory production mobile flows', () => {
  for (const width of [320, 375, 390, 414]) {
    test.describe(() => {
      // The shared visit must run at the tested width. A second navigation used
      // to interrupt the first load while WebKit was switching media sources.
      test.use({ viewport: { width, height: 844 } });
      test(`header targets, integrated menu and search surface at ${width}px`, async ({ page }) => {
        await expect(page.locator('.site-header[data-hydrated="true"]')).toBeVisible();
        await expect(page.locator('.cookie-banner')).toHaveCount(0);
        for (const target of ['.header-actions .icon-btn:visible']) {
          const buttons = page.locator(target);
          await expect(buttons.first()).toBeVisible();
          for (let index = 0; index < (await buttons.count()); index += 1) {
            // Firefox reports rounded screen-space edges via Playwright's
            // protocol. Measure the CSS hit rectangle directly in page space.
            const box = await buttons.nth(index).evaluate((el) => {
              const { width, height } = el.getBoundingClientRect();
              return { width, height };
            });
            expect(box?.width).toBeGreaterThanOrEqual(44);
            expect(box?.height).toBeGreaterThanOrEqual(44);
          }
        }
        await page.locator('.mobile-more-action').click();
        await expect(page.locator('.mobile-menu-integrated-account')).toBeVisible();
        await expect(page.locator('.mobile-account-panel')).toHaveCount(0);
        await expect(page.locator('.mobile-menu-foot')).toBeVisible();
        const currency = page.locator('.mobile-menu-foot select');
        await expect(currency).toBeVisible();
        await expect(page.locator('.mobile-menu-head button')).toBeFocused();
        await page.getByRole('button', { name: /close menu|إغلاق القائمة/i }).click();
        await expect(page.locator('#mobile-menu')).toHaveAttribute('inert', '');
        await expect(page.locator('.mobile-more-action')).toBeFocused();
        await page.locator('.mobile-more-action').click();
        await expect(currency).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(currency).toBeHidden();

        await page.getByRole('button', { name: /open search|فتح البحث/i }).click();
        const overlay = page.locator('.search-overlay');
        await expect(overlay).toBeVisible();
        await expect(overlay).toHaveCSS('background-color', 'rgb(255, 255, 255)');
        expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
        const input = overlay.getByRole('combobox');
        await input.fill('tee');
        await expect(overlay.locator('mark').first()).toHaveCSS(
          'background-color',
          'rgba(0, 0, 0, 0)',
        );
        await expect(overlay).not.toContainText(/CategoryProduct|ProductCategory|topsCategory/i);
        await page.keyboard.press('Escape');
        await expect(overlay).toBeHidden();
      });
    });
  }

  test('shop filter hierarchy, URL sync and sorting', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/shop');
    await dismissCookie(page);
    await expect(page.locator('.shop-category-scroll')).toBeVisible();
    await expect(page.locator('.mobile-filter-pills')).toBeVisible();
    await page.locator('.mobile-filter-pills button').first().click();
    await expect(page.locator('.filter-group-list')).toBeVisible();
    await page.getByRole('button', { name: /Size|المقاس/i }).click();
    await page.locator('.sheet-option-grid button').first().click();
    await expect(page.locator('.sheet-option-grid button').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: /Back|رجوع/i }).click();
    await page.getByRole('button', { name: /Colou?r|اللون/i }).click();
    await page.locator('.sheet-color-list button').first().click();
    await expect(page.locator('.sheet-color-list button').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: /Back|رجوع/i }).click();
    await page.getByRole('button', { name: /Price Range|نطاق السعر/i }).click();
    await page.locator('.sheet-radio-list button').nth(1).click();
    await expect(page.locator('.sheet-radio-list button').nth(1)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: /Back|رجوع/i }).click();
    await page.getByRole('button', { name: /Availability|التوفر/i }).click();
    await page.locator('.sheet-toggle-list input[type="checkbox"]').first().check();
    await expect(page).not.toHaveURL(/instock=1/);
    await expect(page.locator('.filters-drawer')).toBeVisible();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
    await page.locator('.filter-sheet-actions .btn-primary').click();
    for (const key of ['size', 'color', 'min', 'max', 'instock'])
      await expect.poll(() => new URL(page.url()).searchParams.has(key)).toBe(true);
    await expect(page.locator('.filters-drawer')).toBeHidden();
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
    await page.locator('.mobile-filter-pills button').last().click();
    await page.getByRole('radio', { name: /Low to High|من الأقل/i }).click();
    await expect(page).toHaveURL(/sort=price-asc/);
  });

  test('product purchase controls and Arabic rendering', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/products/hoopers-long-sleeve-performance');
    await dismissCookie(page);
    const sizes = page.locator('.size-pill');
    await expect(sizes.first()).toBeVisible();
    const available = page.locator('.size-pill:enabled').first();
    if (await available.count()) await available.click();
    await expect(page.locator('.purchase-primary')).toHaveCSS('width', /\d+px/);
    const addBox = await page.locator('.purchase-primary').boundingBox();
    const favoriteBox = await page.locator('.favorite-product').boundingBox();
    const row = await page.getByTestId('purchase-actions').boundingBox();
    expect(addBox.width + favoriteBox.width).toBeGreaterThan(row.width * 0.9);
    expect(addBox.x + addBox.width).toBeLessThanOrEqual(favoriteBox.x + 1);
    expect(Math.min(addBox.height, favoriteBox.height, favoriteBox.width)).toBeGreaterThanOrEqual(
      44,
    );
    await expect(page.locator('.favorite-product')).toHaveAttribute('aria-pressed');
    await expect(page.locator('.compare-product')).toBeVisible();

    await page.goto('/');
    await page.locator('.mobile-more-action').click();
    await page.locator('.mobile-menu-foot .menu-language').click();
    const close = page.getByRole('button', { name: /إغلاق القائمة/i });
    if (await close.isVisible()) await close.click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const hero = page.locator('.hero-title').first();
    if (await hero.count()) {
      const box = await hero.boundingBox();
      expect(box.width).toBeLessThanOrEqual(390);
    }
    await page.locator('.deferred-footer').scrollIntoViewIfNeeded();
    await expect(page.locator('footer .footer-brand')).toHaveCSS('direction', 'ltr');
  });
});

test('product rejects an incomplete selection and an unavailable size before adding', async ({
  page,
}) => {
  await inventoryFixture(page);
  await page.goto(productPath(tee));
  await assertProduct(page, productPath(tee));
  await page.locator('.product-detail .purchase-primary').click();
  await expect(page.locator('.product-detail [role="alert"]')).toBeVisible();
  await expect(page.locator('.size-pill:enabled').first()).toBeFocused();
  await expect(page.locator('.cart-drawer')).toHaveCount(0);
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest') || '[]')),
  ).toEqual([]);
});

test('a guest navigation before the bag lock is granted restores exactly one item', async ({
  page,
}) => {
  await inventoryFixture(page);
  await page.goto(productPath(tee));
  await dismissCookie(page);
  await assertProduct(page, productPath(tee));
  await page.getByRole('radio', { name: 'L', exact: true }).click();
  // Block the real write in this document only. The next document gets the
  // browser implementation. Never seed a basket, journal or success signal.
  await page.evaluate(() => {
    const locks = navigator.locks;
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (name, ...args) => {
          if (name !== 'lha-guest-cart') return locks.request(name, ...args);
          window.__guestAddWaiting = true;
          return new Promise(() => {});
        },
      },
    });
  });
  await page.locator('.purchase-primary').click();
  await expect.poll(() => page.evaluate(() => window.__guestAddWaiting)).toBe(true);
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest') || '[]')),
  ).toEqual([]);
  await page.goto('/cart');
  for (let i = 0; i < 2; i++) {
    if (i) await page.reload();
    await expect(page.locator('main .cart-line-name')).toContainText(tee.name.en);
    await expect(page.locator('main .qty-selector span')).toHaveText('1');
  }
});
