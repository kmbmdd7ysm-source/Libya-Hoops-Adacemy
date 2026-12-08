import { expect, test } from '@playwright/test';

const configuredBuild = process.env.LHA_E2E_PAYMENT_CONFIGURED === '1';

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
    const durations = page.locator('.training-filter-options').nth(1);
    await durations.getByRole('button', { name: locale === 'ar' ? '3 أشهر' : '3 Months' }).click();
    const card = page.locator('.training-discovery .training-card').filter({ hasText: 'LHA Base' });
    await expect(card.locator('.training-card-plans li')).toHaveCount(1);
    await expect(card.locator('.training-card-plans')).toContainText('40');
    await expect(card.locator('.training-card-link')).toHaveAttribute(
      'href',
      '/online-training/bodyweight-work?plan=three-months',
    );
    const cover = card.locator('.training-card-media');
    await expect(cover.locator('.training-card-media-action')).toHaveText(
      locale === 'ar' ? 'عرض البرنامج' : 'View program',
    );
    await expect(cover.locator('.training-card-play')).toHaveCount(0);
    await expect(cover).toHaveAttribute(
      'href',
      '/online-training/bodyweight-work?plan=three-months',
    );
    await expect(card.locator('.training-card-tier')).toHaveAttribute(
      'href',
      '/online-training/bodyweight-work?plan=three-months',
    );
    const tierHeight = await card
      .locator('.training-card-tier')
      .evaluate((element) => element.getBoundingClientRect().height);
    expect(tierHeight).toBeGreaterThanOrEqual(44);
    await cover.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/bodyweight-work\?plan=three-months$/);
    await expect(
      page.locator('input[name="training-access-plan"][value="three-months"]'),
    ).toBeChecked();
    await expect(page.locator('.training-active-price')).toContainText('40');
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
  test.skip(!configuredBuild, 'Requires a configured build with localhost mock payment.');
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
  await page.getByRole('button', { name: 'Checkout as Guest' }).click();
  await page.locator('.checkout-form input[type="email"]').fill('test@lha.example');
  await page.locator('.checkout-form input[type="checkbox"]').check();
  await page.route('**/mock-checkout/create-session', (route) =>
    route.fulfill({ status: 503, json: { error: 'fixture_only' } }),
  );
  const request = page.waitForRequest('**/mock-checkout/create-session');
  await page.locator('.checkout-form button[type="submit"]').click();
  expect((await request).postDataJSON().items).toMatchObject([
    { id: 'ot12', purchaseOption: 'six-months', unitPrice: 65, quantity: 1 },
  ]);
  await expect(page.locator('.checkout-form [role="alert"]')).toContainText('not confirmed');
});
