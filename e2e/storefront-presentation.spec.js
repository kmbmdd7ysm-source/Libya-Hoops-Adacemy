import { getProduct } from '../src/data/products.js';
import { productPath } from './fixtures/catalog.js';
import { expect, test } from '@playwright/test';

for (const lang of ['ar', 'en']) {
  test(`First visit in ${lang} keeps both hero actions clear of consent`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.removeItem('lha-cookie-consent'));
    await page.goto('/?lang=' + lang);
    await expect(page.locator('.site-header')).toHaveAttribute('data-hydrated', 'true');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    const banner = page.locator('.cookie-banner[role="region"]');
    await expect(banner).toBeVisible();
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [375, 667],
      [844, 390],
      [896, 414],
    ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      const prompt = await banner.boundingBox();
      expect(
        await banner.evaluate((element) => element.scrollWidth - element.clientWidth),
      ).toBeLessThanOrEqual(1);
      await expect(banner.locator('.cookie-buttons .btn-secondary')).toBeInViewport({ ratio: 1 });
      for (const path of ['/online-training', '/shop']) {
        const link = page.locator(`.hero-actions a[href="${path}"]`);
        await expect(link).toBeInViewport({ ratio: 1 });
        const box = await link.boundingBox();
        if (width < height) {
          expect(box.y + box.height, String(width)).toBeLessThanOrEqual(prompt.y);
        } else if (lang === 'ar') {
          expect(box.x).toBeGreaterThanOrEqual(prompt.x + prompt.width);
        } else {
          expect(box.x + box.width).toBeLessThanOrEqual(prompt.x);
        }
        await link.click({ trial: true });
      }
    }
  });

  test(`Shared home in ${lang} preserves saved preferences and keeps controls clear`, async ({
    page,
  }) => {
    const saved = lang === 'ar' ? 'en' : 'ar';
    await page.addInitScript((value) => {
      localStorage.setItem('lha-language', value);
      localStorage.setItem('lha-cookie-consent', '{"analytics":false}');
    }, saved);
    await page.goto('/?lang=' + lang);
    await expect(page.locator('.site-header')).toHaveAttribute('data-hydrated', 'true');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('h1')).toContainText(lang === 'ar' ? 'طوّر' : 'BUILT TO');
    expect(await page.evaluate(() => localStorage.getItem('lha-language'))).toBe(saved);
    for (const [width, height] of [
      [320, 568],
      [360, 740],
      [414, 896],
      [768, 390],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      const menu = page.locator('#mobile-menu');
      await expect(menu).toBeHidden();
      const header = page.locator('.site-header');
      if (width >= 1000) {
        await expect(header.locator('.mobile-more-action')).toBeHidden();
        await expect(header.locator('.desktop-nav')).toBeVisible();
      } else await expect(header.locator('.mobile-more-action')).toBeVisible();
      const geometry = await page.evaluate(() => {
        const box = (selector) => document.querySelector(selector).getBoundingClientRect();
        const skip = box('#skip-link'),
          announcement = box('.announcement-bar');
        const controls = Array.from(
          document.querySelectorAll('.header-actions .icon-btn, .hero-actions a'),
          (e) => e.getBoundingClientRect(),
        ).filter((r) => r.width);
        return {
          accessible: controls.every(
            (r) => r.width >= 44 && r.height >= 44 && r.left >= -1 && r.right <= innerWidth + 1,
          ),
          fits: document.documentElement.scrollWidth <= innerWidth + 1,
          covered: skip.bottom > Math.max(0, announcement.top),
        };
      });
      expect(geometry, String(width)).toEqual({ accessible: true, fits: true, covered: false });
    }
  });
}

test('stock checks never label unverified stock as sold out', async ({ page }) => {
  // This product has no local quantities. An active check is its only source of availability.
  const socks = getProduct('lha-performance-basketball-socks');
  expect(socks.variants.every((row) => !row.stock)).toBe(true);
  const first = Promise.withResolvers();
  await page.addInitScript(() => localStorage.setItem('lha-language', 'en'));
  await page.route('**/api/center-vision-inventory', async (route) => {
    await first.promise;
    await route.fulfill({
      json: {
        authority: 'center-vision',
        variants: socks.variants.map(({ sku }) => ({ sku, available: 0 })),
      },
    });
  });
  try {
    await page.goto(productPath(socks), { waitUntil: 'domcontentloaded' });
    const primary = page.locator('.product-info .purchase-primary');
    await expect(primary).toHaveText('Checking stock…');
    await expect(primary).toBeDisabled();
    await expect(page.locator('.product-detail')).not.toContainText('Sold Out');
    await expect(page.locator('.product-info .swatch[data-unavailable="true"]')).toHaveCount(0);
    first.resolve();
    await expect(primary).toHaveText('Sold Out');
    await expect(primary).toBeDisabled();
    await expect(page.locator('.product-info .swatch[data-unavailable="true"]')).toHaveCount(
      socks.colors.length,
    );
  } finally {
    first.resolve();
  }
});
