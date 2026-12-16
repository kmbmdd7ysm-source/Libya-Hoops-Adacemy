import { expect, test } from '@playwright/test';

test('the bag can recover a failed module without reloading or clearing a draft', async ({
  page,
}) => {
  const attempts = [];
  await page.route('**/api/**', (route) => route.fulfill({ json: { user: null } }));
  await page.route(/\/assets\/CartDrawer-[\w-]+\.js(?:\?.*)?$/, (route) => {
    attempts.push(route.request().url());
    return attempts.length === 1 ? route.abort('internetdisconnected') : route.continue();
  });
  await page.addInitScript(() => {
    localStorage.setItem('lha-cookie-consent', '{"analytics":false}');
  });
  await page.goto('/contact');
  const email = page.locator('main input[type=email]').first();
  await email.fill('draft@academy.invalid');
  const original = await email.elementHandle();
  await page.locator('.site-header .cart-btn').click();
  await expect(page.locator('.cart-drawer.open')).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toMatch(/\.js$/);
  expect(attempts[1]).toBe(attempts[0] + '?lha_retry=1');
  await page.keyboard.press('Escape');
  await expect(email).toHaveValue('draft@academy.invalid');
  expect(await email.evaluate((node, previous) => node === previous, original)).toBe(true);
});

test('a missing route module fails closed and recovers the same deep link on reconnect', async ({
  page,
  context,
}) => {
  let available = false;
  const requests = [];
  let documents = 0;
  page.on('request', (req) => {
    if (req.isNavigationRequest()) documents++;
  });
  await page.addInitScript(() => {
    localStorage.setItem('lha-language', 'ar');
    localStorage.setItem('lha-cookie-consent', '{}');
  });
  await page.route('**/api/**', (route) => route.fulfill({ json: { user: null } }));
  await page.route(/\/assets\/FaqPage-[\w-]+\.js(?:\?.*)?$/, (route) => {
    requests.push(route.request().url());
    return available
      ? route.continue()
      : route.fulfill({ status: 404, contentType: 'text/html', body: 'missing' });
  });
  await page.goto('/faq');
  await expect(page.locator('main .offline-page')).toBeVisible();
  await expect.poll(() => requests.length).toBe(2);
  await context.setOffline(true);
  await expect(page.locator('main .offline-page h1')).toHaveText('أنت غير متصل');
  available = true;
  await context.setOffline(false);
  await expect(page.locator('main .offline-page')).toHaveCount(0);
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page).toHaveURL(/\/faq$/);
  await expect(page.locator('#root')).toHaveAttribute('dir', 'rtl');
  expect(requests).toEqual([
    requests[0],
    requests[0] + '?lha_retry=1',
    requests[0] + '?lha_retry=2',
  ]);
  expect(documents).toBe(1);
});

test('a failed deep-link stylesheet recovers on the same asset without replacing a form', async ({
  page,
}) => {
  const requests = [];
  const failed = [];
  await page.route('**/api/**', (route) => route.fulfill({ json: { user: null } }));
  await page.addInitScript(() => {
    window.__failedSheetUrls = [];
    window.addEventListener(
      'error',
      (event) => {
        if (event.target?.rel === 'stylesheet') window.__failedSheetUrls.push(event.target.href);
      },
      true,
    );
  });
  await page.route(/\/assets\/index-[\w-]+\.css(?:\?.*)?$/, (route) => {
    const url = route.request().url();
    // WebKit can independently refetch a speculative request. Keep both
    // the original URL and first application retry unavailable.
    requests.push(url);
    if (url.endsWith('?lha_css_retry=2')) return route.continue();
    failed.push(url);
    return route.abort();
  });
  await page.goto('/contact');
  const asset = requests[0];
  expect(asset).toMatch(/\.css$/);
  await expect
    .poll(() => page.evaluate(() => window.__failedSheetUrls))
    .toContain(asset + '?lha_css_retry=1');
  expect(new Set(failed)).toEqual(new Set([asset, asset + '?lha_css_retry=1']));
  const email = page.locator('main input[type=email]').first();
  await email.fill('guest@example.invalid');
  const node = await email.elementHandle();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.styleSheets].some(
          (sheet) => sheet.href?.includes('lha_css_retry=2') && sheet.cssRules.length > 0,
        ),
      ),
    )
    .toBe(true);
  await expect(email).toHaveValue('guest@example.invalid');
  expect(await email.evaluate((current, old) => current === old, node)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  expect(requests.filter((url) => url.includes('?'))).toEqual([
    asset + '?lha_css_retry=1',
    asset + '?lha_css_retry=2',
  ]);
});

test('a failed route stylesheet is fetched again before lazy content appears', async ({ page }) => {
  const requests = [];
  await page.route('**/api/**', (route) => route.fulfill({ json: { user: null } }));
  await page.route(/\/assets\/AboutPage-[\w-]+\.css(?:\?.*)?$/, (route) => {
    const url = route.request().url();
    requests.push(url);
    return url.endsWith('?lha_css_retry=1') ? route.continue() : route.abort();
  });
  await page.goto('/about');
  await expect(page.locator('.story-cover')).toBeVisible();
  await expect(page.locator('.story-cover')).toHaveCSS('display', 'grid');
  expect(requests.at(-1)).toBe(requests[0] + '?lha_css_retry=1');
});

test('a rejected module preload and its stylesheet can recover together', async ({ page }) => {
  const requests = [];
  await page.route('**/api/**', (r) => r.fulfill({ json: { user: null } }));
  await page.route(/\/assets\/AboutPage-[\w-]+\.(?:css|js)(?:\?.*)?$/, (r) => {
    const url = new URL(r.request().url());
    requests.push(url);
    return url.search ? r.continue() : r.abort();
  });
  await page.goto('/about');
  await expect(page.locator('.story-cover')).toHaveCSS('display', 'grid');
  expect(requests.filter((u) => u.search).map((u) => u.search)).toEqual([
    '?lha_css_retry=1',
    '?lha_retry=1',
  ]);
});
