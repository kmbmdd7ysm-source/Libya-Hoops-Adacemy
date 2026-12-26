import { expect, test } from '@playwright/test';

const plan = {
  key: 'training:ot12:three-months',
  type: 'training',
  fulfillmentType: 'digital_training',
  id: 'ot12',
  purchaseOption: 'three-months',
  name: { en: 'Test training', ar: 'تدريب' },
  price: 42,
  quantity: 1,
};
const standard = {
  ...plan,
  key: 'training:ot01:default',
  id: 'ot01',
  purchaseOption: null,
  price: 15,
};
const gear = {
  key: 'product:tee:M',
  type: 'product',
  fulfillmentType: 'physical',
  id: 'tee',
  sku: 'LHA-TEE-M',
  name: { en: 'Test gear', ar: 'قميص' },
  price: 20,
  quantity: 1,
};

async function prepare(
  page,
  baseURL,
  {
    items = [],
    country = 'LY',
    lang = 'en',
    draft,
    currency = 'USD',
    analytics = false,
    cards = false,
    availablePeriods,
  } = {},
) {
  const origin = new URL(baseURL).origin;
  const fixture = { orders: [], activity: [], payments: [], accept: true, cash: true };
  await page.addInitScript(
    ({ items, country, lang, currency, draft, analytics }) => {
      if (sessionStorage.getItem('training-cash-ready')) return;
      sessionStorage.setItem('training-cash-ready', '1');
      localStorage.setItem('lha-cookie-consent', JSON.stringify({ analytics }));
      localStorage.setItem('lha-language', lang);
      localStorage.setItem('lha-commerce-version-country:guest', '1');
      localStorage.setItem('lha-checkout-country:guest', JSON.stringify(country));
      localStorage.setItem('lha-display-currency:guest', JSON.stringify(currency));
      localStorage.setItem('lha-cart:guest', JSON.stringify(items));
      if (draft)
        sessionStorage.setItem(
          'lha-checkout-form:guest',
          JSON.stringify({
            expires: Date.now() + 600000,
            form: draft,
          }),
        );
    },
    { items, country, lang, currency, draft, analytics },
  );
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/commerce-settings') {
      const view = url.searchParams.get('view');
      if (view === 'payment-methods')
        return route.fulfill({
          json: {
            methods: cards ? ['cash_on_delivery', 'libyan_card'] : ['cash_on_delivery'],
            ...(fixture.cash ? { trainingCashCountries: ['LY'] } : {}),
          },
        });
      if (view === 'training-offers')
        return route.fulfill({
          json: {
            offers: [
              {
                publicId: 'LHA-ONLINE-OT12',
                currency: 'USD',
                price: 18,
                tiers: { 'one-month': 18, 'three-months': 42, 'six-months': 67 },
                availablePeriods,
              },
              { publicId: 'LHA-ONLINE-OT01', currency: 'USD', price: 15, tiers: { standard: 15 } },
            ],
          },
        });
      return route.fulfill({ json: { ok: true, usdToLydRate: 9 } });
    }
    if (url.pathname === '/api/order-notification') {
      const data = request.postDataJSON();
      fixture.orders.push({ ...data, sync: JSON.parse(data.syncPayload) });
      if (!fixture.accept) return route.fulfill({ status: 429, json: { ok: false } });
      return route.fulfill({
        json: {
          ok: true,
          provider: 'center-vision',
          centerVision: 'synced',
          orderNumber: 'LH-ORD-0000123',
          centerVisionOrderPublicId: 'LH-ORD-0000123',
        },
      });
    }
    if (url.pathname === '/api/storefront' && url.searchParams.get('action') === 'activity') {
      fixture.activity.push(request.postDataJSON().event);
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/api/storefront' && url.searchParams.get('action') === 'payment') {
      fixture.payments.push(request.postDataJSON());
      return route.fulfill({ status: 503, json: { ok: false } });
    }
    return route.fulfill({ json: { user: null } });
  });
  return fixture;
}

async function details(form) {
  for (const [field, value] of Object.entries({
    email: 'buyer@example.invalid',
    'given-name': 'Test',
    'family-name': 'Buyer',
    'address-line1': 'Test street',
    'address-level2': 'Tripoli',
  }))
    await form.locator('[autocomplete="' + field + '"]').fill(value);
  await form.locator('[type=checkbox]').check();
}

const bag = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest')));

