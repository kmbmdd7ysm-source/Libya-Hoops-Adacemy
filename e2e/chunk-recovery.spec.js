import { expect, test } from '@playwright/test';

test('the bag can recover a failed module without reloading or clearing a draft', async ({
  page,
}) => {
  const attempts = [];
  await page.route('**/api/**', (route) => route.fulfill({ json: { user: null } }));
  await page.route(/\/assets\/CartDrawer-[\w-]+\.js(?:\?.*)?$/, (route) => {
    attempts.push(route.request().url());
    return attempts.length === 1 ? route.abort('internetdisconnected') : route.continue();
  });
  await page.addInitScript(() => {
    localStorage.setItem('lha-cookie-consent', '{"analytics":false}');
  });
  await page.goto('/contact');
  const email = page.locator('main input[type=email]').first();
  await email.fill('draft@academy.invalid');
  const original = await email.elementHandle();
  await page.locator('.site-header .cart-btn').click();
  await expect(page.locator('.cart-drawer.open')).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toMatch(/\.js$/);
  expect(attempts[1]).toBe(attempts[0] + '?lha_retry=1');
  await page.keyboard.press('Escape');
  await expect(email).toHaveValue('draft@academy.invalid');
  expect(await email.evaluate((node, previous) => node === previous, original)).toBe(true);
});
