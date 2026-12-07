import { expect, test } from '@playwright/test';
import { getProduct } from '../src/data/products.js';

const product = getProduct('all-i-know-is-win-tee');
const inStock = [
  product.variants.find((item) => item.color === product.colors[0].key && item.size === 'L'),
  product.variants.find((item) => item.color === product.colors[1].key && item.size === 'XL'),
];

for (const [locale, width] of [['en', 390], ['ar', 390], ['ar', 320], ['en', 1440]]) {
  test(`gear and bag work in ${locale} at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript((lang) => localStorage.setItem('lha-language', lang), locale);
    const origin = new URL(baseURL).origin;
    await page.route('**/*', (route) => {
      const request = route.request();
      return request.method() === 'GET' && new URL(request.url()).origin === origin ? route.continue() : route.abort();
    });
    await page.route('**/api/center-vision-inventory', (route) =>
      route.fulfill({ json: { authority: 'center-vision', variants: inStock.map((item) => ({
        sku: item.sku, available: 2,
      })) } }),
    );
    const response = page.waitForResponse('**/api/center-vision-inventory');
    await page.goto(`/products/${product.slug}`);
    await response;
    const heading = page.locator('main .product-title');
    const price = page.locator('main .product-price-row');
    const cookie = page.locator('.cookie-banner');
    await expect(heading).toBeInViewport();
    await expect(price).toBeInViewport();
    await expect(cookie).toBeVisible();
    if (width < 900) {
      expect((await price.boundingBox()).y + (await price.boundingBox()).height)
        .toBeLessThan((await cookie.boundingBox()).y);
    }
    await cookie.getByRole('button', { name: /رفض|reject/i }).click();
    const colors = page.locator('.swatch-row .swatch');
    const sizes = page.locator('.size-pill');
    const add = page.locator('.purchase-primary');
    await sizes.filter({ hasText: /^L$/ }).click();
    await expect(add).toBeEnabled();
    await colors.nth(1).click();
    await expect(sizes.filter({ hasText: /^L$/ })).toBeDisabled();
    await expect(sizes.filter({ hasText: /^L$/ })).toHaveAttribute('aria-checked', 'false');
    await expect(add).toBeDisabled();
    await sizes.filter({ hasText: /^XL$/ }).click();
    await add.click();
    const bag = page.getByRole('dialog');
    await expect(bag).toBeVisible();
    await expect(bag.locator('.cart-drawer-close')).toBeFocused();
    await expect(bag.locator('.cart-line-variant').first()).toContainText('XL');
    await expect(bag.locator('.cart-drawer-foot .btn-primary')).toBeInViewport();
    await bag.locator('.qty-selector button').last().click();
    await expect(bag.locator('.qty-selector button').last()).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(bag).toHaveCount(0);
    await expect(add).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.goto('/cart');
    await expect(page.locator('.cart-lines')).toContainText('XL');
    await expect(page.locator('.cart-lines .qty-selector button').last()).toBeDisabled();
  });
}