test('a shorter central training window blocks unavailable plans on both payment paths', async ({
  page,
  baseURL,
}) => {
  const fixture = await prepare(page, baseURL, {
    items: [plan],
    cards: true,
    availablePeriods: ['one-month'],
  });
  const availability = () =>
    page.locator('head script[type="application/ld+json"]').evaluateAll((nodes) =>
      nodes
        .map((node) => JSON.parse(node.textContent))
        .filter((data) => data['@type'] === 'Course')
        .map((course) => course.offers.availability),
    );
  await page.goto('/online-training/bodyweight-work?plan=three-months');
  await expect(page.locator('.training-active-price')).toContainText('42');
  await expect(page.locator('.purchase-primary')).toBeDisabled();
  await expect.poll(availability).toEqual(['https://schema.org/OutOfStock']);
  await page.goto('/checkout');
  await expect(page.getByTestId('training-payment-unavailable')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue as guest' })).toHaveCount(0);
  await expect(page.locator('.checkout-form [type=submit]')).toHaveCount(0);
  expect(await bag(page)).toMatchObject([
    { id: plan.id, purchaseOption: 'three-months', price: 42 },
  ]);
  await page.goto('/online-training/bodyweight-work?plan=one-month');
  await expect(page.locator('.training-active-price')).toContainText('18');
  await expect(page.locator('.purchase-primary')).toBeEnabled();
  await expect.poll(availability).toEqual(['https://schema.org/InStock']);
  expect(fixture.orders).toEqual([]);
  expect(fixture.payments).toEqual([]);
});

test('Libyan training cash uses the chosen central tier, collects an address and skips shipping', async ({
  page,
  baseURL,
}) => {
  const fixture = await prepare(page, baseURL, { currency: 'LYD', analytics: true });
  await page.goto('/online-training/bodyweight-work?plan=three-months');
  const purchase = page.locator('.purchase-primary');
  await expect(purchase).toBeEnabled();
  await expect(page.getByTestId('training-payment-unavailable')).toHaveCount(0);
  await purchase.click();
  await expect
    .poll(() => bag(page))
    .toMatchObject([{ id: plan.id, purchaseOption: 'three-months', price: 42 }]);
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  const form = page.locator('.checkout-form');
  const submit = form.locator('[type=submit]');
  await expect(form.getByRole('radio', { name: /cash on delivery/i })).toBeChecked();
  await expect(form.getByRole('radio', { name: /online payment/i })).toHaveCount(0);
  // The LYD collection policy rounds each converted unit up to the next 5.
  await expect(submit).toContainText('380');
  await submit.click();
  await expect(form.locator('[autocomplete="address-line1"]')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(fixture.orders).toHaveLength(0);
  await details(form);
  fixture.accept = false;
  // A 429 without Retry-After gets a bounded 60 s local pause. Control the
  // wall clock so the test checks both sides of that boundary without sleeping.
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(new Date(now));
  await submit.click();
  await expect(form.getByRole('alert')).toContainText('could not be fully confirmed');
  expect(await bag(page)).toHaveLength(1);
  expect(fixture.activity).not.toContain('order_confirmed');
  fixture.accept = true;
  expect(fixture.orders).toHaveLength(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lha-cash-pause:guest')))).toBe(
    now + 60000,
  );
  await page.clock.setFixedTime(new Date(now + 59999));
  await submit.click();
  expect(fixture.orders).toHaveLength(1);
  await expect(page.locator('.order-confirmed')).toHaveCount(0);
  await page.clock.setFixedTime(new Date(now + 60000));
  await submit.click();
  await expect(page.locator('.order-confirmed')).toContainText('LH-ORD-0000123');
  expect(fixture.orders).toHaveLength(2);
  expect(fixture.orders[1].sync.idempotencyKey).toBe(fixture.orders[0].sync.idempotencyKey);
  expect(fixture.orders[1]).toMatchObject({
    canonicalCurrency: 'USD',
    canonicalSubtotal: '42',
    canonicalShippingTotal: '0',
    total: '380',
    sync: {
      paymentMethod: 'cash_on_delivery',
      currency: 'USD',
      accountScope: 'guest',
      shipping: { country: 'LY', address: 'Test street', city: 'Tripoli' },
      items: [
        {
          type: 'training',
          fulfillmentType: 'digital_training',
          productId: 'ot12',
          purchaseOption: 'three-months',
          quantity: 1,
          unitPrice: 42,
        },
      ],
    },
  });
  await expect.poll(() => bag(page)).toEqual([]);
  await expect
    .poll(() =>
      fixture.activity.filter((name) => ['checkout_submit', 'order_confirmed'].includes(name)),
    )
    .toEqual(['checkout_submit', 'checkout_submit', 'order_confirmed']);
  expect(fixture.payments).toHaveLength(0);
});

test('Arabic mixed cash checkout keeps a standard plan separate from the physical SKU', async ({
  page,
  baseURL,
}) => {
  const fixture = await prepare(page, baseURL, {
    items: [standard, gear],
    lang: 'ar',
    currency: 'LYD',
  });
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'المتابعة كضيف' }).click();
  const form = page.locator('.checkout-form');
  await details(form);
  const phone = form.locator('[autocomplete=tel]');
  await expect(phone).toHaveAttribute('required', '');
  await phone.fill('٠٩١٠٠٠٠٠٠٠');
  await expect(phone).toHaveValue('0910000000');
  await expect(form.locator('[type=submit]')).toContainText('335');
  await form.locator('[type=submit]').click();
  await expect(page.locator('.order-confirmed')).toContainText('LH-ORD-0000123');
  expect(fixture.orders).toHaveLength(1);
  expect(fixture.orders[0]).toMatchObject({
    shippingTotal: '20',
    total: '335',
    sync: {
      items: [
        { type: 'training', productId: 'ot01', purchaseOption: null, quantity: 1, unitPrice: 15 },
        { type: 'product', sku: gear.sku, fulfillmentType: 'physical', quantity: 1 },
      ],
    },
  });
  expect(fixture.activity).toEqual([]);
});

