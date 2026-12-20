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
        const order = await page.locator('head').evaluate((head) => {
          const nodes = [...head.children];
          const posters = nodes.filter(
            (el) => el.matches('link[rel="preload"][as="image"]') && matchMedia(el.media).matches,
          );
          const starter = head.querySelector('script[defer][src="/home-start.js"]');
          const app = head.querySelector('script[type="module"][src]');
          return {
            images: posters.map((el) => el.getAttribute('href')),
            ready:
              nodes.indexOf(posters[0]) < nodes.indexOf(starter) &&
              nodes.indexOf(starter) < nodes.indexOf(app),
          };
        });
        expect(order).toEqual({
          images: [
            width === 390
              ? '/media/hero/lha-hero-poster-mobile.webp'
              : '/media/hero/lha-hero-poster.webp',
          ],
          ready: true,
        });
        const poster = page.locator('.hero-poster');
        await expect.poll(() => poster.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
        const originalPoster = await poster.elementHandle();
        await poster.evaluate((node) => {
          window.__posterWrites = 0;
          new MutationObserver((rows) => {
            window.__posterWrites += rows.length;
          }).observe(node, { attributes: true, attributeFilter: ['src'] });
        });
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
        expect(await poster.evaluate((node, original) => node === original, originalPoster)).toBe(
          true,
        );
        expect(await page.evaluate(() => window.__posterWrites)).toBe(0);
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

test('saved Arabic and consent survive loss of both the optional starter and stylesheet', async ({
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
    const requests = new Set();
    await page.route(/\/assets\/index-[\w-]+\.css(?:\?.*)?$/, (route) => {
      const url = new URL(route.request().url());
      requests.add(url.search);
      return url.search === '?lha_css_retry=1' ? route.continue() : route.abort();
    });
    await page.goto(url);
    await expect(page.locator('.site-header[data-hydrated=true]')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('.cookie-banner')).toHaveCount(0);
    await expect(page.locator('.hero-title')).toContainText('طوّر');
    await expect(page.locator('#home-sheet')).toHaveAttribute('media', 'all');
    await expect(page.locator('#home-first')).toHaveCount(0);
    expect([...requests]).toEqual(['', '?lha_css_retry=1']);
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
        const collection = menu.locator('.menu-collection').first();
        const sublink = collection.locator('.mobile-sublink').first();
        let linkBounds;
        if (width === 390) {
          await menu.locator('.mobile-accordion-btn').click();
          await collection.locator('summary').click();
          await expect(sublink).toBeVisible();
          linkBounds = await sublink.boundingBox();
          expect(linkBounds.height).toBeGreaterThanOrEqual(44);
        }
        await expect(page.locator('#home-first')).toHaveCount(1);
        const bounds = await menu.boundingBox();
        resumeStyles();
        await expect(page.locator('#home-first')).toHaveCount(0);
        await expect.poll(() => menu.boundingBox()).toEqual(bounds);
        if (width === 390) await expect.poll(() => sublink.boundingBox()).toEqual(linkBounds);
        expect(errors).toEqual([]);
      } finally {
        resumeApp();
        resumeStyles();
        await context.close();
      }
    },
  );
}

test('selecting Arabic before a native navigation survives a pending home download', async ({
  browser,
  baseURL,
}) => {
  const { context, page, errors, url } = await newVisit(browser, baseURL, 1440);
  const home = Promise.withResolvers();
  let first = true;
  try {
    await page.route(/\/assets\/index-[\w-]+\.js$/, async (route) => {
      if (first) {
        first = false;
        await home.promise;
      }
      await route.continue();
    });
    await page.goto(url, { waitUntil: 'commit' });
    await page.locator('#root[data-home-start] .lang-text-btn').click();
    expect(await page.evaluate(() => localStorage.getItem('lha-language'))).toBe('ar');
    await page.locator('.home-v2-hero-actions a[href="/shop"]').click();
    await expect(page).toHaveURL(new URL('/shop', url).href);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('.lang-text-btn')).toHaveText('English');
    expect(errors).toEqual([]);
  } finally {
    home.resolve();
    await context.close();
  }
});

