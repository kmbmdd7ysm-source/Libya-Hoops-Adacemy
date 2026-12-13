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

for (const [lang, width] of [
  ['ar', 390],
  ['en', 1440],
]) {
  test(`checkout return follows the current bag across tabs · ${lang}`, async ({
    page,
    context,
    baseURL,
  }) => {
    await setup(page, baseURL, lang);
    await context.addInitScript(() => {
      const post = BroadcastChannel.prototype.postMessage;
      window.cartPosts = [];
      BroadcastChannel.prototype.postMessage = function (message) {
        if (this.name === 'lha-cart') window.cartPosts.push(message.type);
        return post.call(this, message);
      };
    });
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/checkout/cancelled');
    await expect(page.locator('.checkout-return .btn-primary')).toHaveAttribute('href', '/cart');
    const bag = await context.newPage();
    await bag.goto('/cart');
    const line = bag.locator('.cart-list .cart-line');
    await expect(line).toHaveCount(1);
    await page.evaluate(() => {
      window.cartPosts = [];
    });
    await line.locator('.qty-selector button').last().click();
    await expect(line.locator('.qty-selector span')).toHaveText('2');
    await line.locator('.cart-line-remove').first().click();
    await expect(page.locator('.checkout-return .btn-primary')).toHaveAttribute('href', '/shop');
    await expect(page.locator('.checkout-return a')).toHaveCount(1);
    await expect(page.locator('.checkout-return')).toContainText(lang === 'ar' ? 'فارغة' : 'empty');
    expect(await page.evaluate(() => window.cartPosts)).toEqual([]);
    await page.goto('/checkout/success?ref=LH-ORD-0000123');
    await page.locator('.checkout-return .btn-primary').click();
    await expect(page.locator('[name="orderNumber"]')).toHaveValue('LH-ORD-0000123');
  });
}

test('two open product pages share favorites and comparisons without repeated broadcasts', async ({
  page,
  context,
  baseURL,
}) => {
  await setup(page, baseURL, 'en');
  await context.addInitScript(() => {
    const post = BroadcastChannel.prototype.postMessage;
    window.listPosts = [];
    BroadcastChannel.prototype.postMessage = function (message) {
      if (['wishlist', 'compare', 'recent'].includes(message.type))
        window.listPosts.push(message.type);
      return post.call(this, message);
    };
  });
  await page.goto('/products/all-i-know-is-win-tee');
  const other = await context.newPage();
  await setup(other, baseURL, 'en');
  await other.goto('/products/all-i-know-is-win-tee');
  await expect(other.locator('.favorite-product')).toBeVisible();
  await other.evaluate(() => {
    window.listPosts = [];
  });
  for (const selector of ['.favorite-product', '.compare-product']) {
    await page.locator(selector).click();
    await expect(other.locator(selector)).toHaveAttribute('aria-pressed', 'true');
    await page.locator(selector).click();
    await expect(other.locator(selector)).toHaveAttribute('aria-pressed', 'false');
  }
  expect(await other.evaluate(() => window.listPosts.filter((type) => type !== 'recent'))).toEqual(
    [],
  );
});

test('two guest tabs receive the stored lists even without channel notifications', async ({
  page,
  context,
  baseURL,
}) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { configurable: true, value: undefined });
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (!key.startsWith('__bc__:')) return write.call(this, key, value);
    };
  });
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await setup(tab, baseURL, 'en');
    await tab.goto('/products/all-i-know-is-win-tee');
    await expect(tab.locator('.favorite-product')).toBeVisible();
  }
  for (const selector of ['.favorite-product', '.compare-product']) {
    await page.locator(selector).click();
    await expect(other.locator(selector)).toHaveAttribute('aria-pressed', 'true');
    await other.locator(selector).click();
    await expect(page.locator(selector)).toHaveAttribute('aria-pressed', 'false');
  }

  let releaseSession;
  const sessionReady = new Promise((resolve) => {
    releaseSession = resolve;
  });
  await other.route(/\/api\/customer\?action=session$/, async (route) => {
    await sessionReady;
    await route.fulfill({ json: { user: null } });
  });
  const nextProduct = '/products/hoops-for-troops-tee';
  try {
    await other.goto(nextProduct, { waitUntil: 'domcontentloaded' });
    await expect(other.locator('.favorite-product')).toBeVisible();
  } finally {
    releaseSession();
  }
  const recent = page.locator('section').filter({
    has: page.getByRole('heading', { name: /recently viewed/i }),
  });
  await expect(recent.locator(`a[href^="${nextProduct}"]`).first()).toBeVisible();
});

for (const lang of ['en', 'ar']) {
  test(
    'bag recovers valid items and tracks storage removal across tabs in ' + lang,
    async ({ page, context, baseURL }) => {
      await setup(page, baseURL, lang);
      const second = await context.newPage();
      try {
        await second.goto('/cart');
        await second.evaluate(
          (line) =>
            localStorage.setItem(
              'lha-cart:guest',
              JSON.stringify([null, { ...line, quantity: '1' }]),
            ),
          item,
        );
        await page.goto('/cart');
        const rows = page.locator('.cart-list .cart-line');
        await expect(rows).toHaveCount(1);
        await expect(rows.locator('.cart-line-name')).toHaveText(item.name[lang]);
        await rows.locator('.qty-selector button').last().click();
        await expect(rows.locator('.qty-selector span')).toHaveText('2');
        await second.evaluate(() => localStorage.removeItem('lha-cart:guest'));
        await expect(rows).toHaveCount(0);
        await expect(page.locator('main .empty-state')).toBeVisible();
      } finally {
        await second.close();
      }
    },
  );
}
