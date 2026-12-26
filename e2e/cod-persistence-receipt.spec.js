import { expect, test } from '@playwright/test';
import { inventoryFixture, tee } from './fixtures/catalog.js';

async function guestCheckout(scope) {
  // A missing fixture is an unknown identity, not a confirmed guest.
  await scope.route('**/api/customer?action=session', (route) =>
    route.fulfill({ json: { user: null } }),
  );
  await scope.route('**/api/commerce-settings', (route) =>
    route.fulfill({ json: { ok: true, usdToLydRate: 9 } }),
  );
  await scope.route('**/api/commerce-settings?view=payment-methods', (route) =>
    route.fulfill({ json: { methods: ['cash_on_delivery'] } }),
  );
  await inventoryFixture(scope, [tee]);
}

async function openGuestTracker(page, baseURL, { previousOwner, capture } = {}) {
  const gear = {
    key: 'product:p014:white-XL',
    type: 'product',
    fulfillmentType: 'physical',
    id: tee.id,
    sku: tee.variants.find((v) => v.size === 'XL' && v.color === 'white').sku,
    size: 'XL',
    color: 'white',
    name: tee.name,
    href: '/products/' + tee.slug,
    price: 20,
    quantity: 1,
  };
  const receipt = {
    ok: true,
    provider: 'center-vision',
    centerVision: 'synced',
    orderNumber: 'LH-ORD-0000001',
    centerVisionOrderPublicId: 'LH-ORD-0000001',
    duplicate: false,
    notification: 'pending',
  };
  const submitted = [];
  let authoritative = false;
  const localOrigin = new URL(baseURL).origin;
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === localOrigin ? route.continue() : route.abort(),
  );
  await guestCheckout(page);
  await page.route('**/api/public-config?*', (route) =>
    route.fulfill({ json: { configured: false } }),
  );
  await page.route('**/api/order-notification', async (route) => {
    const normalized = route.request().postDataJSON();
    submitted.push(JSON.parse(normalized.syncPayload));
    if (authoritative) {
      if (capture)
        capture.saved = await page.evaluate(() => ({
          draft: sessionStorage.getItem('lha-checkout-form:guest'),
          attempts: sessionStorage.getItem('lha-checkout-attempt:guest'),
          journal: JSON.parse(localStorage.getItem('lha-cash-pending:guest')),
        }));
      return route.fulfill({ json: receipt });
    }
    if (submitted.length === 1) {
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' });
    }
    if (submitted.length === 2) return route.fulfill({ status: 200, body: '' });
    return route.fulfill({ json: { ...receipt, centerVisionOrderPublicId: 'LH-ORD-OTHER-QA' } });
  });
  let trackedOrder;
  await page.route('**/api/center-vision-order-lookup', (route) => {
    trackedOrder = route.request().postDataJSON();
    return route.fulfill({
      json: {
        order: {
          publicId: receipt.orderNumber,
          orderDate: '2026-12-09',
          currencyCode: 'USD',
          total: 20,
          paymentStatus: 'pending',
          status: 'pending',
          fulfillmentStatus: 'unfulfilled',
        },
      },
    });
  });
  await page.addInitScript((item) => {
    localStorage.setItem('lha-language', 'en');
    localStorage.setItem('lha-commerce-version-country:guest', '1');
    localStorage.setItem('lha-checkout-country:guest', JSON.stringify('LY'));
    if (localStorage.getItem('lha-cart:guest') === null) {
      localStorage.setItem('lha-cart:guest', JSON.stringify([item]));
    }
  }, gear);
  await page.setViewportSize({ width: 390, height: 860 });
  await page.goto('/checkout');
  const cookie = page.locator('.cookie-banner .btn-secondary').first();
  if (await cookie.isVisible()) await cookie.click();
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  const cash = page.getByRole('radio', { name: /cash on delivery/i });
  await expect(cash).toBeEnabled();
  await cash.check();

  const form = page.locator('.checkout-form');
  await form.locator('input[type="email"]').fill('fixture@lha.example');
  await form.locator('input[type="tel"]').fill('000000000');
  await form.locator('[autocomplete="given-name"]').fill('Fixture');
  await form.locator('[autocomplete="family-name"]').fill('Buyer');
  await form.locator('[autocomplete="address-line1"]').fill('Synthetic address, no delivery');
  await form.locator('[autocomplete="address-level2"]').fill('Fixture City');
  await form.locator('input[type="checkbox"]').check();
  const submit = form.locator('button[type="submit"]');
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(form.getByRole('alert')).toContainText('could not be fully confirmed');
  await expect(page.getByText('Order received')).toHaveCount(0);
  await expect(page.locator('main')).toContainText(gear.name.en);
  expect(
    JSON.parse(await page.evaluate(() => localStorage.getItem('lha-cart:guest'))),
  ).toHaveLength(1);
  expect(submitted).toHaveLength(3);

  authoritative = true;
  await submit.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Order received' })).toBeFocused();
  await expect(page.locator('.order-confirmed')).toContainText(receipt.orderNumber);
  await expect.poll(() => submitted.length).toBe(4);
  expect(new Set(submitted.map((body) => body.idempotencyKey)).size).toBe(1);
  expect(submitted[3].items.map((item) => item.sku)).toEqual([gear.sku]);
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest') || '[]')))
    .toEqual([]);
  await expect
    .poll(() => page.evaluate(() => history.state?.usr?.receipt?.number))
    .toBe(receipt.orderNumber);
  const tracker = page.getByRole('link', { name: 'Track order', exact: true });
  await expect(tracker).toHaveAttribute('href', `/order-tracking/${receipt.orderNumber}`);
  if (previousOwner) {
    // Model a checkout entry left in the tab by an earlier account.
    await page.evaluate((owner) => {
      const entry = history.state;
      entry.usr.receipt.scope = owner;
      history.replaceState(entry, '');
    }, previousOwner);
  }
  await tracker.click();
  await expect(page.getByRole('heading', { name: receipt.orderNumber, exact: true })).toBeVisible();
  expect(trackedOrder).toEqual({ orderNumber: receipt.orderNumber, email: 'fixture@lha.example' });
  if (capture) capture.submitted = submitted;
  return receipt;
}

