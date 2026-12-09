import { expect, test } from '@playwright/test';

const item = {
  key: 'product:p014:white-XL',
  id: 'p014',
  type: 'product',
  slug: 'all-i-know-is-win-tee',
  href: '/products/all-i-know-is-win-tee?color=white&size=XL',
  image: '/images/products/all-i-know-is-win-tee-white.webp',
  name: { ar: 'تيشيرت LHA Win', en: 'LHA Win Tee' },
  color: 'white',
  size: 'XL',
  sku: 'LHA-TEE-WIN-WH-XL',
  price: 20,
  quantity: 1,
  maxStock: 3,
};

async function setup(page, baseURL, lang) {
  const origin = new URL(baseURL).origin;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false } });
    return route.continue();
  });
  await page.addInitScript(
    ({ item, lang }) => {
      localStorage.setItem('lha-language', lang);
      localStorage.setItem(
        'lha-cookie-consent',
        JSON.stringify({ necessary: true, analytics: false }),
      );
      if (localStorage.getItem('lha-cart:guest') === null) {
        localStorage.setItem('lha-cart:guest', JSON.stringify([item]));
      }
    },
    { item, lang },
  );
}

for (const lang of ['ar', 'en']) {
  test(`unchecked and cancelled returns keep the same bag in ${lang}`, async ({
    page,
    baseURL,
  }) => {
    await setup(page, baseURL, lang);
    const ar = lang === 'ar';
    for (const [path, title] of [
      ['/checkout/success', ar ? 'لا يوجد تأكيد للطلب' : 'No order confirmation'],
      [
        '/checkout/success?session_id=unverified-fixture',
        ar ? 'بانتظار تأكيد الدفع' : 'Payment confirmation pending',
      ],
      [
        '/checkout/success?ref=unverified-fixture',
        ar ? 'بانتظار تأكيد الدفع' : 'Payment confirmation pending',
      ],
      ['/checkout/cancelled', ar ? 'أُلغيت عملية الدفع' : 'Checkout cancelled'],
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await expect(page.locator('main')).not.toContainText('unverified-fixture');
      await page.locator('main a[href="/cart"]').click();
      await expect(page.locator('.cart-list .cart-line-name')).toHaveText(item.name[lang]);
      await expect(page.locator('.cart-variant')).toContainText(ar ? 'أبيض' : 'White');
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest')))).toEqual(
        [item],
      );
    }
  });

  for (const width of [320, 390, 768, 1440]) {
    test(`bag controls and variant at ${width}px in ${lang}`, async ({ page, baseURL }) => {
      await setup(page, baseURL, lang);
      await page.setViewportSize({ width, height: 850 });
      await page.goto('/cart');
      const ar = lang === 'ar';
      const row = page.locator('.cart-list .cart-line');
      await expect(row).toContainText(ar ? 'أبيض' : 'White');
      await expect(row.locator('.cart-line-name')).toHaveAttribute('href', item.href);
      await page
        .getByRole('button', { name: ar ? /فتح حقيبة التسوق/ : /Open shopping bag/ })
        .click();
      const bag = page.getByRole('dialog');
      await expect(bag.locator('.cart-variant')).toContainText('XL');
      await expect(bag.locator('.cart-variant')).toContainText(ar ? 'أبيض' : 'White');
      const action = bag.locator('.cart-drawer-foot .btn-primary');
      const sizes = await action.evaluate((el) => ({
        font: parseFloat(getComputedStyle(el).fontSize),
        height: el.getBoundingClientRect().height,
      }));
      expect(sizes.font).toBeGreaterThanOrEqual(15);
      expect(sizes.height).toBeGreaterThanOrEqual(44);
      expect(
        await bag.locator('.cart-line-price').evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size;
        }),
      ).toBe(1);
      expect(await bag.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
      const qty = bag.locator('.qty-selector');
      await qty.getByRole('button').last().click();
      await expect(qty.locator('span')).toHaveText('2');
      await bag.getByRole('link', { name: ar ? 'عرض الحقيبة' : /View Bag/i }).click();
      await expect(row.locator('.qty-selector span')).toHaveText('2');
      await page.reload();
      await expect(row.locator('.qty-selector span')).toHaveText('2');
      await page
        .getByRole('button', { name: ar ? /فتح حقيبة التسوق/ : /Open shopping bag/ })
        .click();
      await bag.locator('.cart-line-remove').click();
      const shop = bag.locator('a[href="/shop"]');
      await expect(shop).toBeFocused();
      await shop.click();
      await expect(page).toHaveURL(/\/shop$/);
      await expect(bag).toHaveCount(0);
    });
  }
}
