import { test, expect } from '@playwright/test';

const widths = [320, 390, 768, 1440];
const paths = [
  { id: 'digital', href: '/online-training' },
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

test('home shows verified offers, no empty coaching or expired event placeholders', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('.home-deferred-anchor').scrollIntoViewIfNeeded();
  await expect(page.locator('.home-v2-deferred')).toBeVisible();
  await expect(page.locator('.home-v2-deferred .program-card')).toHaveCount(0);
  await expect(page.locator('.home-v2-deferred .training-card').first()).toBeVisible();
  await expect(page.locator('.home-v2-deferred .product-card').first()).toBeVisible();
  // A new collection can be featured in source data while not yet available to buy.
  // Homepage merchandising must never surface that as the main shopping offer.
  await expect(page.locator('.home-v2-deferred .product-card .quick-add')).toHaveCount(4);
  await expect(page.locator('.home-v2-deferred .product-card .status-pill')).toHaveCount(0);
  await expect(page.locator('.home-v2-deferred .coach-card')).toHaveCount(0);
  await expect(page.locator('.home-v2-deferred .event-card')).toHaveCount(0);
  await expect(page.getByText(/Coach profiles will appear here soon/i)).toHaveCount(0);
});

test('390px hero downloads its approved film only on request and can pause it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 860 });
  const requests = [];
  page.on('request', (request) => {
    if (request.url().includes('/media/hero/lha-hero.mp4')) requests.push(request.url());
  });
  await page.goto('/');
  const cookie = page.locator('.cookie-banner .btn-secondary').first();
  if (await cookie.isVisible()) await cookie.click();
  const control = page.getByRole('button', { name: 'Watch the film' });
  const video = page.locator('.home-v2-hero video');
  await expect(control).toBeVisible();
  await expect(video).not.toHaveAttribute('src', /.*/);
  expect(requests).toEqual([]);
  await control.click();
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  const pause = page.getByRole('button', { name: 'Pause film' });
  await expect(pause).toBeVisible({ timeout: 15000 });
  await expect(video).toHaveClass(/is-visible/);
  await expect(video).toHaveJSProperty('paused', false);
  await pause.click();
  await expect(control).toBeVisible();
  await expect(video).toHaveJSProperty('paused', true);
});

test('reduced motion keeps the poster and does not download film without consent', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.home-v2-hero .hero-poster')).toBeVisible();
  await expect(page.locator('.home-v2-hero video')).not.toHaveAttribute('src', /.*/);
  await expect(page.getByRole('button', { name: 'Watch the film' })).toBeVisible();
});

test('failed film keeps the poster and lets Arabic visitors retry while links remain visible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 860 });
  await page.addInitScript(() => localStorage.setItem('lha-language', 'ar'));
  await page.route('**/media/hero/lha-hero.mp4', (route) => route.abort());
  await page.goto('/');
  const cookie = page.locator('.cookie-banner .btn-secondary').first();
  if (await cookie.isVisible()) await cookie.click();
  await page.getByRole('button', { name: 'شوف الفيديو' }).click();
  await expect(page.getByRole('button', { name: 'جرّب تشغيل الفيديو من جديد' })).toBeVisible();
  await expect(page.locator('.home-v2-hero .hero-film-error')).toContainText('الفيديو ما اشتغلش');
  await expect(page.locator('.home-v2-hero .hero-poster')).toBeVisible();
  await expect(
    page.locator('.home-v2-hero .hero-actions a[href="/online-training"]'),
  ).toBeVisible();
  await expect(page.locator('.home-v2-hero .hero-actions a[href="/shop"]')).toBeVisible();
});
