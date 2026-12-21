import { assertProduct, inventoryFixture, productPath, tee, pack } from './fixtures/catalog.js';
import { test, expect } from '@playwright/test';

const widths = [320, 340, 360, 375, 390, 393, 414, 430, 768, 1024, 1280, 1440];
const routes = [
  '/',
  '/shop',
  '/shop/clothing',
  '/shop/accessories',
  productPath(tee),
  productPath(pack),
  '/online-training/complete-ball-handling',
  '/cart',
  '/favorites',
  '/compare',
  '/search?q=tee',
  '/account',
  '/help',
  '/contact',
  '/orders',
  '/not-a-real-route',
];

async function dismissCookie(page) {
  const button = page.getByRole('button', { name: /reject|رفض/i });
  if (await button.isVisible().catch(() => false)) await button.click();
}

async function overflowSnapshot(page) {
  return page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll('body *')]
      .filter((element) => {
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        if (element.closest('[hidden], [inert], .cart-drawer[aria-hidden="true"]')) return false;
        const rect = element.getBoundingClientRect();
        if (!rect.width || !rect.height) return false;
        const scrollport = element.closest(
          '.shop-category-scroll,.shop-subcategory-scroll,.mobile-filter-pills',
        );
        if (scrollport && scrollport !== element) return false;
        // The gear caption has transparent padding inside a clipped link. Check the
        // actual label and arrow against the viewport, including their text ranges.
        if (element.matches('.home-v2-gear-tile-content')) {
          const range = document.createRange();
          range.selectNodeContents(element);
          return [...range.getClientRects()].some(
            (box) => box.width && (box.left < -1 || box.right > viewportWidth + 1),
          );
        }
        return rect.left < -1 || rect.right > viewportWidth + 1;
      })
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          id: element.id,
          className: String(element.className || ''),
          left: Math.round(rect.left * 10) / 10,
          right: Math.round(rect.right * 10) / 10,
          width: Math.round(rect.width * 10) / 10,
        };
      });
    return {
      viewportWidth,
      htmlScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      offenders,
    };
  });
}

for (const width of widths) {
  for (const direction of ['en', 'ar']) {
    test.describe(`${direction} ${width}px containment`, () => {
      for (const route of routes) {
        test(`${route} stays in one viewport`, async ({ page }) => {
          await page.setViewportSize({ width, height: 844 });
          await page.addInitScript((language) => {
            localStorage.setItem('lha-language', language);
          }, direction);
          if (route.startsWith('/products/')) await inventoryFixture(page);
          await page.goto(route);
          if (route.startsWith('/products/')) await assertProduct(page, route, direction);
          if (route === '/not-a-real-route')
            await expect(page.locator('main .notfound-code')).toHaveText('404');
          await expect(page.locator('html')).toHaveAttribute(
            'dir',
            direction === 'ar' ? 'rtl' : 'ltr',
          );
          await dismissCookie(page);
          await page.evaluate(() => document.fonts?.ready);
          const result = await overflowSnapshot(page);
          expect(result.htmlScrollWidth, JSON.stringify(result, null, 2)).toBeLessThanOrEqual(
            result.viewportWidth + 1,
          );
          expect(result.bodyScrollWidth, JSON.stringify(result, null, 2)).toBeLessThanOrEqual(
            result.viewportWidth + 1,
          );
          expect(result.offenders, JSON.stringify(result, null, 2)).toEqual([]);
        });
      }
    });
  }
}

for (const language of ['en', 'ar']) {
  test(
    'mobile header geometry is edge aligned and non-overlapping in ' + language,
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.addInitScript((value) => localStorage.setItem('lha-language', value), language);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
      await dismissCookie(page);
      const geometry = await page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
        const brand = rect('.header-inner > .brand');
        const actions = rect('.header-actions');
        const header = rect('.header-inner');
        return {
          brand,
          mark: rect('.brand-logo--header'),
          actions,
          header,
          dir: document.documentElement.dir,
        };
      });
      expect(geometry.brand.width).toBeGreaterThan(0);
      expect(geometry.actions.width).toBeGreaterThan(0);
      expect(
        geometry.brand.right <= geometry.actions.left + 1 ||
          geometry.actions.right <= geometry.brand.left + 1,
      ).toBe(true);
      // The logo starts the row and the utilities end it in each reading direction.
      const rtl = language === 'ar';
      expect(geometry.dir).toBe(rtl ? 'rtl' : 'ltr');
      const { brand, mark, header, actions } = geometry;
      const start = (rect) => (rtl ? header.right - rect.right : rect.left - header.left);
      const end = (rect) => (rtl ? rect.left - header.left : header.right - rect.right);
      expect(Math.abs(start(brand) - 16)).toBeLessThanOrEqual(1);
      expect(Math.abs(start(mark) - 16)).toBeLessThanOrEqual(1);
      expect(Math.abs(end(actions) - 16)).toBeLessThanOrEqual(1);
      expect(rtl ? brand.left - actions.right : actions.left - brand.right).toBeGreaterThanOrEqual(
        8,
      );
    },
  );
}

test('contact page has no horizontal overflow at critical mobile widths in both languages', async ({
  page,
}) => {
  for (const width of [320, 360, 390, 430]) {
    for (const language of ['en', 'ar']) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/contact');
      await page.evaluate((value) => localStorage.setItem('lha-language', value), language);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
      await dismissCookie(page);
      const result = await overflowSnapshot(page);
      expect(result.htmlScrollWidth, JSON.stringify(result, null, 2)).toBeLessThanOrEqual(
        width + 1,
      );
      expect(result.bodyScrollWidth, JSON.stringify(result, null, 2)).toBeLessThanOrEqual(
        width + 1,
      );
      expect(result.offenders, JSON.stringify(result, null, 2)).toEqual([]);
    }
  }
});

test('document remains horizontally anchored through route, language and overlay transitions', async ({
  page,
}) => {
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/shop');
    await dismissCookie(page);

    const assertAnchored = async (stage) => {
      const state = await page.evaluate(() => ({
        windowX: window.scrollX,
        htmlX: document.documentElement.scrollLeft,
        bodyX: document.body.scrollLeft,
        htmlWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(state.windowX, `${stage}: ${JSON.stringify(state)}`).toBe(0);
      expect(state.htmlX, `${stage}: ${JSON.stringify(state)}`).toBe(0);
      expect(state.bodyX, `${stage}: ${JSON.stringify(state)}`).toBe(0);
      expect(state.htmlWidth, `${stage}: ${JSON.stringify(state)}`).toBeLessThanOrEqual(
        state.clientWidth + 1,
      );
    };

    await assertAnchored('initial');
    await page.locator('.mobile-filter-pills button').first().click();
    await expect(page.locator('.filters-drawer-panel')).toBeVisible();
    await assertAnchored('filter open');
    await page.keyboard.press('Escape');
    await assertAnchored('filter closed');

    await page.locator('.mobile-more-action').click();
    await expect(page.locator('#mobile-menu')).toHaveClass(/open/);
    await assertAnchored('menu open');
    await page.getByRole('button', { name: /close menu|إغلاق القائمة/i }).click();

    await page.goto('/account');
    await assertAnchored('route change');
    await page.evaluate(() => {
      document.documentElement.scrollLeft = 50;
      document.body.scrollLeft = 50;
      window.dispatchEvent(new Event('orientationchange'));
    });
    await page.waitForTimeout(50);
    await assertAnchored('orientation recovery');
  }
});
