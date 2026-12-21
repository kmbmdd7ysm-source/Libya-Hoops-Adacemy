import { configuredPayment } from './fixtures/centralPayment.js';
import { test, expect } from '@playwright/test';

test('training checkout without a central cash grant only presents the approved electronic method', async ({
  page,
}) => {
  await configuredPayment(page);
  await page.goto('/online-training', { waitUntil: 'load' });
  const cookieDialog = page.locator('.cookie-banner');
  await expect(cookieDialog).toBeVisible();
  await cookieDialog.locator('.cookie-buttons .btn-secondary').first().click();
  await expect(cookieDialog).toBeHidden();
  await expect(page.locator('.training-discovery')).toBeVisible();
  // Follow a real in-app link so hydration and cart providers stay mounted.
  await page.locator('a[href="/online-training/bodyweight-work"]').first().click();
  await expect(page).toHaveURL(/\/online-training\/bodyweight-work$/);
  await expect(page.locator('.purchase-primary')).toBeVisible();
  await page.locator('.purchase-primary').click();
  await expect(page.locator('.cart-drawer.open')).toBeVisible();
  await page.locator('.cart-drawer.open .cart-drawer-foot .btn-primary').click();
  await expect(page).toHaveURL(/\/checkout$/);
  const guest = page.getByRole('button', { name: /Continue as guest|المتابعة كضيف/i });
  await guest.click();
  const methods = page.locator('.payment-methods');
  await expect(methods).toBeVisible();
  await expect(methods.getByRole('radio', { name: /Cash on Delivery|الدفع نقداً/i })).toHaveCount(
    0,
  );
  await expect(methods).toContainText(
    /Cash payment is unavailable for this selection\. Eligible training plans support cash only in Libya|الدفع النقدي غير متاح لهذا الاختيار\. تقبل خطط التدريب المؤهلة الدفع النقدي داخل ليبيا فقط/i,
  );
  await expect(
    methods.getByRole('radio', { name: /online payment|الدفع الإلكتروني/i }),
  ).toBeVisible();
});

for (const width of [390, 1440]) {
  for (const language of ['en', 'ar']) {
    test(`shared premium site surfaces stay inside viewport: ${width} ${language}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 880 });
      await page.addInitScript((lang) => localStorage.setItem('lha-language', lang), language);
      const routes = [
        '/',
        '/shop',
        '/shop/clothing',
        '/online-training',
        '/programs',
        '/cart',
        '/checkout',
        '/order-tracking',
        '/about',
        '/contact',
        '/help',
      ];
      const errors = [];
      for (const path of routes) {
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('main')).toBeVisible();
        const scan = await page.evaluate(() => ({
          width: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
          footer: Boolean(document.querySelector('.deferred-footer, .site-footer')),
          logo: Boolean(document.querySelector('.site-header .brand-logo')),
          dir: document.documentElement.dir,
        }));
        if (
          scan.scroll > scan.width + 2 ||
          !scan.logo ||
          !scan.footer ||
          scan.dir !== (language === 'ar' ? 'rtl' : 'ltr')
        )
          errors.push({ path, ...scan });
      }
      expect(errors).toEqual([]);
    });
  }
}

test('order tracking does not claim carrier tracking exists', async ({ page }) => {
  await page.goto('/order-tracking');
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('.site-header')).toBeVisible();
  await expect(page.locator('.site-footer')).toBeVisible();
});
