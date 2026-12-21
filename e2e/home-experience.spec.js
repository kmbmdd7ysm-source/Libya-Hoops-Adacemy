import { test, expect } from '@playwright/test';

const widths = [320, 390, 768, 1440];
const paths = [
  { id: 'digital', href: '/online-training#training-goals' },
  { id: 'culture', href: '/shop' },
];

for (const width of widths) {
  for (const lang of ['en', 'ar']) {
    test(`homepage routes, imagery and geometry: ${width}px / ${lang}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('lha-language', value), lang);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
      await expect(page.locator('.home-v2-hero h1')).toBeVisible();
      await expect(page.locator('.home-v2-hero-actions a[href="/online-training"]')).toBeVisible();
      await expect(page.locator('.home-v2-hero-actions a[href="/shop"]')).toBeVisible();

      const section = page.locator('#home-paths');
      await section.scrollIntoViewIfNeeded();
      await expect(section.locator('.home-v2-path')).toHaveCount(2);
      for (const path of paths) {
        const card = section.locator(`.home-v2-path[data-path="${path.id}"]`);
        await expect(card).toHaveAttribute('href', path.href);
        await card.scrollIntoViewIfNeeded();
        await expect(card.locator('img')).toHaveJSProperty('complete', true);
        expect(await card.locator('img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      }

      const overflow = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.width + 2);
    });
  }
}

test('Train by goal opens the keyboard-accessible goal controls and preserves deep links', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('lha-cookie-consent', '{}'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const link = page.getByRole('link', { name: 'Train by goal' });
  const goals = page.locator('#training-goals');
  await expect(page.locator('.site-header')).toHaveAttribute('data-hydrated', 'true');
  for (const visit of ['first', 'cached']) {
    if (visit === 'cached') await page.goBack();
    await link.press('Enter');
    await expect(page).toHaveURL(/\/online-training#training-goals$/);
    await expect(goals).toBeFocused();
    await expect(goals).toHaveCSS('outline-style', 'none');
    await expect(goals).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Tab');
    await expect(goals.getByRole('button', { name: 'All Training' })).toBeFocused();
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('lha-language', 'ar'));
  await page.goto('/online-training?goal=skills&duration=4w#training-goals');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(goals).toBeFocused();
  await expect(goals).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  const goal = goals.getByRole('combobox', { name: 'هدف التدريب' });
  await expect(goal).toBeFocused();
  await expect(goal).toHaveValue('skills');
  await expect(page.locator('select[name="duration"]')).toHaveValue('4w');
  await expect(page.locator('link[rel="canonical"][data-rh]')).toHaveAttribute(
    'href',
    /\/online-training$/,
  );
});

test('home shows verified offers, no empty coaching or expired event placeholders', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('.home-deferred-anchor').scrollIntoViewIfNeeded();
  const edition = page.locator('.home-edition');
  await expect(edition.locator('.edition-plan').first()).toBeVisible();
  const products = edition.locator('.edition-gear .product-card');
  await expect(products).toHaveCount(4);
  for (const product of await products.all()) {
    await expect(product.locator('.product-card-name')).toHaveAttribute('href', /^\/products\//);
    await expect(product.locator('.price')).toBeVisible();
  }
  await expect(edition.locator('.coach-card, .event-card')).toHaveCount(0);
});

test('390px hero loads the muted inline film behind the primary links', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const filmRequest = page.waitForRequest('**/media/hero/lha-hero.mp4*');
  await page.goto('/');
  await filmRequest;
  const video = page.locator('.home-v2-hero video');
  const poster = await page.locator('.hero-poster').evaluate((image) => image.currentSrc);
  expect(poster).toMatch(/lha-hero-poster-mobile\.webp$/);
  await expect(video).toHaveJSProperty('poster', poster);
  await expect(video).toHaveJSProperty('muted', true);
  await expect(video).toHaveJSProperty('playsInline', true);
  await expect(video).toHaveJSProperty('controls', false);
  await expect(page.locator('.home-v2-hero button')).toHaveCount(0);
  await expect(page.locator('.home-v2-hero-actions a[href="/online-training"]')).toBeVisible();
});

test('reduced motion keeps the poster without downloading the film', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const requests = [];
  page.on('request', (request) => {
    if (request.url().includes('/media/hero/lha-hero.mp4')) requests.push(request.url());
  });
  await page.goto('/');
  await expect(page.locator('.site-header')).toHaveAttribute('data-hydrated', 'true');
  await expect(page.locator('.home-v2-hero .hero-poster')).toBeVisible();
  await expect(page.locator('.home-v2-hero video')).not.toHaveAttribute('src', /.+/);
  expect(requests).toEqual([]);
});

test('failed film keeps the Arabic poster and both destinations visible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 860 });
  await page.addInitScript(() => localStorage.setItem('lha-language', 'ar'));
  await page.route('**/media/hero/lha-hero.mp4*', (route) => route.abort());
  const failure = page.waitForEvent('requestfailed', (request) =>
    request.url().includes('/media/hero/lha-hero.mp4'),
  );
  await page.goto('/');
  await failure;
  const hero = page.locator('.home-v2-hero');
  await expect(hero.locator('video')).not.toHaveClass(/is-visible/);
  await expect(hero.locator('.hero-poster')).toBeVisible();
  await expect(hero.locator('a[href="/online-training"]')).toBeVisible();
  await expect(hero.locator('a[href="/shop"]')).toBeVisible();
});

for (const lang of ['en', 'ar']) {
  test(`route titles announce without a box and fields retain keyboard focus · ${lang}`, async ({
    page,
  }) => {
    await page.addInitScript((value) => {
      localStorage.setItem('lha-language', value);
      localStorage.setItem('lha-cookie-consent', '{}');
    }, lang);
    await page.goto('/contact');
    await expect(page.locator('#contact-form')).toBeVisible();
    const field = page.locator('#contact-form .field input:visible').first();
    await page.keyboard.press('Tab');
    await field.focus();
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS('outline-style', 'solid');
    await expect(field).toHaveCSS('outline-width', '2px');
    await expect(field).toHaveCSS('box-shadow', 'none');
    await expect(field).toHaveCSS('outline-offset', '-2px');
    const brand = page.locator('header a.brand:visible').first();
    await brand.focus();
    await brand.press('Enter');
    const heading = page.locator('.home-v2-hero h1');
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS('outline-style', 'none');
    await expect(page.locator('#route-announcer')).toHaveText(/\S/);
    const shop = page.locator('.home-v2-hero-actions a[href="/shop"]');
    await shop.focus();
    await expect(shop).toHaveCSS('outline-style', 'solid');
    await shop.press('Enter');
    const title = page.locator('main h1').first();
    await expect(title).toBeFocused();
    await expect(title).toHaveCSS('outline-style', 'none');
    await expect(page.locator('#route-announcer')).toHaveText(/\S/);
  });
}
