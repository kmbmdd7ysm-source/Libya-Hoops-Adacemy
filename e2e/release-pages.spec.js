import { expect, test } from '@playwright/test';

for (const lang of ['en', 'ar'])
  for (const width of [320, 390, 768, 1440]) {
    test(`unreleased sections, previews and ordinary empty results · ${lang} · ${width}`, async ({
      page,
    }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript((value) => {
        localStorage.setItem('lha-language', value);
        localStorage.setItem('lha-cookie-consent', '{}');
      }, lang);
      for (const [path, topic] of [
        ['coaches', 'coaching'],
        ['events', 'event'],
      ]) {
        await page.goto('/' + path);
        const hero = page.locator('.release-hero');
        await expect(hero.locator('h1')).toBeVisible();
        await expect(page.locator('.announcement-bar a')).toHaveAttribute(
          'href',
          '/online-training',
        );
        await expect(page.locator('head link[rel=canonical]')).toHaveCount(1);
        await expect(hero.locator('.release-status')).toHaveText(
          lang === 'ar' ? 'قريباً' : 'Coming soon',
        );
        await expect
          .poll(() => hero.locator('img').evaluate((el) => el.naturalWidth))
          .toBeGreaterThan(0);
        await expect(hero.locator('.release-primary')).toHaveAttribute('href', '/online-training');
        const formats = page.locator('.release-preview .release-format');
        const expected =
          path === 'coaches'
            ? ['private-training', 'small-group-training', 'team-training']
            : ['camps-and-clinics'];
        await expect(formats).toHaveCount(expected.length);
        for (const [i, slug] of expected.entries()) {
          await expect(formats.nth(i)).toHaveAttribute('href', '/programs/' + slug);
          await expect(formats.nth(i).getByRole('heading')).toBeVisible();
        }
        await expect(page.locator('.coach-card, .event-card')).toHaveCount(0);
        await hero.locator('.release-secondary').click();
        await expect(
          page
            .locator('select')
            .filter({ has: page.locator(`option[value="${topic}"]`) })
            .first(),
        ).toHaveValue(topic);
        await page.goBack();
        await expect(hero).toBeVisible();
      }
      for (const sub of ['balls', 'hats', 'towels', 'sleeves-and-armbands', 'other']) {
        await page.goto('/shop/accessories/' + sub);
        await expect(page.locator('.release-hero h1')).toBeVisible();
        await expect(page.locator('.release-primary')).toHaveAttribute('href', '/shop/accessories');
        await expect(page.locator('.release-hero img')).toBeVisible();
        await expect
          .poll(() => page.locator('.release-hero img').evaluate((el) => el.naturalWidth))
          .toBeGreaterThan(0);
        await expect(page.locator('.shop-count,.product-card')).toHaveCount(0);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        ).toBeLessThanOrEqual(1);
      }
      await page.goto('/programs');
      await page.locator('.release-primary').click();
      await expect(page.locator('#court-programs')).toBeInViewport();
      await expect(page.locator('.court-program-card')).toHaveCount(12);
      for (const path of [
        '/shop/accessories/bags',
        '/shop/clothing/fleece-sets',
        '/shop/clothing/hoodies',
        '/shop/clothing/pants',
      ]) {
        await page.goto(path);
        await page.locator('.release-primary').click();
        await expect(page.locator('#collection-products')).toBeInViewport();
        await expect(page.locator('.product-card').first()).toBeVisible();
      }
      await page.goto('/shop/clothing/socks');
      await expect(page.locator('.product-card').first()).toBeVisible();
      await expect(page.locator('.release-hero')).toHaveCount(0);
      await page.goto('/shop/clothing/t-shirts?size=missing-size');
      await page.locator('.shop-main .empty-state button').click();
      await expect(page.locator('.product-card').first()).toBeVisible();
      await page.goto('/shop/accessories/does-not-exist');
      await expect(page.locator('.notfound-code')).toHaveText('404');
    });
  }

test('small-screen artwork can fall back to the wide image and missing photos keep readable actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('lha-cookie-consent', '{}'));
  await page.route('**/courtside-bench-mobile.webp', (route) => route.abort());
  await page.goto('/shop/accessories/hats');
  const img = page.locator('.release-hero img');
  await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
  expect(await img.evaluate((el) => el.currentSrc)).toMatch(/courtside-bench\.webp$/);
  await page.route('**/images/programs/membership*.webp', (route) => route.abort());
  await page.goto('/coaches');
  await expect(page.locator('.release-hero h1')).toBeVisible();
  await expect(page.locator('.release-primary')).toBeVisible();
  await page.locator('.release-secondary').click();
  await expect(page).toHaveURL(/type=coaching/);
});

test('Arabic release actions fit the narrowest viewport when type is doubled', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 710 });
  await page.addInitScript(() => {
    localStorage.setItem('lha-language', 'ar');
    localStorage.setItem('lha-cookie-consent', '{}');
  });
  await page.goto('/shop/accessories/sleeves-and-armbands');
  const primary = page.locator('.release-primary');
  await expect(primary).toBeVisible();
  await page.addStyleTag({ content: 'html {font-size:200% !important}' });
  await page.evaluate(() => document.fonts.ready);
  const bounds = await primary.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  await primary.focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.release-secondary')).toBeFocused();
});

test('footer and header navigation announce the current page after lazy rendering and translation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('lha-cookie-consent', '{}'));
  await page.goto('/events');
  await expect(page.locator('#route-announcer')).toHaveText('Academy events');
  await page.locator('footer a[href="/coaches"]').click();
  await expect(page.locator('#route-announcer')).toHaveText('Our coaches');
  await expect(page.locator('main h1')).toBeFocused();
  await page.locator('.desktop-nav a[href="/shop"]').press('ArrowDown');
  await page.locator('#shop-mega-menu a[href="/shop/accessories/hats"]').click();
  await expect(page.locator('#route-announcer')).toHaveText('Hats');
  await page.getByRole('button', { name: 'العربية', exact: true }).click();
  await expect(page.locator('#route-announcer')).toHaveText('قبعات');
  await page.goBack();
  await expect(page.locator('#route-announcer')).toHaveText('مدرّبو الأكاديمية');
  await expect(page.locator('footer a[href$="/socks"]')).toHaveCount(1);
});
