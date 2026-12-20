import { configuredPayment, trainingPrices } from './fixtures/centralPayment.js';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ context }) => {
  await trainingPrices(context);
});

async function dismissCookie(page) {
  const cookie = page.locator('.cookie-banner .btn-secondary').first();
  if (await cookie.isVisible()) await cookie.click();
}

for (const [locale, width] of [
  ['en', 320],
  ['ar', 390],
]) {
  test(`${locale} ${width}px: duration filter keeps the exact plan through detail, share URL and reload`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 860 });
    await page.addInitScript((lang) => localStorage.setItem('lha-language', lang), locale);
    await page.goto('/online-training');
    await dismissCookie(page);
    await page.locator('select[name="duration"]').selectOption('3m');
    const card = page.locator('.training-discovery .training-card').filter({ hasText: 'LHA Base' });
    await expect(card.locator('.training-card-plans li')).toHaveCount(1);
    await expect(card.locator('.training-card-plans')).toContainText('40');
    await expect(card.locator('.training-card-link')).toHaveAttribute(
      'href',
      '/online-training/bodyweight-work?plan=three-months',
    );
    await card.locator('.training-card-link').click();
    await expect(page).toHaveURL(/bodyweight-work\?plan=three-months$/);
    await expect(
      page.locator('input[name="training-access-plan"][value="three-months"]'),
    ).toBeChecked();
    await expect(page.locator('.training-active-price')).toContainText('40');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.copiedPlanUrl = text;
          },
        },
      });
    });
    await page.locator('.share-trigger').click();
    await page.locator('.share-destinations button').first().click();
    const copied = await page.evaluate(() => window.copiedPlanUrl);
    expect(copied).toBe(
      new URL('/online-training/bodyweight-work?plan=three-months', page.url()).href,
    );
    const recipient = await page.context().newPage();
    try {
      await recipient.goto(copied);
      await expect(
        recipient.locator('input[name="training-access-plan"][value="three-months"]'),
      ).toBeChecked();
      await expect(recipient.locator('.training-active-price')).toContainText('40');
    } finally {
      await recipient.close();
    }
    await page.reload();
    await expect(
      page.locator('input[name="training-access-plan"][value="three-months"]'),
    ).toBeChecked();
    await expect(page.locator('.training-active-price')).toContainText('40');
    const sizes = await page.evaluate(() => [
      document.documentElement.clientWidth,
      document.documentElement.scrollWidth,
    ]);
    expect(sizes[1]).toBeLessThanOrEqual(sizes[0] + 2);
  });
}

test('native radios support keyboard selection; unsupported option resets only that program', async ({
  page,
}) => {
  await page.goto('/online-training/bodyweight-work?plan=three-months');
  await dismissCookie(page);
  const threeMonths = page.locator('input[name="training-access-plan"][value="three-months"]');
  const sixMonths = page.locator('input[name="training-access-plan"][value="six-months"]');
  await threeMonths.focus();
  await page.keyboard.press('ArrowDown');
  await expect(sixMonths).toBeChecked();
  await expect(page).toHaveURL(/plan=six-months$/);
  await expect(page.locator('.training-active-price')).toContainText('65');
  await page.goto('/online-training/vert-code-elite?plan=six-months');
  await expect(page.locator('input[name="training-access-plan"][value="monthly"]')).toBeChecked();
  await expect(page.locator('.training-active-price')).toContainText('25');
});

test('switching the training duration before a configured checkout replaces the current cart line', async ({
  page,
}) => {
  await configuredPayment(page);
  await page.route('**/api/customer?action=session', (route) =>
    route.fulfill({ json: { user: null } }),
  );
  await page.goto('/online-training/bodyweight-work?plan=three-months');
  await dismissCookie(page);
  await page.locator('.purchase-primary').click();
  const drawer = page.locator('.cart-drawer.open');
  await expect(drawer.locator('.cart-line')).toHaveCount(1);
  await expect(drawer.locator('.cart-line')).toContainText('3 Months');
  await page.keyboard.press('Escape');
  await page.locator('.training-purchase-option').nth(2).click();
  await expect(page).toHaveURL(/plan=six-months$/);
  await page.locator('.purchase-primary').click();
  await expect(drawer.locator('.cart-line')).toHaveCount(1);
  await expect(drawer.locator('.cart-line')).toContainText('6 Months');
  await drawer.locator('.cart-drawer-foot .btn-primary').click();
  await expect(page).toHaveURL(/\/checkout$/);
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.locator('.checkout-form input[type="email"]').fill('test@lha.example');
  await page.locator('.checkout-form input[type="checkbox"]').check();
  await page.route('**/api/storefront?action=payment', (route) =>
    route.fulfill({ status: 503, json: { error: 'fixture_only' } }),
  );
  const request = page.waitForRequest('**/api/storefront?action=payment');
  await page.locator('.checkout-form button[type="submit"]').click();
  const payment = (await request).postDataJSON();
  expect(payment.accountScope).toBe('guest');
  expect(payment.items).toMatchObject([
    { id: 'ot12', purchaseOption: 'six-months', unitPrice: 65, quantity: 1 },
  ]);
  await expect(page.locator('.checkout-form [role="alert"]')).toContainText('not confirmed');
});
