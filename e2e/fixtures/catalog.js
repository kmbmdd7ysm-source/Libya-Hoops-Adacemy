import { expect } from '@playwright/test';
import { getProduct } from '../../src/data/products.js';

export const tee = getProduct('all-i-know-is-win-tee');
export const secondTee = getProduct('hoopers-performance-tee');
export const pack = getProduct('lha-elite-basketball-backpack');
export const productPath = (item) => '/products/' + item.slug;

export async function inventoryFixture(page, products = [tee, secondTee]) {
  // Keep data synthetic and confined to this browser. M is unavailable.
  const variants = products.flatMap((item) =>
    item.variants.map(({ sku, size }) => ({
      sku,
      available: ['L', 'XL', 'XXL'].includes(size) ? 3 : 0,
      price: item.price,
      currency: 'USD',
    })),
  );
  await page.route('**/api/center-vision-inventory', (route) =>
    route.fulfill({ json: { authority: 'center-vision', variants } }),
  );
}

export async function assertProduct(page, path, language = 'en') {
  const item = getProduct(path.split('/')[2]);
  expect(item, path).toBeTruthy();
  const product = page.locator('main .product-detail');
  await expect(product.locator('h1')).toHaveText(item.name[language]);
  await expect(product.locator('.product-sku')).toContainText(item.sku);
  await expect(product.locator('.purchase-primary')).toBeVisible();
  if (item.comingSoon) {
    await expect(product.locator('.soldout-block .purchase-primary')).toBeDisabled();
    await expect(product.locator('.size-pill')).toHaveCount(0);
  } else {
    await expect(product.locator('.size-pill')).toHaveText(item.sizes);
    await expect(product.getByRole('radio', { name: 'L', exact: true })).toBeEnabled();
    await expect(product.locator('.size-pill').filter({ hasText: /^M$/ })).toBeDisabled();
  }
}

export async function openCheckoutForm(page) {
  const { id, name, slug, image, price } = tee;
  const { color, size, sku } = tee.variants.find((v) => v.size === 'L');
  const line = {
    key: 'product:' + id + ':' + color + '-' + size,
    type: 'product',
    fulfillmentType: 'physical',
    name,
    id,
    slug,
    price,
    image,
    sku,
    size,
    color,
    href: productPath(tee),
    quantity: 1,
  };
  await page.evaluate((item) => {
    localStorage.setItem('lha-cart:guest', JSON.stringify([item]));
    localStorage.setItem('lha-commerce-version-country:guest', '1');
    localStorage.setItem('lha-checkout-country:guest', '"LY"');
  }, line);
  await page.goto('/checkout');
  await page.locator('.checkout-entry .btn-primary').click();
  await expect(page.locator('.checkout-form input[type="email"]')).toBeVisible();
  await expect(page.locator('.checkout-form [autocomplete="given-name"]')).toBeVisible();
  await expect(page.locator('.checkout-summary')).toContainText(tee.name.en);
}
