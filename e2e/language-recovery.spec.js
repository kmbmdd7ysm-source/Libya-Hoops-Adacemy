import { expect, test } from '@playwright/test';

test('a newer selection in another tab wins during home hydration and survives direct navigation', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
  });
  const home = await context.newPage();
  const other = await context.newPage();
  const errors = [];
  home.on('pageerror', (e) => errors.push(e.message));
  const release = Promise.withResolvers();
  try {
    await context.route('**/api/**', (route) => route.fulfill({ json: { user: null } }));
    await home.route(
      /\/assets\/index-[\w-]+\.js$/,
      async (route) => {
        await release.promise;
        await route.continue();
      },
      { times: 1 },
    );
    await home.goto(new URL('/', baseURL).href, { waitUntil: 'commit' });
    await expect(home.locator('#root[data-home-start] .lang-text-btn')).toBeVisible();
    await other.goto(new URL('/faq', baseURL).href);
    const change = other.locator('.lang-text-btn');
    await change.click();
    await expect(other.locator('html')).toHaveAttribute('lang', 'ar');
    release.resolve();
    await expect(home.locator('.site-header[data-hydrated=true] .lang-text-btn')).toHaveText(
      'English',
    );
    await expect(home.locator('html')).toHaveAttribute('dir', 'rtl');
    await change.click();
    await expect(home.locator('html')).toHaveAttribute('dir', 'ltr');
    await change.click();
    await change.click();
    await change.click();
    await expect(home.locator('html')).toHaveAttribute('lang', 'ar');
    // Check that the deep link really loaded in Arabic before reloading it.
    // A document load event alone can precede the initial session request.
    const deepSession = home.waitForResponse('**/api/customer?action=session');
    await home.goto(new URL('/contact', baseURL).href);
    expect(await (await deepSession).json()).toEqual({ user: null });
    await expect(home.locator('main input[type=email]').first()).toBeVisible();
    await expect(home.locator('html')).toHaveAttribute('lang', 'ar');
    await home.reload();
    await expect(home.locator('main input[type=email]').first()).toBeVisible();
    await expect(home.locator('#root')).toHaveAttribute('dir', 'rtl');
    await expect(home.locator('.lang-text-btn')).toHaveText('English');
    expect(errors).toEqual([]);
  } finally {
    release.resolve();
    await context.close();
  }
});

test('a denied local preference write survives a same-tab reload and direct deep link', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/**', (route) => route.fulfill({ json: { user: null } }));
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key === 'lha-language')
        throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.goto('/contact');
  await page.locator('.lang-text-btn').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('dir', 'rtl');
  await page.goto('/faq');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('.lang-text-btn')).toHaveText('English');
});
