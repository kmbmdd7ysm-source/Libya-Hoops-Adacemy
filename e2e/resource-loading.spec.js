import { test, expect } from '@playwright/test';

for (const [width, dpr] of [
  [390, 3],
  [767, 2],
  [768, 1],
  [960, 1],
]) {
  test(
    'loads only the displayed hero poster at ' + width + 'px and ' + dpr + 'x',
    async ({ browser, baseURL }) => {
      const page = await browser.newPage({
        viewport: { width, height: 844 },
        deviceScaleFactor: dpr,
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
      });
      try {
        const requested = [];
        page.on('request', (r) => {
          const path = new URL(r.url()).pathname;
          if (path.startsWith('/media/hero/')) requested.push(path);
        });
        await page.route('**/api/**', (r) =>
          r.fulfill({ json: { user: null, ok: true, usdToLydRate: 9 } }),
        );
        await page.goto(new URL('/', baseURL).href);
        const poster = page.locator('.hero-poster');
        await expect(poster).toBeVisible();
        const src = await poster.evaluate(async (img) => {
          await img.decode();
          return new URL(img.currentSrc).pathname;
        });
        expect(src).toBe('/media/hero/lha-hero-poster' + (width <= 767 ? '-mobile' : '') + '.webp');
        expect(requested).toEqual([src]);
        // Vite preview serves directory indexes with a trailing slash.
        await page.goto(new URL('/about/', baseURL).href);
        await expect(page.locator('head link[rel="preload"][href*="lha-hero-poster"]')).toHaveCount(
          0,
        );
      } finally {
        await page.close();
      }
    },
  );
}

test('generated account and checkout entry points use private metadata and no homepage media', async ({
  request,
  baseURL,
}) => {
  for (const path of [
    '/account',
    '/orders',
    '/order-tracking',
    '/cart',
    '/checkout',
    '/checkout/cancelled',
    '/checkout/success',
    '/compare',
    '/favorites',
    '/search',
  ]) {
    const res = await request.get(new URL(path + '/', baseURL).href);
    expect(res.ok()).toBe(true);
    const html = await res.text();
    expect(html).toContain('name="robots" content="noindex, nofollow"');
    expect(html).toContain('rel="canonical" href="https://www.libyahoopsacademy.com' + path + '"');
    expect(html).not.toContain('lha-hero-poster');
  }
});