test('guest COD keeps a cart until a real order receipt, even if notification is pending', async ({
  page,
  baseURL,
}) => {
  const receipt = await openGuestTracker(page, baseURL);
  await page.goBack();
  await expect(page.getByRole('heading', { name: receipt.orderNumber, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: receipt.orderNumber, exact: true })).toBeVisible();
});

test('a reload during back navigation preserves the confirmed cash receipt', async ({
  page,
  baseURL,
}) => {
  const receipt = await openGuestTracker(page, baseURL);
  // Leave the outgoing document alive long enough for a router replacement
  // to race the real navigation, even on a fast local preview.
  await page.route('**/checkout', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.continue();
  });
  const loaded = page.waitForEvent('load');
  await page.evaluate(() => {
    window.addEventListener('popstate', () => window.location.reload(), { once: true });
    window.history.back();
  });
  await loaded;
  await expect(page.getByRole('heading', { name: receipt.orderNumber, exact: true })).toBeVisible();
  await expect(page).toHaveURL('/order-tracking/' + receipt.orderNumber);
});

test('back from tracking ignores a matching receipt owned by another account', async ({
  page,
  baseURL,
}) => {
  await openGuestTracker(page, baseURL, { previousOwner: 'previous-customer' });
  await page.goBack();
  await expect(page.locator('main .empty-state')).toBeVisible();
  await expect(page).toHaveURL('/checkout');
  await expect(page.locator('.order-detail, .order-confirmed')).toHaveCount(0);
});

