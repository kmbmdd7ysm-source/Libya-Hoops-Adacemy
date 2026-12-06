import { expect, test } from '@playwright/test';

const locales = [
  { lang: 'en', width: 320, notice: /online only/i },
  { lang: 'ar', width: 390, notice: /متاح أونلاين بس/ },
];

for (const { lang, width, notice } of locales) {
  test(`launch routes: ${width}px ${lang} starts online training or shops gear`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 880 });
    await page.addInitScript((locale) => {
      localStorage.setItem('lha-language', locale);
    }, lang);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');

    const cookie = page.locator('.cookie-banner .btn-secondary').first();
    if (await cookie.isVisible()) await cookie.click();

    const primary = page.locator('.home-v2-hero-actions .btn-primary');
    await expect(primary).toHaveAttribute('href', '/online-training');
    await expect(page.locator('.home-v2-hero-actions .btn-secondary')).toHaveAttribute(
      'href',
      '/shop',
    );

    const menu = page.locator('#mobile-menu');
    await page.locator('.mobile-more-action').click();
    await expect(menu).toHaveClass(/\bopen\b/);
    await expect(menu.locator('a[href="/programs"]')).toHaveCount(0);
    await menu.locator('a[href="/online-training"]').click();
    await expect(page).toHaveURL(/\/online-training$/);
    await expect(page.locator('.training-discovery .training-card').first()).toBeVisible();
    await expect(menu).not.toHaveClass(/\bopen\b/);

    await page.goto('/');
    await expect(primary).toBeVisible();
    await primary.click();
    await expect(page).toHaveURL(/\/online-training$/);
    await page.locator('a[href="/online-training/bodyweight-work"]').first().click();
    await expect(page).toHaveURL(/\/online-training\/bodyweight-work$/);
    await page.locator('.purchase-primary').click();
    await expect(page.locator('.cart-drawer.open')).toBeVisible();
    await page.locator('.cart-drawer.open .cart-drawer-foot .btn-primary').click();
    await expect(page).toHaveURL(/\/checkout$/);

    await page.goto('/programs');
    await expect(page.locator('main')).toContainText(notice);
    const detail = page.locator('.program-card-link').first();
    await expect(detail).toBeVisible();
    await detail.click();
    await expect(page.locator('main a[href^="/contact?type=program"]')).toHaveCount(0);
    await expect(page.locator('main .detail-cta a[href="/online-training"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width + 2,
    );
  });
}
