import { expect, test } from '@playwright/test';

async function dismissCookie(page) {
  const cookie = page.locator('.cookie-banner .btn-secondary').first();
  if (await cookie.isVisible()) await cookie.click();
}

for (const [locale, width] of [
  ['en', 320],
  ['ar', 390],
  ['en', 1440],
  ['ar', 1440],
]) {
  test(`${locale} ${width}px: home, programs, gear and bag keep a clear visual hierarchy`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 860 });
    await page.addInitScript((lang) => localStorage.setItem('lha-language', lang), locale);
    await page.goto('/');
    await dismissCookie(page);
    const main = page.locator('main');
    const hero = main.locator('.home-v2-hero');
    await expect(hero.locator('a[href="/online-training"]')).toBeVisible();
    await expect(hero.locator('a[href="/shop"]')).toBeVisible();
    await hero.locator('a[href="/online-training"]').click();
    await expect(page).toHaveURL(/\/online-training$/);
    await expect(main.locator('.page-hero--journey h1')).toBeVisible();
    await expect(main.locator('.training-discovery .training-card').first()).toBeVisible();
    if (width < 768) {
      const height = (await main.locator('.page-hero--journey').boundingBox()).height;
      expect(height).toBeLessThan(350);
    }
    const base = main.locator('.training-card-link[href="/online-training/bodyweight-work"]');
    await base.first().click();
    await expect(main.locator('.journey-detail-hero h1')).toBeVisible();
    await expect(main.locator('.training-active-price')).toBeVisible();
    await page.goto('/programs');
    const cta = main.locator('.page-hero-actions a[href="/online-training"]');
    await expect(cta).toBeVisible();
    expect((await cta.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.goto('/shop/clothing');
    await expect(main.locator('.page-hero--journey h1')).toBeVisible();
    await expect(main.locator('.shop-category-scroll')).toBeVisible();
    await page.goto('/cart');
    await expect(main.locator('.page-hero--journey h1')).toBeVisible();
    await expect(main.locator('.cart-journey a[href="/shop"]')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width + 2,
    );
  });
}

test('bag and drawer use canonical catalog links and display obsolete lines without links', async ({
  page,
}) => {
  const items = [
    {
      key: 'known',
      type: 'training',
      slug: 'bodyweight-work',
      purchaseOption: 'three-months',
      href: '/old-flyer',
      name: { en: 'Known tier', ar: 'خطة' },
      price: 40,
      quantity: 1,
    },
    {
      key: 'old',
      type: 'product',
      slug: 'obsolete-item',
      href: '/retired-offer',
      name: { en: 'Old entry', ar: 'قديم' },
      price: 10,
      quantity: 1,
    },
  ];
  await page.addInitScript(
    (bag) => localStorage.setItem('lha-cart:guest', JSON.stringify(bag)),
    items,
  );
  await page.goto('/cart');
  await dismissCookie(page);
  const trainingPath = '/online-training/bodyweight-work?plan=three-months';
  const bag = page.locator('main .cart-journey');
  await expect(bag.getByRole('link', { name: 'Known tier' }).last()).toHaveAttribute(
    'href',
    trainingPath,
  );
  await expect(bag.getByRole('link', { name: 'Old entry' })).toHaveCount(0);
  await expect(bag.getByText('Old entry')).toBeVisible();
  await page.locator('.cart-btn').click();
  const drawer = page.locator('.cart-drawer.open');
  await expect(drawer.getByRole('link', { name: 'Known tier' }).last()).toHaveAttribute(
    'href',
    trainingPath,
  );
  await expect(drawer.getByRole('link', { name: 'Old entry' })).toHaveCount(0);
  await expect(drawer.getByText('Old entry')).toBeVisible();
});

test('first-visit Arabic training call to action is visible above the consent prompt', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('lha-language', 'ar'));
  await page.goto('/online-training');
  const button = page.getByRole('link', { name: 'شوف برامج التدريب' });
  const consent = page.locator('.cookie-banner');
  await expect(button).toBeInViewport();
  await expect(consent).toBeVisible();
  const primary = await button.boundingBox();
  const banner = await consent.boundingBox();
  expect(primary.y + primary.height).toBeLessThanOrEqual(banner.y);
  await button.click();
  await expect(page).toHaveURL(/#training-plans$/);
  await expect(page.locator('#training-plans h2')).toBeInViewport();
  await expect(consent).toBeVisible();
});

test('cold Arabic detail exposes the selected program and price even when the cover does not load', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('lha-language', 'ar'));
  await page.route('**/images/training/bodyweight-work*', (route) => route.abort());
  await page.goto('/online-training/bodyweight-work?plan=three-months');
  const title = page.locator('main h1');
  const amount = page.locator('.training-active-price');
  const banner = page.locator('.cookie-banner');
  await expect(title).toContainText('LHA Base');
  await expect(amount).toContainText('40');
  await expect(banner).toBeVisible();
  const price = await amount.boundingBox();
  const consent = await banner.boundingBox();
  expect(price.y + price.height).toBeLessThanOrEqual(consent.y);
  expect((await title.boundingBox()).y).toBeLessThan(
    (await page.locator('.detail-media').first().boundingBox()).y,
  );
});
