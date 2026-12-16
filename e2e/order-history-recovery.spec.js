import { centralAccount } from './fixtures/centralAccount.js';
import { expect, test } from '@playwright/test';

for (const lang of ['ar', 'en']) {
  for (const width of [390, 1440]) {
    test(`order history, receipt and verification recovery · ${lang} · ${width}`, async ({
      page,
      baseURL,
    }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.addInitScript((locale) => {
        localStorage.setItem('lha-language', locale);
        localStorage.setItem('lha-cookie-consent', '{}');
      }, lang);
      const orders = Array.from({ length: 7 }, (_, index) => ({
        publicId: 'LH-ORD-' + String(index + 1).padStart(7, '0'),
        currencyCode: 'USD',
        orderDate: '2026-12-09T12:00:00Z',
        subtotal: 40,
        total: 40,
        shippingTotal: 0,
        status: 'CONFIRMED',
        paymentStatus: 'PENDING',
        fulfillmentStatus: 'UNFULFILLED',
        lines: [
          {
            sku: 'LHA-TEE-WIN-WH-XL',
            description: 'LHA Win Tee',
            quantity: 2,
            unitPrice: 20,
            lineTotal: 40,
          },
        ],
      }));
      await page.route('**/api/**', (route) => route.fulfill({ json: {} }));
      const session = await centralAccount(page, baseURL, { orders });
      await page.goto('/account?section=orders');
      await expect(page.locator('.order-card')).toHaveCount(5);
      await page.locator('.orders-list > button').click();
      await expect(page.locator('.order-card')).toHaveCount(7);
      await page.locator('.order-card-link').last().click();
      await expect(page.locator('.order-detail-items .cart-variant')).toContainText('XL');
      await expect(page.locator('.order-detail-items .cart-variant')).toContainText(
        lang === 'ar' ? 'أبيض' : 'White',
      );
      const number = await page.locator('.order-detail-head h2').innerText();
      expect(number).toBe(orders.at(-1).publicId);
      const back = page.locator('.receipt-page > .link-btn');
      await expect(back).toHaveAttribute('href', '/order-tracking');
      // On phones the link starts below the fold while the route animates.
      // Finish the scroll before Playwright performs its actionability checks.
      await back.scrollIntoViewIfNeeded();
      await expect(back).toBeInViewport();
      await back.click();
      await expect(page).toHaveURL(new URL('/order-tracking', baseURL).href);
      await expect(page.locator('[name=orderNumber]')).toHaveValue(number);
      session.signOut();
      await page.goto('/order-tracking/LH-ORD-9999999');
      const field = page.locator('.track-form input[type=email]');
      const submit = page.locator('.track-form button');
      await submit.click();
      await expect(field).toBeFocused();
      await expect(page.locator('#receipt-email-error')).toBeVisible();
      await field.fill('guest@example.invalid');
      await submit.click();
      await page.locator('.receipt-recovery .link-btn').click();
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('guest@example.invalid');
      await page.route('**/api/center-vision-order-lookup', (route) =>
        route.fulfill({ status: 503, json: {} }),
      );
      await submit.click();
      await expect(page.locator('.receipt-recovery .btn-secondary')).toBeVisible();
      await page.route('**/api/center-vision-order-lookup', (route) =>
        route.fulfill({ status: 404, json: {} }),
      );
      await page.locator('.receipt-recovery .btn-secondary').click();
      await expect(page.locator('.receipt-recovery .link-btn')).toBeVisible();
      await expect(page.locator('.receipt-recovery .btn-secondary')).toHaveCount(0);
    });
  }
}
