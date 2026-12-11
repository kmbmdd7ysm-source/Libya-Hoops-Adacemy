import { test, expect } from '@playwright/test';
const gear = {
  key: 'product:tee:M',
  type: 'product',
  fulfillmentType: 'physical',
  id: 'tee',
  sku: 'LHA-TEE-M',
  name: { en: 'Fixture Tee', ar: 'قميص' },
  price: 20,
  quantity: 1,
};
async function guestForm(page) {
  await page.goto('/checkout');
  const guest = page.getByRole('button', { name: 'Checkout as Guest' });
  await guest.click();
  const form = page.locator('.checkout-form');
  for (const [key, value] of Object.entries({
    email: 'fixture@example.invalid',
    'given-name': 'Fixture',
    'family-name': 'Buyer',
    'address-line1': 'Test street',
    'address-level2': 'Tripoli',
  }))
    await form.locator('[autocomplete="' + key + '"]').fill(value);
  await form.locator('[type=checkbox]').check();
  return form;
}
test('two tabs share the pending order after the first receipt is lost, then a fresh identical purchase gets a new key', async ({
  context,
  page,
  baseURL,
}) => {
  await context.addInitScript((item) => {
    localStorage.setItem('lha-language', 'en');
    localStorage.setItem('lha-cookie-consent', '{}');
    localStorage.setItem('lha-checkout-country:guest', '"LY"');
    if (localStorage.getItem('lha-cart:guest') === null)
      localStorage.setItem('lha-cart:guest', JSON.stringify([item]));
  }, gear);
  let available = false,
    pairCount = 0,
    releasePair;
  const pair = new Promise((resolve) => {
    releasePair = resolve;
  });
  const orders = new Map();
  const keys = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL).origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/order-notification') {
      const { idempotencyKey, accountScope } = JSON.parse(
        route.request().postDataJSON().syncPayload,
      );
      expect(accountScope).toBe('guest');
      keys.push(idempotencyKey);
      const duplicate = orders.has(idempotencyKey);
      const number =
        orders.get(idempotencyKey) || 'LH-ORD-' + String(orders.size + 1).padStart(7, '0');
      orders.set(idempotencyKey, number);
      if (!available) return route.abort();
      if (++pairCount === 2) releasePair();
      await pair;
      return route.fulfill({
        json: {
          ok: true,
          provider: 'center-vision',
          centerVision: 'synced',
          orderNumber: number,
          centerVisionOrderPublicId: number,
          duplicate,
        },
      });
    }
    return route.fulfill({
      json: url.pathname === '/api/customer' ? { user: null } : { ok: true, usdToLydRate: 9 },
    });
  });
  const form = await guestForm(page);
  await form.locator('[type=submit]').click();
  await expect(form.getByRole('alert')).toContainText('could not be fully confirmed');
  expect(keys).toHaveLength(3);
  expect(orders.size).toBe(1);
  await page.close();
  const second = await context.newPage(),
    third = await context.newPage();
  const forms = await Promise.all([guestForm(second), guestForm(third)]);
  available = true;
  await Promise.all(forms.map((f) => f.locator('[type=submit]').click()));
  for (const tab of [second, third])
    await expect(tab.locator('.order-confirmed')).toContainText('LH-ORD-0000001');
  expect(new Set(keys).size).toBe(1);
  await expect
    .poll(() => second.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest'))))
    .toEqual([]);
  await second.evaluate(
    (item) => localStorage.setItem('lha-cart:guest', JSON.stringify([item])),
    gear,
  );
  const next = await context.newPage();
  const fresh = await guestForm(next);
  await fresh.locator('[type=submit]').click();
  await expect(next.locator('.order-confirmed')).toContainText('LH-ORD-0000002');
  expect(orders.size).toBe(2);
});
test('the storefront and language selection stay usable when the browser denies persistent storage', async ({
  page,
  baseURL,
}) => {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL).origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { user: null } });
    return route.continue();
  });
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    }),
  );
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/shop/clothing');
  await expect(page.locator('.catalog-tile').first()).toBeVisible();
  expect(await page.locator('html').getAttribute('lang')).toBe('en');
  expect(errors).toEqual([]);
});
