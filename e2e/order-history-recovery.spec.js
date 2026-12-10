import { expect, test } from '@playwright/test';

for (const lang of ['ar', 'en']) {
  for (const width of [390, 1440]) {
    test(`order history, receipt and verification recovery · ${lang} · ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.addInitScript(locale => {
        localStorage.setItem('lha-language', locale);
        localStorage.setItem('lha-cookie-consent', '{}');
        if (sessionStorage.getItem('history-fixture')) return;
        sessionStorage.setItem('history-fixture', '1');
        const user = { id: 'history-fixture', email: 'player@example.invalid', user_metadata: {} };
        localStorage.setItem('lha-local-session-v1', JSON.stringify({ user }));
        const orders = Array.from({ length: 7 }, (_, i) => ({
          id: 'fixture-' + i, orderNumber: 'LHA-TEST-' + i, userId: user.id,
          email: user.email, total: 40, subtotal: 40,
          items: [{ id: 'p014', sku: 'LHA-TEE-WIN-WH-XL', name: 'LHA Win Tee', quantity: 2, unitPrice: 20 }],
        }));
        localStorage.setItem('lha-orders-v3', JSON.stringify(orders));
      }, lang);
      await page.route('**/api/center-vision-order-lookup', route => route.fulfill({ status: 404, json: {} }));
      await page.goto('/account?section=orders');
      await expect(page.locator('.order-card')).toHaveCount(5);
      await page.locator('.orders-list > button').click();
      await expect(page.locator('.order-card')).toHaveCount(7);
      await page.locator('.order-card-link').last().click();
      await expect(page.locator('.order-detail-items .cart-variant')).toContainText('XL');
      await expect(page.locator('.order-detail-items .cart-variant')).toContainText(lang === 'ar' ? 'أبيض' : 'White');
      const number = await page.locator('.order-detail-head h2').innerText();
      await page.locator('.receipt-page > .link-btn').click();
      await expect(page.locator('[name=orderNumber]')).toHaveValue(number);
      await page.evaluate(() => localStorage.removeItem('lha-local-session-v1'));
      await page.goto('/order-tracking/LHA-UNKNOWN');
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
      await page.route('**/api/center-vision-order-lookup', route => route.fulfill({ status: 503, json: {} }));
      await submit.click();
      await expect(page.locator('.receipt-recovery .btn-secondary')).toBeVisible();
      await page.route('**/api/center-vision-order-lookup', route => route.fulfill({ status: 404, json: {} }));
      await page.locator('.receipt-recovery .btn-secondary').click();
      await expect(page.locator('.receipt-recovery .link-btn')).toBeVisible();
      await expect(page.locator('.receipt-recovery .btn-secondary')).toHaveCount(0);
    });
  }
}