for (const storageOnly of [false, true]) {
  test(
    'a confirmed cash order leaves additional units added from another tab in the bag' +
      (storageOnly ? ' with only storage events' : ''),
    async ({ page, context }) => {
      if (storageOnly) {
        await context.addInitScript(() => {
          Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
          Object.defineProperty(navigator, 'locks', { value: undefined });
        });
      }
      await guestCheckout(context);
      const item = {
        key: 'product:p014:white-XL',
        type: 'product',
        id: 'p014',
        sku: 'LHA-TEE-WIN-WH-XL',
        name: { en: 'LHA Win Tee', ar: 'LHA Win Tee' },
        price: 20,
        quantity: 1,
        maxStock: 2,
      };
      await page.addInitScript((line) => {
        localStorage.setItem('lha-cookie-consent', '{}');
        localStorage.setItem('lha-commerce-version-country:guest', '1');
        localStorage.setItem('lha-checkout-country:guest', JSON.stringify('LY'));
        if (localStorage.getItem('lha-cart:guest') === null) {
          localStorage.setItem('lha-cart:guest', JSON.stringify([line]));
        }
      }, item);
      let accept;
      const pending = new Promise((resolve) => {
        accept = resolve;
      });
      await page.route('**/api/order-notification', async (route) => {
        await pending;
        return route.fulfill({
          json: {
            ok: true,
            provider: 'center-vision',
            centerVision: 'synced',
            orderNumber: 'LH-ORD-0000001',
            centerVisionOrderPublicId: 'LH-ORD-0000001',
            notification: 'pending',
          },
        });
      });
      await page.goto('/checkout');
      await page.getByRole('button', { name: 'Continue as guest' }).click();
      const form = page.locator('.checkout-form');
      for (const [name, value] of Object.entries({
        email: 'fixture@example.invalid',
        tel: '0910000000',
        'given-name': 'Test',
        'family-name': 'Player',
        'address-line1': 'Fixture street',
        'address-level2': 'Tripoli',
      }))
        await form.locator('[autocomplete="' + name + '"]').fill(value);
      await form.locator('input[type=checkbox]').check();
      const requested = page.waitForRequest('**/api/order-notification');
      await form.locator('[type=submit]').click();
      await requested;
      const other = await context.newPage();
      await other.goto('/cart');
      await other.locator('.cart-list .qty-selector button').last().click();
      await expect(other.locator('.cart-list .qty-selector span')).toHaveText('2');
      await expect(page.locator('.checkout-summary .summary-item-name small')).toContainText('2');
      accept();
      await expect(page.locator('.order-confirmed')).toContainText('LH-ORD-0000001');
      await expect(other.locator('.cart-list .qty-selector span')).toHaveText('1');
      await page.locator('.order-confirmed a[href="/cart"]').click();
      await expect(page.locator('.cart-list .qty-selector span')).toHaveText('1');
    },
  );
}

test('a restored guest journal after durable debit is verified on an empty checkout before retirement', async ({
  page,
  baseURL,
}) => {
  const capture = {};
  const receipt = await openGuestTracker(page, baseURL, { capture });
  const { saved, submitted } = capture;
  expect(saved.journal).toHaveLength(1);
  expect(saved.journal[0].attempt.id).toBe(submitted[3].idempotencyKey);
  const recovery = [];
  await page.route('**/api/order-notification?action=recover', (route) => {
    recovery.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...receipt, duplicate: true } });
  });
  await page.evaluate(
    ({ saved, number }) => {
      saved.journal[0].number = number;
      localStorage.setItem('lha-cash-pending:guest', JSON.stringify(saved.journal));
      sessionStorage.setItem('lha-checkout-form:guest', saved.draft);
      sessionStorage.setItem('lha-checkout-attempt:guest', saved.attempts);
    },
    { saved, number: receipt.orderNumber },
  );
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest')))).toEqual([]);
  await page.goto('/checkout');
  await expect(page.locator('.order-confirmed')).toContainText(receipt.orderNumber);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('lha-cash-pending:guest')))
    .toBe(null);
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('lha-checkout-form:guest')))
    .toBe(null);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest')))).toEqual([]);
  expect(recovery).toHaveLength(1);
  expect(recovery[0].syncPayload.idempotencyKey).toBe(submitted[3].idempotencyKey);
  expect(submitted).toHaveLength(4);
});
