import { expect, test } from '@playwright/test';

const product = '/products/all-i-know-is-win-tee?color=black&size=XL';
const sku = 'LHA-TEE-WIN-BL-XL';
const zeroRows = ['BL', 'WH'].flatMap((color) =>
  ['XS', 'S', 'M', 'L', 'XL', 'XXL'].map((size) => ({
    sku: `LHA-TEE-WIN-${color}-${size}`,
    available: 0,
  })),
);

const readAvailability = (page) =>
  page
    .locator('head script[type="application/ld+json"]')
    .evaluateAll(
      (nodes) =>
        nodes
          .map((node) => JSON.parse(node.textContent))
          .find((schema) => schema['@type'] === 'Product')?.offers?.availability || null,
    );

async function mockStock(page, baseURL, locale, initial) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((language) => {
    localStorage.setItem('lha-language', language);
    localStorage.setItem('lha-cookie-consent', '{}');
  }, locale);
  let next = initial;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL).origin) return route.abort();
    if (url.pathname === '/api/center-vision-inventory') return route.fulfill(next);
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false } });
    return route.continue();
  });
  return (reply) => {
    next = reply;
  };
}

const unavailable = { status: 503, json: { error: 'inventory_unavailable' } };
const feed = (...variants) => ({ json: { authority: 'center-vision', variants } });

for (const lang of ['en', 'ar']) {
  const low = lang === 'ar' ? 'الكمية محدودة' : 'Only a few left';
  const unknown = lang === 'ar' ? 'المخزون مش مؤكّد' : 'Stock not confirmed';
  const sold = lang === 'ar' ? 'نفد' : 'Sold Out';
  const stockNote = (page) => page.locator('.product-info .stock-note');

  test(`inventory outage keeps product browseable without claiming stock · ${lang}`, async ({
    page,
    baseURL,
  }) => {
    await mockStock(page, baseURL, lang, unavailable);
    await page.goto(product);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(stockNote(page)).toContainText(unknown);
    await expect(stockNote(page)).not.toContainText(low);
    await expect(page.getByRole('radio', { name: 'XL', exact: true })).toBeChecked();
    await expect(page.locator('.product-info .purchase-primary')).toBeEnabled();
    expect(await readAvailability(page)).toBeNull();
  });

  test(`confirmed zero remains sold out · ${lang}`, async ({ page, baseURL }) => {
    await mockStock(page, baseURL, lang, feed(...zeroRows));
    await page.goto(product);
    await expect(stockNote(page)).toContainText(sold);
    await expect(page.locator('.product-info .purchase-primary')).toBeDisabled();
    await expect.poll(() => readAvailability(page)).toBe('https://schema.org/OutOfStock');
  });

  test(`previously confirmed stock stops being claimed after an outage · ${lang}`, async ({
    page,
    baseURL,
  }) => {
    const change = await mockStock(page, baseURL, lang, feed({ sku, available: 2 }));
    await page.goto(product);
    await expect(stockNote(page)).toContainText(low);
    await expect.poll(() => readAvailability(page)).toBe('https://schema.org/InStock');
    await expect(page.locator('.product-info .purchase-primary')).toBeEnabled();
    change(unavailable);
    const refresh = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/center-vision-inventory') && response.status() === 503,
    );
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await refresh;
    await expect(stockNote(page)).toContainText(unknown);
    await expect(stockNote(page)).not.toContainText(low);
    await expect.poll(() => readAvailability(page)).toBeNull();
    await expect(page.locator('.product-info .purchase-primary')).toBeEnabled();
  });
}

test('an incomplete zero snapshot is not a product-wide sold-out claim', async ({
  page,
  baseURL,
}) => {
  await mockStock(page, baseURL, 'en', feed({ sku, available: 0 }));
  await page.goto(product);
  await expect(page.locator('.product-info .purchase-primary')).toHaveText('Stock not confirmed');
  await expect(page.locator('.product-info .purchase-primary')).toBeDisabled();
  await expect(page.locator('.product-gallery .badge--sold')).toHaveCount(0);
  expect(await readAvailability(page)).toBeNull();
});
