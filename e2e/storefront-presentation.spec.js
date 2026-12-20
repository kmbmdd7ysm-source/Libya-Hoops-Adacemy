import { tee, productPath } from './fixtures/catalog.js';
import { expect, test } from '@playwright/test';

for (const lang of ['ar', 'en']) {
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
  const first = Promise.withResolvers();
  await page.addInitScript(() => localStorage.setItem('lha-language', 'en'));
  await page.route('**/api/center-vision-inventory', async (route) => {
    await first.promise;
    await route.fulfill({
      json: {
        authority: 'center-vision',
        variants: tee.variants.map(({ sku }) => ({ sku, available: 0 })),
      },
    });
  });
  try {
    await page.goto(productPath(tee), { waitUntil: 'domcontentloaded' });
    const primary = page.locator('.product-info .purchase-primary');
    await expect(primary).toHaveText('Checking stock…');
    await expect(primary).toBeDisabled();
    await expect(page.locator('.product-detail')).not.toContainText('Sold Out');
    await expect(page.locator('.product-info .swatch[data-unavailable="true"]')).toHaveCount(0);
    first.resolve();
    await expect(primary).toHaveText('Sold Out');
    await expect(primary).toBeDisabled();
    await expect(page.locator('.product-info .swatch[data-unavailable="true"]')).toHaveCount(
      tee.colors.length,
    );
  } finally {
    first.resolve();
  }
});
