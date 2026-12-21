import { configuredPayment } from './fixtures/centralPayment.js';
import { expect, test } from '@playwright/test';

const training = {
  key: 'training:bodyweight-work:default',
  type: 'training',
  fulfillmentType: 'digital_training',
  id: 'ot12',
  purchaseOption: 'three-months',
  slug: 'bodyweight-work',
  name: { en: 'Bodyweight Work', ar: 'تدريب وزن الجسم' },
  href: '/online-training/bodyweight-work',
  price: 40,
  quantity: 1,
};
const gear = {
  key: 'product:test-gear:TEST-GEAR-L',
  type: 'product',
  fulfillmentType: 'physical',
  sku: 'TEST-GEAR-L',
  id: 'test-gear',
  name: { en: 'Test Gear', ar: 'منتج تجريبي' },
  href: '/shop',
  price: 12,
  quantity: 1,
};

async function seed(page, lang, items) {
  await page.addInitScript(
    ({ locale, bag }) => {
      localStorage.setItem('lha-language', locale);
      if (!sessionStorage.getItem('test-seeded-cart')) {
        localStorage.setItem('lha-cart:guest', JSON.stringify(bag));
        sessionStorage.setItem('test-seeded-cart', 'true');
      }
    },
    { locale: lang, bag: items },
  );
  await page.setViewportSize({ width: 390, height: 860 });
}

for (const lang of ['en', 'ar']) {
  test(`training payment preflight: catalog and plan at 390px (${lang})`, async ({ page }) => {
    await configuredPayment(page, false);
    await seed(page, lang, []);
    await page.goto('/online-training');
    const notice = page.getByTestId('training-payment-unavailable');
    await expect(notice).toHaveCount(1);
    await expect(notice).toHaveText(
      lang === 'ar'
        ? 'الدفع غير متاح حاليًا للخطط المعروضة.'
        : 'Payment is currently unavailable for the plans shown.',
    );
    const cookie = page.locator('.cookie-banner .btn-secondary').first();
    if (await cookie.isVisible()) await cookie.click();
    await page.locator('a[href="/online-training/bodyweight-work"]').first().click();
    await expect(page).toHaveURL(/\/online-training\/bodyweight-work$/);
    await expect(notice).toHaveCount(1);
    const purchase = page.locator('.purchase-primary');
    await expect(notice).toHaveText(
      lang === 'ar'
        ? 'الدفع غير متاح حاليًا لهذه الخطة.'
        : 'Payment is currently unavailable for this plan.',
    );
    await expect(purchase).toBeDisabled();
    await expect(page.locator('.favorite-product')).toBeEnabled();
  });
}

test('unconfigured training bag stops before collecting contact details and preserves the bag', async ({
  page,
}) => {
  await configuredPayment(page, false);
  await seed(page, 'en', [training]);
  await page.goto('/checkout');
  const notice = page.getByTestId('training-payment-unavailable');
  await expect(notice).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue as guest' })).toHaveCount(0);
  await expect(page.locator('main input[type="email"]')).toHaveCount(0);
  const cookie = page.locator('.cookie-banner .btn-secondary').first();
  if (await cookie.isVisible()) await cookie.click();
  await notice.getByRole('link', { name: 'Edit your bag' }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.locator('main')).toContainText('Bodyweight Work');
});

test('unconfigured mixed bag explains how to order gear separately', async ({ page }) => {
  await configuredPayment(page, false);
  await seed(page, 'en', [gear, training]);
  await page.goto('/checkout');
  const notice = page.getByTestId('training-payment-unavailable');
  await expect(notice).toContainText('remove the training plan from your bag');
  await expect(notice.getByRole('link', { name: 'Edit your bag' })).toHaveAttribute(
    'href',
    '/cart',
  );
  await expect(page.getByRole('button', { name: 'Continue as guest' })).toHaveCount(0);
});

test('physical checkout still offers guest checkout', async ({ page }) => {
  await seed(page, 'en', [gear]);
  await page.goto('/checkout');
  await expect(page.getByTestId('training-payment-unavailable')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Continue as guest' })).toBeVisible();
});

test('configured training checkout reports a provider failure and lets the customer retry', async ({
  page,
}) => {
  await configuredPayment(page);
  // A guest still needs a confirmed session before payment can start.
  await page.route('**/api/customer?action=session', (route) =>
    route.fulfill({ json: { user: null } }),
  );
  await seed(page, 'en', [training]);
  let attempts = 0;
  await page.route('**/api/storefront?action=payment', async (route) => {
    attempts++;
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON().accountScope).toBe('guest');
    expect(route.request().postDataJSON().items[0]).toMatchObject({
      id: training.id,
      purchaseOption: 'three-months',
    });
    await route.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
  await page.goto('/checkout');
  const cookie = page.locator('.cookie-banner .btn-secondary').first();
  if (await cookie.isVisible()) await cookie.click();
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.locator('.checkout-form input[type="email"]').fill('test@lha.example');
  await page.locator('.checkout-form input[type="checkbox"]').check();
  const pay = page.locator('.checkout-form button[type="submit"]');
  await expect(pay).toBeEnabled();
  await pay.click();
  const alert = page.locator('.checkout-form [role="alert"]');
  await expect(alert).toContainText('Your order was not confirmed');
  await expect(alert.getByRole('link', { name: /contact/i })).toHaveCount(0);
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(pay).toBeEnabled();
  await pay.click();
  await expect.poll(() => attempts).toBe(2);
});
