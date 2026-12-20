import {
  assertProduct,
  inventoryFixture,
  productPath,
  tee,
  openCheckoutForm,
} from './fixtures/catalog.js';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function assertAxe(page, label) {
  const results = await new AxeBuilder({ page }).analyze();
  const severe = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  expect(severe, `${label}: ${JSON.stringify(severe, null, 2)}`).toEqual([]);
}

async function prepare(page, route = '/') {
  await page.addInitScript(() =>
    localStorage.setItem(
      'lha-cookie-consent',
      JSON.stringify({ essential: true, analytics: false }),
    ),
  );
  if (route.startsWith('/products/') || route === '/checkout') await inventoryFixture(page);
  await page.goto(route);
  if (route.startsWith('/products/')) await assertProduct(page, route);
  if (route === '/checkout') await openCheckoutForm(page);
}

for (const route of [
  '/',
  '/shop',
  productPath(tee),
  '/cart',
  '/checkout',
  '/account',
  '/help',
  '/order-tracking',
  '/order-tracking/LHA-DEMO',
]) {
  test(`axe has no serious or critical violations on ${route}`, async ({ page }) => {
    await prepare(page, route);
    await assertAxe(page, route);
  });
}

test('mobile menu and search results are accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page, '/');
  await page.locator('.mobile-more-action').click();
  await assertAxe(page, 'mobile menu open');
  await page.getByRole('button', { name: /close menu|إغلاق القائمة/i }).click();
  await page.getByRole('button', { name: /open search|فتح البحث/i }).click();
  await assertAxe(page, 'search open');
  await page.getByRole('combobox').fill('tee');
  await assertAxe(page, 'search with results');
  await page.keyboard.press('Escape');
});

test('mobile filter groups and sort sheet are accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page, '/shop');
  await page.locator('.mobile-filter-pills button').first().click();
  await assertAxe(page, 'filters main sheet');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Size|المقاس/i })
    .click();
  await assertAxe(page, 'size filter group');
  await page.getByRole('button', { name: /close|إغلاق/i }).click();
  await page.getByRole('button', { name: /Sort By|ترتيب/i }).click();
  await assertAxe(page, 'sort sheet');
});

test('product options and footer are accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page, productPath(tee));
  await assertAxe(page, 'product options');
  await page.locator('.deferred-footer').scrollIntoViewIfNeeded();
  await expect(page.locator('footer')).toBeVisible({ timeout: 12000 });
  await assertAxe(page, 'footer');
});

test('Arabic home, search and footer are accessible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await prepare(page, '/');
  // The language switcher is intentionally inside the collapsed mobile menu.
  await page.locator('.mobile-more-action').click();
  await page.locator('.mobile-menu-foot').getByRole('button', { name: 'العربية' }).click();
  await expect(page.locator('#mobile-menu')).toBeHidden();
  await expect(page.locator('.mobile-more-action')).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await assertAxe(page, 'Arabic home');
  await page.getByRole('button', { name: /فتح البحث/i }).click();
  await page.getByRole('combobox').fill('تدريب');
  await assertAxe(page, 'Arabic search');
  await page.keyboard.press('Escape');
  // Scroll only after the dialog has returned focus and restored the reading position.
  await expect(page.getByRole('combobox')).toBeHidden();
  await expect(page.getByRole('button', { name: /فتح البحث/i })).toBeFocused();
  await page.locator('.deferred-footer').scrollIntoViewIfNeeded();
  await expect(page.locator('footer')).toBeVisible({ timeout: 12000 });
  await assertAxe(page, 'Arabic footer');
});