for (const width of [390, 1440]) {
  test(
    'early Arabic and overlays retain their geometry with CSS delayed at ' + width + 'px',
    async ({ browser, baseURL }, testInfo) => {
      const { context, page, errors, url } = await newVisit(browser, baseURL, width);
      const app = Promise.withResolvers();

      try {
        // A pending stylesheet keeps document.fonts.ready unresolved. Model a
        // lost first download and restore the unmodified sheet after the capture.
        let available = false;
        const attempts = [];
        await page.addInitScript(() => {
          window.__sheetMisses = 0;
          window.addEventListener(
            'error',
            (event) => {
              if (event.target?.id === 'home-sheet') window.__sheetMisses++;
            },
            true,
          );
        });
        await page.route(/\/assets\/index-[\w-]+\.css(?:\?.*)?$/, (route) => {
          const url = new URL(route.request().url());
          attempts.push(url);
          return available ? route.continue() : route.abort();
        });
        await page.route(/\/assets\/index-[\w-]+\.js$/, async (route) => {
          await app.promise;
          await route.continue();
        });
        await page.goto(url, { waitUntil: 'commit' });
        const root = page.locator('#root[data-home-start]');
        await expect(root.locator('.hero-title')).toBeVisible();
        await root.locator('.cookie-buttons .btn-secondary').click();
        if (width === 1440) await root.locator('.lang-text-btn').click();
        app.resolve();
        await expect(page.locator('.site-header[data-hydrated="true"]')).toBeVisible();
        if (width === 390) {
          await page.locator('.mobile-more-action').click();
          await page.locator('.menu-language').click();
          await page.keyboard.press('Escape');
        }
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        await expect(page.locator('.hero-title')).toContainText('طوّر');
        const title = page.locator('.hero-title');
        const initial = await title.screenshot({ animations: 'disabled' });
        const initialBounds = await title.boundingBox();
        const initialScroll = await page.evaluate(() => window.scrollY);
        await testInfo.attach('arabic-before-css', { body: initial, contentType: 'image/png' });
        await page.locator('.cart-btn').click();
        await expect(page.locator('.cart-drawer.open')).toHaveCSS('position', 'fixed');
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: /فتح البحث/i }).click();
        const panel = page.locator('.search-overlay.open');
        await expect(panel).toHaveCSS('position', 'fixed');
        const bounds = await panel.boundingBox();
        await expect(page.locator('#home-first')).toHaveCount(1);
        // Complete the pending failed fetch before reconnecting. Some engines
        // cache a failed request even if an identical href is set again.
        await page.waitForLoadState('load');
        await expect.poll(() => attempts.length).toBe(2);
        await page.waitForFunction(() => window.__sheetMisses >= 2, null, { timeout: 8000 });
        available = true;
        await page.evaluate(() => window.dispatchEvent(new Event('online')));
        await expect(page.locator('#home-first')).toHaveCount(0);
        // WebKit can request the successful URL again when print becomes all.
        // Every navigation must still use exactly the two bounded retry URLs.
        const original = attempts[0].href;
        expect([...new Set(attempts.map(({ href }) => href))]).toEqual([
          original,
          original + '?lha_css_retry=1',
          original + '?lha_css_retry=2',
        ]);
        expect(attempts.length).toBeLessThanOrEqual(4);
        expect(attempts.at(-1).href).toBe(original + '?lha_css_retry=2');
        await expect.poll(() => panel.boundingBox()).toEqual(bounds);
        await page.keyboard.press('Escape');
        await expect(panel).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(initialScroll);
        await expect.poll(() => title.boundingBox()).toEqual(initialBounds);
        const complete = await title.screenshot({ animations: 'disabled' });
        await testInfo.attach('arabic-after-css', { body: complete, contentType: 'image/png' });
        expect(complete.equals(initial)).toBe(true);
        expect(errors).toEqual([]);
      } finally {
        app.resolve();
        await context.close();
      }
    },
  );
}

test('a lost checkout entry recovers an empty shell once under the production script policy', async ({
  browser,
  baseURL,
}) => {
  const { context, page, errors } = await newVisit(browser, baseURL, 390);
  const requests = [];
  const documents = [];
  const { readFile } = await import('node:fs/promises');
  const deployment = JSON.parse(await readFile('vercel.json', 'utf8'));
  const policy = deployment.headers
    .find((rule) => rule.source === '/(.*)')
    .headers.find((header) => header.key === 'Content-Security-Policy').value;
  try {
    await page.route('**/checkout', async (route) => {
      documents.push(route.request().method());
      // Serve the generated shell explicitly, since Vite rewrites clean URLs
      // to home. The loopback preview has no TLS. Exercise script-src verbatim.
      const response = await route.fetch({ url: new URL('/checkout/index.html', baseURL).href });
      const script = policy.split(';').find((entry) => entry.trim().startsWith('script-src '));
      expect(script).toContain("'sha256-");
      await route.fulfill({
        body: await response.body(),
        contentType: 'text/html',
        headers: { 'content-security-policy': script },
      });
    });
    // Reproduce the interrupted graph, including shared module preloads and CSS.
    await page.route(/\/assets\/(?:index|react|helmet)-[\w-]+\.(?:js|css)(?:\?.*)?$/, (route) => {
      const asset = new URL(route.request().url());
      if (/\/index-[\w-]+\.js$/.test(asset.pathname)) requests.push(asset.search);
      return documents.length === 1 && route.request().resourceType() !== 'fetch'
        ? route.abort()
        : route.continue();
    });
    const retry = page.waitForRequest(
      (request) => request.isNavigationRequest() && documents.length === 1,
      { timeout: 8000 },
    );
    await page.goto(new URL('/checkout', baseURL).href);
    await retry;
    await expect(page.locator('.site-header[data-hydrated=true]')).toBeVisible();
    await expect(page.locator('.checkout-heading a[href="/cart"]')).toBeVisible();
    await expect(page.locator('#main-content')).toContainText('Your bag is empty.');
    expect(requests).toEqual(['', '']);
    expect(documents).toEqual(['GET', 'GET']);
    expect(await page.evaluate(() => sessionStorage.getItem('lha-entry-recovery'))).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
