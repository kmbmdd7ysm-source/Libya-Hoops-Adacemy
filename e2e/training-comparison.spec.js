import { expect, test } from '@playwright/test';

for (const [locale, width] of [['en', 390], ['ar', 320]]) {
  test(`compare programs using the real directory in ${locale} at ${width}px`, async ({ page, baseURL }) => {
    const origin = new URL(baseURL).origin;
    await page.route('**/*', (route) => {
      const request = route.request();
      return request.method() === 'GET' && new URL(request.url()).origin === origin ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript((language) => localStorage.setItem('lha-language', language), locale);
    await page.goto('/online-training?goal=strength&duration=3m');
    const jump = page.locator('a[href="#compare-training"]');
    await expect(jump).toBeInViewport();
    const consent = page.locator('.cookie-banner');
    await expect(consent).toBeVisible();
    const jumpBounds = await jump.boundingBox();
    expect(jumpBounds.y + jumpBounds.height).toBeLessThan((await consent.boundingBox()).y);
    await jump.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#compare-training$/);
    const compare = page.locator('#compare-training');
    await expect(compare.getByRole('heading', { level: 3 })).toBeInViewport();
    await consent.locator('.btn-secondary').first().click();
    const first = compare.locator('select').nth(0);
    const second = compare.locator('select').nth(1);
    await first.focus();
    await page.keyboard.press('ArrowDown');
    await expect(first).toHaveValue('bodyweight-work');
    await expect(second.locator('option[value=bodyweight-work]')).toHaveAttribute('disabled', '');
    await second.selectOption('full-body-strength');
    await expect(page).toHaveURL(/compare-b=full-body-strength#compare-training$/);
    const cards = compare.locator('article');
    await expect(cards).toHaveCount(2);
    await expect(cards.first().locator('.price')).toContainText('40');
    await expect(cards.last().locator('.price')).toContainText('50');
    await expect(cards.last().locator('li a')).toHaveAttribute('href', '/online-training/full-body-strength?plan=three-months');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.reload();
    await expect(cards).toHaveCount(2);
    await cards.last().locator('li a').click();
    await expect(page).toHaveURL(/full-body-strength\?plan=three-months$/);
    await expect(page.getByTestId('training-payment-unavailable')).toBeVisible();
  });
}

test('changed filters clear incompatible options and exclude unsupported selections', async ({ page }) => {
  await page.goto('/online-training?goal=strength&duration=3m&compare-a=bodyweight-work&compare-b=bodyweight-work');
  const consent = page.locator('.cookie-banner .btn-secondary').first();
  if (await consent.isVisible()) await consent.click();
  const compare = page.locator('#compare-training');
  await expect(compare.locator('select').nth(1)).toHaveValue('');
  await expect(compare.locator('option[value=vert-code-elite]')).toHaveCount(0);
  await compare.locator('select').nth(1).selectOption('full-body-strength');
  await compare.locator('.training-compare-status button').click();
  await expect(compare.locator('select').first()).toBeFocused();
  await expect(compare.locator('article')).toHaveCount(0);
  await compare.locator('select').nth(0).selectOption('bodyweight-work');
  await page.getByRole('button', { name: '12 Weeks', exact: true }).click();
  await expect(page).not.toHaveURL(/compare-a=/);
  await expect(compare).toContainText('Fewer than two programs match');
});
