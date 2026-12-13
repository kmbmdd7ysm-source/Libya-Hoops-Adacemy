import { expect, test } from '@playwright/test';

const product = '/products/all-i-know-is-win-tee?color=white';
async function start(page, baseURL, lang, width) {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const origin = new URL(baseURL).origin;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { configured: false, variants: [] } });
    return route.continue();
  });
  await page.addInitScript((lang) => {
    localStorage.setItem('lha-language', lang);
    localStorage.setItem('lha-cookie-consent', '{}');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (url) => {
          if (!window.allowCopy) throw new DOMException('Blocked', 'NotAllowedError');
          window.copiedLink = url;
        },
      },
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async () => {
        throw new DOMException('Dismissed', 'AbortError');
      },
    });
  }, lang);
  await page.goto(product);
  await expect(page.locator('.gallery-open')).toBeVisible();
}
for (const lang of ['ar', 'en']) {
  for (const width of [320, 390, 768, 1440]) {
    test(`shared tools and return paths · ${lang} · ${width}`, async ({ page, baseURL }) => {
      await start(page, baseURL, lang, width);
      const ar = lang === 'ar';
      const search = page.getByRole('button', {
        name: ar ? 'فتح البحث' : 'Open search',
        exact: true,
      });
      await search.click();
      const input = page.getByRole('combobox', { name: ar ? /ابحث/ : /Search/i }).first();
      await expect(input).toBeFocused();
      await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
      await page.keyboard.press('Shift+Tab');
      await expect(page.locator('.search-chip-grid a').last()).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(input).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(search).toBeFocused();
      await expect(page.locator('.search-overlay')).toHaveCount(0);
      await search.click();
      await page.goBack();
      await expect(page.locator('.search-overlay')).toHaveCount(0);
      await page.goForward();
      await expect(input).toBeFocused();
      await input.fill(ar ? 'أبيض' : 'white');
      await input.press('ArrowDown');
      await expect(input).toHaveAttribute('aria-activedescendant', /.+/);
      await page.locator('.search-view-all').click();
      await expect(page).toHaveURL(/\/search\?q=/);
      await expect(page.getByRole('main')).toHaveCount(1);
      const facets = page.locator('.search-facets');
      const toggle = facets.locator('.search-filter-toggle');
      if (width <= 900) {
        await expect(toggle).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('.search-result-column')).toBeVisible();
        await toggle.click();
      }
      const clear = facets.locator('.filter-head button');
      await expect(clear).toBeVisible();
      await expect(clear).toBeDisabled();
      expect(await clear.evaluate((el) => el.offsetHeight)).toBeGreaterThanOrEqual(44);
      await facets.getByLabel(ar ? 'أبيض' : 'White', { exact: true }).check();
      await clear.click();
      await expect(clear).toBeDisabled();
      await page.goBack();
      await expect(page.locator('.gallery-open')).toBeVisible();
      await expect(page.locator('.search-overlay')).toHaveCount(0);

      if (width < 1000) {
        const menuButton = page.locator('.mobile-more-action');
        await menuButton.click();
        const menu = page.locator('#mobile-menu');
        await expect(menu.locator('.mobile-menu-head button')).toBeFocused();
        await menu.locator('.mobile-accordion-btn').click();
        await expect(menu.locator('.mobile-accordion-panel a').first()).toBeVisible();
        await menu.locator('.mobile-menu-foot button').focus();
        await page.keyboard.press('Tab');
        await expect(menu.locator('.mobile-menu-head .brand')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(menuButton).toBeFocused();
      } else {
        const nav = page.locator('.nav-mega-wrap .nav-link');
        await nav.focus();
        await nav.press('ArrowDown');
        await expect(page.locator('#shop-mega-menu a').first()).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(nav).toBeFocused();
      }

      const gallery = page.locator('.gallery-open');
      await gallery.click();
      const viewer = page.locator('.media-lightbox');
      await expect(viewer.locator('.lightbox-close')).toBeFocused();
      const next = viewer.getByRole('button', { name: ar ? 'الصورة التالية' : 'Next image' });
      await expect(next).toBeVisible();
      const image = viewer.locator('img');
      const first = await image.getAttribute('src');
      await next.click();
      await expect(image).not.toHaveAttribute('src', first);
      await next.press(ar ? 'ArrowRight' : 'ArrowLeft');
      await expect(image).toHaveAttribute('src', first);
      const zoom = viewer.getByRole('button', { name: ar ? 'تكبير الصورة' : 'Zoom in' });
      await zoom.click();
      await expect(viewer.locator('output')).toHaveText('125%');
      await next.click();
      await expect(viewer.locator('output')).toHaveText('100%');
      await zoom.focus();
      await page.keyboard.press('Tab');
      await expect(viewer.locator('.lightbox-close')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(gallery).toBeFocused();

      const guide = page.locator('.size-head button');
      await guide.click();
      await expect(page.locator('.modal-close')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(guide).toBeFocused();
      const share = page.locator('.share-trigger');
      await share.click();
      const sheet = page.locator('.share-sheet');
      await sheet
        .getByRole('button', { name: ar ? 'خيارات مشاركة أخرى' : 'More sharing options' })
        .click();
      await expect(sheet.locator('input')).toHaveCount(0);
      const copy = sheet.getByRole('button', { name: ar ? 'نسخ الرابط' : 'Copy Link' });
      await copy.click();
      await expect(sheet.locator('input')).toHaveValue(page.url());
      await page.evaluate(() => {
        window.allowCopy = true;
      });
      await copy.click();
      await expect(sheet.getByRole('status')).not.toBeEmpty();
      expect(await page.evaluate(() => window.copiedLink)).toBe(page.url());
      await page.keyboard.press('Escape');
      await expect(share).toBeFocused();
      await page.locator('.deferred-footer').scrollIntoViewIfNeeded();
      const footer = page.getByRole('contentinfo');
      await expect(footer.locator('.footer-social a')).toHaveCount(4);
      for (const control of await footer.locator('.footer-social a').all()) {
        expect(
          await control.evaluate((el) => Math.min(el.offsetWidth, el.offsetHeight)),
        ).toBeGreaterThanOrEqual(44);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy();
    });
  }
}

test.describe('touch and slow-loading states', () => {
  test.use({ hasTouch: true, serviceWorkers: 'block' });
  for (const lang of ['ar', 'en']) {
    test(`touch gallery, footer settings and empty results · ${lang}`, async ({
      browserName,
      page,
      baseURL,
    }) => {
      await start(page, baseURL, lang, 390);
      const ar = lang === 'ar';
      await page.locator('.gallery-open').tap();
      const stage = page.locator('.lightbox-stage');
      const image = stage.locator('img');
      await image.evaluate((img) => img.decode());
      await page.evaluate(() => document.fonts.ready);
      await expect(stage).toBeInViewport();
      const before = await image.getAttribute('src');
      const box = await stage.boundingBox();
      const startX = box.x + box.width * (ar ? 0.2 : 0.8);
      const endX = box.x + box.width * (ar ? 0.8 : 0.2);
      const y = box.y + box.height / 2;
      // Chromium accepts native touch input via CDP. WebKit has no CDP
      // session, so exercise the same gesture handlers with DOM touch lists.
      const session = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
      const touch = async (type, x = endX) => {
        if (session)
          return session.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
          });
        await stage.evaluate(
          (el, { type, x, y }) => {
            const point = {
              identifier: 1,
              target: el,
              clientX: x,
              clientY: y,
              pageX: x + scrollX,
              pageY: y + scrollY,
              screenX: x,
              screenY: y,
            };
            const active = type === 'touchEnd' ? [] : [point];
            const event = new Event(type.toLowerCase(), {
              bubbles: true,
              cancelable: true,
              composed: true,
            });
            Object.assign(event, {
              touches: active,
              targetTouches: active,
              changedTouches: [point],
            });
            el.dispatchEvent(event);
          },
          { type, x, y },
        );
      };
      await touch('touchStart', startX);
      await touch('touchMove', (startX + endX) / 2);
      await touch('touchMove', endX);
      await touch('touchEnd');
      await session?.detach();
      await expect(image).not.toHaveAttribute('src', before);
      await page.locator('.lightbox-close').tap();
      await page.locator('.deferred-footer').scrollIntoViewIfNeeded();
      const preferences = page.locator('.footer-link-button');
      await preferences.tap();
      const cookie = page.locator('.cookie-banner[role=dialog]');
      await expect(cookie.locator('input:not(:disabled)')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(preferences).toBeFocused();
      let releaseChunk;
      const gate = new Promise((resolve) => {
        releaseChunk = resolve;
      });
      await page.route('**/assets/SearchPage-*.js', async (route) => {
        await gate;
        await route.continue();
      });
      try {
        await page.goto('/search?q=zz-phase-two-empty', { waitUntil: 'domcontentloaded' });
        const loading = page.locator('.loading-screen');
        await expect(loading).toContainText(ar ? 'تحميل' : 'Loading');
        await expect(loading.locator('.loading-ring')).toHaveCSS('animation-name', 'none');
      } finally {
        releaseChunk();
      }
      await expect(page.locator('.empty-state [data-icon=search]')).toBeVisible();
      await expect(page.locator('.empty-message')).toHaveText(
        ar ? 'لا توجد نتائج.' : 'No results found.',
      );
    });
  }
});

for (const lang of ['ar', 'en']) {
  test(`header controls stay separate on small laptops · ${lang}`, async ({ page, baseURL }) => {
    await start(page, baseURL, lang, 1024);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1000, 1024, 1050, 1070, 1100, 1150, 1151, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const collisions = await page.locator('.header-inner').evaluate((root) => {
        const boxes = [...root.querySelectorAll('a,button,select')]
          .filter(
            (el) => el.getClientRects().length && getComputedStyle(el).visibility === 'visible',
          )
          .map((el) => el.getBoundingClientRect())
          .sort((a, b) => a.left - b.left);
        return boxes.filter(
          (box, i) =>
            box.left < -1 || box.right > innerWidth + 1 || (i && boxes[i - 1].right > box.left + 1),
        ).length;
      });
      expect(collisions, `header at ${width}px`).toBe(0);
    }
  });
}
