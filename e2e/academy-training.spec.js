import { trainingPrices } from './fixtures/centralPayment.js';
import { expect, test } from '@playwright/test';
import { onlineTraining } from '../src/data/onlineTraining.js';
import { programs } from '../src/data/programs.js';

const configured = process.env.LHA_E2E_PAYMENT_CONFIGURED === '1';

async function setup(page, baseURL, lang, width) {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((lang) => {
    localStorage.setItem('lha-language', lang);
    localStorage.setItem('lha-cookie-consent', '{}');
  }, lang);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL).origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false } });
    return route.continue();
  });
  await trainingPrices(page);
}
for (const lang of ['ar', 'en'])
  for (const width of [320, 390, 768, 1440]) {
    test(`home to Flight and saved duration · ${lang} · ${width}`, async ({ page, baseURL }) => {
      await setup(page, baseURL, lang, width);
      await page.goto('/');
      await page.locator('.home-deferred-anchor').scrollIntoViewIfNeeded();
      const annual = page.locator(
        '.edition-plan[data-training=vert-code-elite] [data-catalog-link=annual]',
      );
      await expect(annual).toContainText('280');
      await annual.click();
      const detail = page.locator('.academy-training-detail');
      await expect(detail.locator('input[value=annual]')).toBeChecked();
      await expect(detail.locator('.plan-facts')).toContainText('260');
      await expect(detail.locator('.training-active-price')).toContainText('280');
      await detail.locator('label:has(input[value=monthly])').click();
      await expect(detail.locator('.plan-facts')).not.toContainText('260');
      await expect(detail.locator('.training-active-price')).toContainText('25');
      await detail.locator('.favorite-product').click();
      await page.goto('/favorites');
      await expect(page.locator('.training-card-link')).toHaveAttribute('href', /plan=monthly$/);
      await page.locator('.training-card-link').click();
      if (configured) {
        await detail.locator('.purchase-primary').click();
        const line = page.locator('.cart-drawer.open .cart-line').first();
        await expect(line.locator('.cart-line-name')).toHaveAttribute('href', /plan=monthly$/);
        await expect(line.locator('.cart-line-price')).toContainText('25');
      } else {
        await expect(detail.locator('.purchase-primary')).toBeDisabled();
        await expect(detail.getByTestId('training-payment-unavailable')).toBeVisible();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width + 1,
      );
    });
  }

test('source previews and academy destinations lead to published content', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL, 'ar', 390);
  await page.goto('/online-training');
  await expect(page.locator('.training-card-play')).toHaveCount(0);
  const previews = page.locator('.academy-preview-index');
  await previews.locator('summary').click();
  await expect(previews.locator('.text-program')).toHaveCount(5);
  await expect(previews.locator('img')).toHaveCount(0);
  await previews.locator('.training-card-link').first().click();
  await expect(page.locator('.training-delivery-note')).toBeVisible();
  await expect(page.locator('.purchase-primary')).toHaveCount(0);
  for (const [path, type] of [
    ['coaches', 'coaching'],
    ['events', 'event'],
  ]) {
    await page.goto('/' + path);
    await expect(page.locator('main h1')).toBeVisible();
    const link = page.locator(`main a[href="/contact?type=${type}"]`);
    await link.click();
    await expect(
      page
        .locator('select')
        .filter({ has: page.locator(`option[value="${type}"]`) })
        .first(),
    ).toHaveValue(type);
  }
  await page.goto('/about');
  await page.locator('.story-index a[href="/programs"]').click();
  await page.locator('.court-program-groups button').nth(3).click();
  await expect(page.locator('.court-program-card')).toHaveCount(4);
  await page.locator('.court-program-card .program-card-link').first().click();
  await expect(page.locator('.inquiry-tag')).toHaveText('التسجيل الحضوري قريبًا');
  await page.goBack();
  await expect(page.locator('.court-program-card')).toHaveCount(4);
});

test('all published training and on-court program pages render their actual photographs', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90000);
  await setup(page, baseURL, 'en', 768);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const [path, title] of [
    ...onlineTraining.map((p) => ['/online-training/' + p.slug, p.title.en]),
    ...programs.filter((p) => p.enabled).map((p) => ['/programs/' + p.slug, p.name.en]),
  ]) {
    await page.goto(path);
    await expect(page.locator('main h1')).toHaveText(title);
    await expect
      .poll(() => page.locator('.detail-media img').evaluate((el) => el.naturalWidth))
      .toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
});

test('desktop filters and dinar savings agree with the selected plan', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL, 'ar', 1440);
  await page.addInitScript(() => localStorage.setItem('lha-display-currency:guest', '"LYD"'));
  await page.goto('/online-training');
  await page
    .locator('.training-filter-options')
    .nth(1)
    .getByRole('button', { name: '3 أشهر', exact: true })
    .click();
  const base = page.locator('.training-discovery [data-training=bodyweight-work]');
  await expect(base.locator('.training-card-tier')).toHaveCount(1);
  await base.locator('.training-card-tier').click();
  const selected = page.locator('.training-purchase-option.active');
  await expect(selected).toContainText('د.ل');
  await expect(selected).not.toContainText('$');
  const values = await selected
    .locator('.price-was,.price-now,.option-saving bdi')
    .allTextContents();
  const [now, before, saving] = values.map((v) =>
    Number(v.match(/[\d,.]+/)[0].replaceAll(',', '')),
  );
  expect(before - now).toBe(saving);
  await expect(page.locator('.training-active-price .price-now')).toHaveText(
    await selected.locator('.price-now').innerText(),
  );
  await page.goBack();
  await expect(
    page
      .locator('.training-filter-options')
      .nth(1)
      .getByRole('button', { name: '3 أشهر', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});
