import { configuredPayment } from './fixtures/centralPayment.js';
import { test, expect } from '@playwright/test';

for (const lang of ['en', 'ar']) {
  test(`training filters and exact purchase tiers in ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((locale) => localStorage.setItem('lha-language', locale), lang);
    await page.goto('/online-training');
    const training = page.locator('.training-discovery');
    await expect(training.locator('.training-card')).toHaveCount(10);
    await training.locator('select[name="goal"]').selectOption('skills');
    await training.locator('select[name="duration"]').selectOption('3m');
    await expect(training.locator('.training-card')).toHaveCount(0);
    await expect(training.locator('.training-filter-empty')).toBeVisible();
    await training.locator('.training-filter-empty button').click();
    await expect(training.locator('.training-card')).toHaveCount(10);
    await expect(page.locator('.training-preview-section')).toHaveCount(2);
    await expect(
      page.locator('.training-preview-section').last().locator('.training-card'),
    ).toHaveCount(5);

    await page.goto('/online-training/bodyweight-work');
    const options = page.locator('.training-purchase-options');
    await expect(options.getByRole('radio')).toHaveCount(3);
    const plan = options.locator('.training-purchase-option').nth(1);
    // The first-visit prompt may cover the bottom half of a phone.
    // Keep it open and exercise the actual label above it.
    await plan.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect
      .poll(() =>
        plan.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          const banner = document.querySelector('.cookie-banner');
          return (
            rect.bottom <= (banner?.getBoundingClientRect().top ?? innerHeight) &&
            rect.top >= document.querySelector('.site-header').getBoundingClientRect().bottom
          );
        }),
      )
      .toBe(true);
    await plan.click();
    await expect(options.getByRole('radio').nth(1)).toBeChecked();
    await expect(page.locator('.training-delivery-note')).toBeVisible();
    await page.goto('/online-training/source-pro-split');
    await expect(page.locator('.training-delivery-note')).toContainText(
      lang === 'ar' ? 'لا يمكن شراء' : 'cannot be purchased',
    );
    await expect(page.getByRole('button', { name: /add to bag|add to cart|أضف/i })).toHaveCount(0);
  });
}

for (const width of [375, 1024, 1440]) {
  test(`homepage has distinct prominent apparel and accessories at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const gear = page.locator('.home-v2-gear-editorial');
    await gear.scrollIntoViewIfNeeded();
    await expect(gear.locator('.home-v2-gear-tile')).toHaveCount(2);
    await expect(gear.locator('a[href="/shop/clothing"]')).toBeVisible();
    await expect(gear.locator('a[href="/shop/accessories"]')).toBeVisible();
    for (const image of await gear.locator('img').all()) {
      await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width + 2,
    );
  });
}

test('selected training tier and exact price reach the cart', async ({ page }) => {
  await configuredPayment(page);
  await page.goto('/online-training/bodyweight-work');
  const options = page.locator('.training-purchase-options');
  await expect(options.getByRole('radio')).toHaveCount(3);
  await options.locator('.training-purchase-option').nth(1).click();
  await expect(options.getByRole('radio').nth(1)).toBeChecked();
  await page.locator('.purchase-primary').click();
  await expect(page.locator('.cart-drawer.open')).toBeVisible();
  await expect(page.locator('.cart-drawer .cart-line-name')).toContainText('3 Months');
  await expect(page.locator('.cart-drawer .cart-line-price')).toContainText('40');
});
