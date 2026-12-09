import { expect, test } from '@playwright/test';

for (const lang of ['en', 'ar']) {
  for (const width of [320, 390, 1440]) {
    test(`search results and filters · ${lang} · ${width}px`, async ({ page, baseURL }) => {
      const ar = lang === 'ar';
      const mobile = width <= 720;
      const origin = new URL(baseURL).origin;
      await page.setViewportSize({ width, height: 844 });
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/'))
          return route.fulfill({ json: { configured: false, variants: [] } });
        return route.continue();
      });
      await page.addInitScript((language) => localStorage.setItem('lha-language', language), lang);
      await page.goto('/search?q=tee');
      const facets = page.locator('.search-facets');
      const toggle = page.locator('.search-filter-toggle');
      const white = facets.getByLabel(ar ? 'أبيض' : 'White', { exact: true });
      const clear = facets.locator('.filter-head button');
      const result = page.locator('.product-card-name').first();
      await expect(result).toBeVisible();
      if (mobile) {
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(white).toBeHidden();
        const position = await page.locator('.search-results .shop-count').boundingBox();
        const consent = await page.locator('.cookie-banner').boundingBox();
        expect(position.y + position.height).toBeLessThan(consent?.y ?? 844);
        await toggle.focus();
        await toggle.press('Enter');
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(toggle).toBeFocused();
      } else {
        await expect(toggle).toBeHidden();
      }
      const unfiltered = await page.locator('.search-results .shop-count').innerText();
      await white.check();
      await expect(page).toHaveURL(/color=White/);
      await expect(page.locator('.search-results .shop-count')).not.toHaveText(unfiltered);
      if (mobile) {
        await expect(toggle).toHaveText(/\(1\)/);
        await toggle.press('Space');
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(white).toBeHidden();
        await page.reload();
        await expect(toggle).toHaveText(/\(1\)/);
        await toggle.press('Enter');
      }
      await expect(white).toBeChecked();
      await clear.click();
      await expect(page).toHaveURL(/\/search\?q=tee$/);
      await expect(page.locator('.search-results .shop-count')).toHaveText(unfiltered);
    });
  }
}
