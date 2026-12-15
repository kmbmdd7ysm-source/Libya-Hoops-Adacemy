import { test, expect } from '@playwright/test';

async function newVisit(browser, baseURL, width) {
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/**', (r) =>
    r.fulfill({ json: { user: null, ok: true, usdToLydRate: 9 } }),
  );
  const url = new URL('/', baseURL).href;
  return { context, page, errors, url };
}

for (const width of [390, 1440]) {
  test(
    'first visit keeps actions during a slow app download at ' + width + 'px',
    async ({ browser, baseURL }) => {
      const { context, page, errors, url } = await newVisit(browser, baseURL, width);
      let resume;
      const ready = new Promise((resolve) => {
        resume = resolve;
      });
      try {
        await page.route(/\/assets\/index-[\w-]+\.(?:js|css)$/, async (route) => {
          await ready;
          await route.continue();
        });
        await page.goto(url, { waitUntil: 'commit' });
        await expect(page.locator('#root[data-home-start] .site-header')).toBeVisible();
        const hero = page.locator('.hero-title');
        const originalHeading = await hero.elementHandle();
        const originalAction = await page
          .locator('.home-v2-hero-actions a[href="/shop"]')
          .elementHandle();
        const position = await hero.boundingBox();
        const overlay = () =>
          page
            .locator('.hero-media')
            .evaluate((node) => getComputedStyle(node, '::after').backgroundImage);
        const firstOverlay = await overlay();
        expect(firstOverlay).not.toBe('none');
        await expect(page.locator('.home-v2-hero-actions a[href="/shop"]')).toBeVisible();
        await page.locator('.cookie-buttons .btn-secondary').click();
        if (width === 390) await page.locator('.mobile-more-action').click();
        else await page.locator('.desktop-utilities select').selectOption('LYD');
        resume();
        await expect(page.locator('.site-header[data-hydrated="true"]')).toBeVisible();
        await expect(page.locator('.cookie-banner')).toHaveCount(0);
        await expect
          .poll(() =>
            page.evaluate(() => JSON.parse(localStorage.getItem('lha-cookie-consent'))?.analytics),
          )
          .toBe(false);
        if (width === 390) {
          await expect(page.locator('.mobile-menu.open')).toBeVisible();
          await expect(page.locator('.mobile-menu-head button')).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(page.locator('.mobile-menu.open')).toHaveCount(0);
          await expect(page.locator('.mobile-more-action')).toBeFocused();
        } else {
          await expect(page.locator('.desktop-utilities select')).toHaveValue('LYD');
          await expect
            .poll(() => page.evaluate(() => localStorage.getItem('lha-display-currency:guest')))
            .toBe('"LYD"');
        }
        await expect(page.locator('#home-first')).toHaveCount(0);
        await expect(page.locator('.site-header')).toHaveCount(1);
        // A discarded hydration boundary can recreate identical-looking markup
        // while dropping focus or a pending interaction on the original node.
        expect(await hero.evaluate((node, original) => node === original, originalHeading)).toBe(
          true,
        );
        expect(
          await page
            .locator('.home-v2-hero-actions a[href="/shop"]')
            .evaluate((node, original) => node === original, originalAction),
        ).toBe(true);
        await expect.poll(() => hero.boundingBox()).toEqual(position);
        expect(await overlay()).toBe(firstOverlay);
        expect(errors).toEqual([]);
      } finally {
        resume();
        await context.close();
      }
    },
  );
}

test('saved Arabic and consent take precedence when the optional starter is missing', async ({
  browser,
  baseURL,
}) => {
  const { context, page, url, errors } = await newVisit(browser, baseURL, 390);
  try {
    await page.addInitScript(() => {
      localStorage.setItem('lha-language', 'ar');
      localStorage.setItem('lha-cookie-consent', '{"analytics":false}');
    });
    await page.route('**/home-start.js', (r) => r.abort());
    await page.goto(url);
    await expect(page.locator('.site-header[data-hydrated=true]')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('.cookie-banner')).toHaveCount(0);
    await expect(page.locator('.hero-title')).toContainText('طوّر');
    await expect(page.locator('#home-sheet')).toHaveAttribute('media', 'all');
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

for (const width of [390, 1440]) {
  test(
    'home keeps early scroll and menus before full CSS at ' + width + 'px',
    async ({ browser, baseURL }) => {
      const { context, page, errors, url } = await newVisit(browser, baseURL, width);
      let resumeApp, resumeStyles;
      const app = new Promise((resolve) => {
        resumeApp = resolve;
      });
      const styles = new Promise((resolve) => {
        resumeStyles = resolve;
      });
      try {
        await page.route(/\/assets\/index-[\w-]+\.(?:js|css)$/, async (route) => {
          await (route.request().url().endsWith('.css') ? styles : app);
          await route.continue();
        });
        await page.goto(url, { waitUntil: 'commit' });
        await expect(page.locator('#root[data-home-start] .site-header')).toBeVisible();
        await page.evaluate(() => window.scrollTo({ top: 380, behavior: 'instant' }));
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(380);
        resumeApp();
        await expect(page.locator('.site-header[data-hydrated="true"].scrolled')).toBeVisible();
        // The compact header can adjust the anchor by its own small height change.
        expect(Math.abs((await page.evaluate(() => window.scrollY)) - 380)).toBeLessThan(25);
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await expect(page.locator('.site-header.scrolled')).toHaveCount(0);
        if (width === 390) await page.locator('.mobile-more-action').click();
        else await page.locator('.nav-mega-wrap .nav-link').hover();
        const menu = page.locator(width === 390 ? '.mobile-menu.open' : '.mega-menu.open');
        await expect(menu).toBeVisible();
        await expect(menu).toBeInViewport();
        await expect(page.locator('#home-first')).toHaveCount(1);
        const bounds = await menu.boundingBox();
        resumeStyles();
        await expect(page.locator('#home-first')).toHaveCount(0);
        await expect.poll(() => menu.boundingBox()).toEqual(bounds);
        expect(errors).toEqual([]);
      } finally {
        resumeApp();
        resumeStyles();
        await context.close();
      }
    },
  );
}