test('a restored foreign training draft can switch to Libya, then loses cash when the country changes or Center revokes it', async ({
  page,
  baseURL,
}) => {
  const fixture = await prepare(page, baseURL, { items: [plan], draft: { country: 'TN' } });
  await page.goto('/checkout');
  const form = page.locator('.checkout-form');
  const cash = form.getByRole('radio', { name: /cash on delivery/i });
  const submit = form.locator('[type=submit]');
  const country = async (code) => {
    await form.locator('.country-combobox__trigger').click();
    await form.getByRole('combobox').fill(code);
    await form.getByRole('combobox').press('Enter');
  };
  await expect(submit).toBeDisabled();
  await expect(cash).toHaveCount(0);
  await country('LY');
  await expect(cash).toBeChecked();
  await expect(submit).toBeEnabled();
  await country('CA');
  await expect(cash).toHaveCount(0);
  await expect(submit).toBeDisabled();
  await country('LY');
  await expect(cash).toBeChecked();
  fixture.cash = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByTestId('training-payment-unavailable')).toBeVisible();
  await expect(submit).toHaveCount(0);
  expect(await bag(page)).toHaveLength(1);
  expect(fixture.orders).toEqual([]);
});

test('non-Libyan shoppers cannot add a cash-only plan', async ({ page, baseURL }) => {
  await prepare(page, baseURL, { country: 'TN' });
  await page.goto('/online-training/bodyweight-work');
  await expect(page.getByTestId('training-payment-unavailable')).toBeVisible();
  await expect(page.locator('.training-active-price')).toContainText('18');
  await expect(page.locator('.purchase-primary')).toBeDisabled();
  expect(await bag(page)).toEqual([]);
  const notice = page.getByTestId('training-payment-unavailable');
  await expect(notice).toContainText('address in Libya');
  await notice.locator('#training-country').click();
  await notice.getByRole('combobox').fill('LY');
  await notice.getByRole('combobox').press('Enter');
  await expect(notice).toHaveCount(0);
  await expect(page.locator('.purchase-primary')).toBeEnabled();
  expect(await bag(page)).toEqual([]);
});

test('switching to a configured hosted method on digital training sends no collection address or cash order', async ({
  page,
  baseURL,
}) => {
  const fixture = await prepare(page, baseURL, { items: [plan], cards: true });
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  const form = page.locator('.checkout-form');
  await expect(form.getByRole('radio', { name: /cash on delivery/i })).toBeChecked();
  await details(form);
  await form.getByRole('radio', { name: /online payment/i }).check();
  await expect(form.locator('[autocomplete="address-line1"]')).toHaveCount(0);
  await form.locator('[type=submit]').click();
  await expect(form.getByRole('alert')).toContainText('Your order was not confirmed');
  expect(fixture.payments).toMatchObject([
    {
      method: 'libyan_card',
      country: 'LY',
      currency: 'USD',
      shipping: null,
      expectedSubtotal: 42,
      shippingTotal: 0,
      quotedTotal: 42,
      items: [{ id: 'ot12', purchaseOption: 'three-months', unitPrice: 42 }],
    },
  ]);
  expect(fixture.orders).toHaveLength(0);
  expect(await bag(page)).toHaveLength(1);
});
