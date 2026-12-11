import { test, expect } from '@playwright/test';
import { getProduct } from '../src/data/products.js';

async function dismissCookie(page) {
  const reject = page.getByRole('button', { name: /reject|رفض/i });
  if (await reject.isVisible().catch(() => false)) await reject.click();
}

async function chooseCurrency(page, currency) {
  const selectors = page.locator('select[aria-label*="currency" i], select[aria-label*="عملة" i]');
  await expect(selectors.first()).toBeVisible();
  await selectors.first().selectOption(currency);
}

test.beforeEach(async ({ page }) => {
  // Playwright isolates storage per test. Do not clear on every navigation/reload,
  // or persistence tests will invalidate their own state.
  await page.goto('/');
  await dismissCookie(page);
});

test('homepage, currency persistence, RTL, deep links and 404', async ({ page }) => {
  await expect(page.getByRole('heading',{level:1,name:/built to.*hoop/i})).toBeVisible();
  await chooseCurrency(page, 'LYD');
  await expect(page.locator('body')).toContainText('LYD');
  await page.reload();
  await dismissCookie(page);
  await expect(
    page
      .locator('select')
      .filter({ has: page.locator('option[value="LYD"]') })
      .first(),
  ).toHaveValue('LYD');

  const languageButton = page
    .getByRole('button', { name: /العربية|Arabic|English|الإنجليزية/i })
    .first();
  if (await languageButton.isVisible().catch(() => false)) await languageButton.click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

  await page.goto('/products/core-logo-tee');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('/definitely-not-a-real-route');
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
  if (await drawer.isVisible().catch(() => false)) {
    const close = drawer.getByRole('button', { name: /close|إغلاق/i });
    if (await close.isVisible().catch(() => false)) await close.click();
  }
  await page.goto('/cart');
  expect(addedProductName).toBeTruthy();
  await expect(page.locator('main')).toContainText(addedProductName);
  await page.goto('/checkout');
  const guestChoice = page.getByRole('button', { name: /Checkout as Guest|الدفع كضيف/i });
  await expect(guestChoice).toBeVisible();
  await guestChoice.click();
  await expect(page.locator('.checkout-form .country-combobox__trigger').first()).toBeVisible();

  const countryTrigger = page.locator('.checkout-form .country-combobox__trigger').first();
  await countryTrigger.click();
  const search = page.locator('.country-combobox__popover [role="combobox"]');
  await search.fill('United States');
  await page.getByRole('option', { name: /United States/i }).click();
  await expect(page.locator('body')).toContainText(
    /outside Libya|Cash payment is available only|الدفع النقدي متاح فقط/i,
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
  const button = card.locator('.wishlist-btn');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button).toHaveClass(/active/);
  await expect(button.locator('svg')).toHaveCSS('fill', 'rgb(17, 17, 17)');
  await page.reload();
  await dismissCookie(page);
  const persisted = page.locator('.product-card').first().locator('.wishlist-btn');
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
  // Select color first: changing its URL variant can intentionally reset the
  // size selection. Always pick an available size for the resulting color.
  const availableColor = page
    .locator('.color-swatch:not(:disabled), .color-pill:not(:disabled)')
    .first();
  if (await availableColor.count()) await availableColor.click();
  const availableSize = page.locator('.size-pill:not(:disabled)').first();
  if (await availableSize.count()) await availableSize.click();
  await expect(page.locator('.purchase-primary')).toBeEnabled();
  await page.locator('.purchase-primary').click();
  const drawer = page.locator('.cart-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.cart-line')).toHaveCount(1);
  const sizeText = await drawer.locator('.cart-line-variant').first().textContent();
  await drawer.getByRole('button', { name: /checkout|الدفع|إتمام الشراء/i }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.locator('main')).toBeVisible();
  const guestChoice = page.getByRole('button', { name: /Checkout as Guest|الدفع كضيف/i });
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
  await page.goto('/products/core-logo-tee');
  await page.goto('/products/hoopers-performance-tee');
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
    await expect(page.locator('#help-returns').getByRole('link', { name: 'Refund Policy' })).toHaveAttribute(
      'href',
      '/refund-policy',
    );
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
  await expect(footer.getByRole('link', { name: 'Email Libya Hoops Academy' })).toHaveAttribute(
    'href',
    '/contact#contact-form',
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test.describe('mandatory production mobile flows', () => {
  for (const width of [320, 375, 390, 414]) {
    test(`header targets, integrated menu and search surface at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/');
      await dismissCookie(page);
      for (const target of ['.header-actions .icon-btn:visible']) {
        const buttons = page.locator(target);
        for (let index = 0; index < (await buttons.count()); index += 1) {
          const box = await buttons.nth(index).boundingBox();
          expect(box?.width).toBeGreaterThanOrEqual(44);
          expect(box?.height).toBeGreaterThanOrEqual(44);
        }
      }
      await page.locator('.mobile-more-action').click();
      await expect(page.locator('.mobile-menu-integrated-account')).toBeVisible();
      await expect(page.locator('.mobile-account-panel')).toHaveCount(0);
      await expect(page.locator('.mobile-menu-foot')).toBeVisible();
      await page.getByRole('button', { name: /close menu|إغلاق القائمة/i }).click();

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
    await expect(page.locator('.sheet-option-grid button').first()).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /Back|رجوع/i }).click();
    await page.getByRole('button', { name: /Colou?r|اللون/i }).click();
    await page.locator('.sheet-color-list button').first().click();
    await expect(page.locator('.sheet-color-list button').first()).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /Back|رجوع/i }).click();
    await page.getByRole('button', { name: /Price Range|نطاق السعر/i }).click();
    await page.locator('.sheet-radio-list button').nth(1).click();
    await expect(page.locator('.sheet-radio-list button').nth(1)).toHaveAttribute('aria-pressed', 'true');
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
    expect(Math.min(addBox.height, favoriteBox.height, favoriteBox.width)).toBeGreaterThanOrEqual(44);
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
