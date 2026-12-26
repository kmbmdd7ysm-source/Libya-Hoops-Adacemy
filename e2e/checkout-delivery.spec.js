import { configuredPayment } from './fixtures/centralPayment.js';
import { centralAccount } from './fixtures/centralAccount.js';
import { test, expect } from '@playwright/test';

const gear = {
  key: 'product:p014:white-XL',
  type: 'product',
  id: 'p014',
  sku: 'LHA-TEE-WIN-WH-XL',
  name: { en: 'LHA Win Tee', ar: 'تيشيرت LHA Win' },
  image: '/images/products/all-i-know-is-win-tee-white.webp',
  price: 12,
  quantity: 2,
  maxStock: 10,
  size: 'XL',
  color: 'white',
  href: '/products/all-i-know-is-win-tee',
};
const plan = {
  key: 'training:ot12:three-months',
  type: 'training',
  id: 'ot12',
  purchaseOption: 'three-months',
  name: { en: 'LHA Build — 3 Months', ar: 'برنامج LHA Build — 3 أشهر' },
  price: 40,
  quantity: 1,
  image: '/images/training/full-body-strength.webp',
};

async function prepare(
  page,
  baseURL,
  { items = [gear], lang = 'en', width = 390, currency = 'USD', country = 'LY' } = {},
) {
  const origin = new URL(baseURL).origin;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false } });
    return route.continue();
  });
  await page.addInitScript(
    ({ items, lang, currency, country }) => {
      if (sessionStorage.getItem('fixture-ready')) return;
      localStorage.setItem('lha-language', lang);
      localStorage.setItem('lha-cookie-consent', '{}');
      localStorage.setItem('lha-cart:guest', JSON.stringify(items));
      localStorage.setItem('lha-commerce-version-country:guest', '1');
      localStorage.setItem('lha-checkout-country:guest', JSON.stringify(country));
      localStorage.setItem('lha-display-currency:guest', JSON.stringify(currency));
      sessionStorage.setItem('fixture-ready', '1');
    },
    { items, lang, currency, country },
  );
  await page.setViewportSize({ width, height: 850 });
}

for (const lang of ['ar', 'en'])
  for (const width of [320, 390, 768, 1440]) {
    test(
      'bag and checkout use the same unit price, delivery and total in LYD · ' + lang + ' ' + width,
      async ({ page, baseURL }) => {
        await prepare(page, baseURL, { lang, width, currency: 'LYD' });
        await page.goto('/cart');
        await expect(page.locator('.cart-line-price')).toContainText('220');
        await expect(page.locator('.cart-summary .total')).toContainText('240');
        await page.locator('.cart-summary a[href="/checkout"]').click();
        const summary = page.locator('.checkout-summary');
        if (width < 900) {
          const toggle = summary.getByRole('button');
          await expect(toggle).toContainText('240');
          await toggle.click();
          await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        }
        await expect(summary.locator('.summary-item')).toContainText('XL');
        await expect(summary.locator('.summary-row').nth(1)).toContainText('20');
        await expect(summary.locator('.summary-row.total')).toContainText('240');
        await expect(page.locator('main')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page
          .getByRole('button', { name: lang === 'ar' ? 'المتابعة كضيف' : 'Continue as guest' })
          .click();
        const form = page.locator('.checkout-form');
        await expect(form.locator('[type=submit]')).toContainText('240');
        await form.locator('[type=submit]').click();
        await expect(form.locator('[type=email]')).toBeFocused();
        const email = form.locator('[type=email]');
        await expect(email).toHaveAttribute('aria-describedby', 'checkout-email-error');
        await email.fill('fixture@lha.example');
        await expect(email).not.toHaveAttribute('aria-invalid', 'true');
        await form.locator('[autocomplete="address-line1"]').fill('Fixture address');
        await form.locator('a[href="/terms"]').click();
        await page.goBack();
        await expect(page.locator('.checkout-form [autocomplete="address-line1"]')).toHaveValue(
          'Fixture address',
        );
        await page.reload();
        await expect(page.locator('.checkout-form input[type=email]')).toHaveValue(
          'fixture@lha.example',
        );
      },
    );
  }

test('quantity and delivery country change the final amount', async ({ page, baseURL }) => {
  await prepare(page, baseURL, { items: [{ ...gear, price: 35, quantity: 1 }] });
  await page.goto('/cart');
  await expect(page.locator('.cart-summary .total')).toContainText('37.22');
  await page.locator('.cart-line .qty-selector button').last().click();
  await expect(page.locator('.cart-summary .total')).toContainText('70.00');
  await expect(page.locator('.cart-summary')).toContainText('Free');
  await page.locator('.cart-summary a[href="/checkout"]').click();
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.locator('.country-combobox__trigger').click();
  await page.getByRole('combobox').fill('CA');
  await page.getByRole('combobox').press('Enter');
  await expect(page.locator('.checkout-summary-toggle')).toContainText(/subtotal.*70.00/i);
  await expect(page.locator('.checkout-form [type=submit]')).toBeDisabled();
  await expect(page.getByRole('radio', { name: /cash on delivery/i })).toHaveCount(0);
  await page.locator('.checkout-heading a').click();
  await expect(page.locator('.cart-summary .total')).toHaveCount(0);
  await expect(page.locator('.cart-summary')).toContainText('Libya only');
  await expect(page.locator('.cart-lines .freeship-note')).toHaveCount(0);
});

test('a sign-in from checkout carries the selected guest lines into the account once', async ({
  page,
  baseURL,
}) => {
  await prepare(page, baseURL);
  const session = await centralAccount(page, baseURL, {
    verified: false,
    email: 'checkout-test@lha.example',
  });
  await page.goto('/checkout');
  await page.getByRole('link', { name: 'Create Account', exact: true }).click();
  const form = page.locator('.account-access-form');
  await form.locator('[autocomplete=name]').fill('Test Player');
  await form.locator('input[type=email]').fill('checkout-test@lha.example');
  await form.locator('input[type=password]').first().fill('Test-password-5872');
  await form.locator('input[type=password]').last().fill('Test-password-5872');
  await form.locator('button[type=submit]').click();
  await expect(page.getByText(/check your email to verify/i).first()).toBeVisible();
  await session.confirmFromEmail();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.locator('.checkout-form input[type=email]')).toHaveValue(
    'checkout-test@lha.example',
  );
  await expect(page.locator('.checkout-summary-toggle')).toContainText('(2)');
  await page.reload();
  await expect(page.locator('.checkout-summary-toggle')).toContainText('(2)');
  await expect(page.locator('.checkout-form input[type=email]')).toHaveValue(
    'checkout-test@lha.example',
  );
});

test('mixed order sends the selected plan and physical address and reuses the attempt on an unchanged retry', async ({
  page,
  baseURL,
}) => {
  await prepare(page, baseURL, { items: [gear, plan] });
  await configuredPayment(page);
  const requests = [];
  await page.route('**/api/storefront?action=payment', (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { error: 'fixture only' } });
  });
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  const form = page.locator('.checkout-form');
  await expect(form).toContainText('Only gear ships to this address');
  for (const [name, value] of Object.entries({
    email: 'fixture@lha.example',
    'given-name': 'Test',
    'family-name': 'Player',
    'address-line1': 'Fixture street',
    'address-level2': 'Tripoli',
  })) {
    await form.locator('[autocomplete="' + name + '"]').fill(value);
  }
  await form.locator('[type=checkbox]').check();
  await form.locator('[type=submit]').click();
  await expect(form.locator('#checkout-phone-error')).toBeVisible();
  expect(requests).toHaveLength(0);
  await form.locator('[autocomplete=tel]').fill('0910000000');
  for (let i = 0; i < 3; i++) {
    if (i === 2) await form.locator('[autocomplete="address-line1"]').fill('Second fixture street');
    await form.locator('[type=submit]').click();
    await expect.poll(() => requests.length).toBe(i + 1);
  }
  expect(requests[0].items.map((i) => i.quantity)).toEqual([2, 1]);
  expect(requests[0].items[1].purchaseOption).toBe('three-months');
  expect(requests[0].idempotencyKey).toBe(requests[1].idempotencyKey);
  expect(requests[0].idempotencyKey).not.toBe(requests[2].idempotencyKey);
});

test('verified order lookup distinguishes an unavailable service from a missing order', async ({
  page,
  baseURL,
}) => {
  await prepare(page, baseURL);
  const statuses = [];
  await page.route('**/api/center-vision-order-lookup', (route) => {
    const status = statuses.length === 0 ? 503 : 404;
    statuses.push(status);
    return route.fulfill({ status, json: status === 503 ? { error: 'fixture' } : { order: null } });
  });
  await page.goto('/order-tracking');
  const form = page.locator('.track-form');
  await form.locator('[name=orderNumber]').fill('LH-ORD-QA');
  await form.locator('[name=email]').fill('test@lha.example');
  await form.locator('[type=submit]').click();
  await expect(page.locator('main [role=alert]')).toContainText('No matching order');
  expect(statuses).toEqual([]);
  await form.locator('[name=orderNumber]').fill('LH-ORD-7654321');
  await form.locator('[type=submit]').click();
  await expect(page.locator('main [role=alert]')).toContainText('temporarily unavailable');
  expect(statuses).toEqual([503]);
  await form.locator('[type=submit]').click();
  await expect(page.locator('main [role=alert]')).toContainText('No matching order');
  expect(statuses).toEqual([503, 404]);
});

test('a restored event seat keeps its registration and guest scope through checkout', async ({
  page,
  baseURL,
}) => {
  const registrationId = 'LHA-EVR-0000054';
  const event = {
    id: 'ev54',
    key: 'event:ev54:' + registrationId,
    type: 'event',
    fulfillmentType: 'event_registration',
    name: { en: 'Academy registration', ar: 'تسجيل الفعالية' },
    price: 18.5,
    quantity: 1,
    registrationId,
    eventPublicId: 'LHA-EV-000054',
  };
  await prepare(page, baseURL, {
    items: [{ ...event, key: 'old-event-line', quantity: 4, price: 70 }, event],
  });
  await configuredPayment(page);
  let payment;
  await page.route('**/api/storefront?action=payment', (route) => {
    payment = route.request().postDataJSON();
    return route.fulfill({ status: 503, json: { ok: false } });
  });
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  const form = page.locator('.checkout-form');
  await form.locator('input[type=email]').fill('fixture@example.invalid');
  await form.locator('input[type=checkbox]').check();
  await form.locator('button[type=submit]').click();
  await expect.poll(() => payment?.items?.length).toBe(1);
  expect(payment.accountScope).toBe('guest');
  expect(payment.items[0]).toMatchObject({
    type: 'event',
    fulfillmentType: 'event_registration',
    registrationId,
    eventPublicId: 'LHA-EV-000054',
    quantity: 1,
    unitPrice: 18.5,
  });
  await expect(form.getByRole('alert')).toBeVisible();
});

for (const [lang, width, detected] of [
  ['en', 1366, 'TN'],
  ['ar', 390, 'LY'],
]) {
  test(`destination follows detection through drawer, bag and checkout · ${lang}`, async ({
    page,
    baseURL,
  }) => {
    await prepare(page, baseURL, { lang, width, country: '', currency: 'LYD' });
    const release = Promise.withResolvers();
    let requests = 0;
    await page.route('**/api/geo', async (route) => {
      requests++;
      await release.promise;
      await route.fulfill({ json: { country: detected } });
    });
    await page.goto('/cart', { waitUntil: 'domcontentloaded' });
    const totals = page.locator('.cart-summary .bag-totals');
    await expect(totals).toContainText('220');
    await expect(totals.locator('.total')).toHaveCount(0);
    await expect(totals).toContainText(/after country selection|بعد اختيار البلد/);
    await page.locator('header .cart-btn:visible').first().click();
    const drawer = page.locator('.cart-drawer.open');
    await expect(drawer.locator('.bag-totals')).toContainText('220');
    await expect(drawer.locator('.summary-row.total')).toHaveCount(0);
    release.resolve();
    for (const region of [drawer, page.locator('.cart-summary')]) {
      if (detected === 'LY') {
        await expect(region.locator('.summary-row.total')).toContainText('240');
      } else {
        await expect(region).toContainText('Libya only');
        await expect(region.locator('.summary-row.total')).toHaveCount(0);
        await expect(region.locator('.freeship-track')).toHaveCount(0);
      }
    }
    await drawer.locator('.cart-drawer-foot .btn-primary').click();
    await page.getByRole('button', { name: /Continue as guest|المتابعة كضيف/i }).click();
    const form = page.locator('.checkout-form');
    const summary = page.locator('.checkout-summary');
    const cash = form.getByRole('radio', { name: /Cash on Delivery|الدفع نقدًا/ });
    await expect(form.locator('input[name=country]')).toHaveValue(detected);
    const next = detected === 'LY' ? 'TN' : 'LY';
    for (const country of [detected, next]) {
      if (country === next) {
        await form.locator('.country-combobox__trigger').click();
        const search = form.getByRole('combobox');
        await search.fill(country);
        await search.press('Enter');
        await expect(form.locator('input[name=country]')).toHaveValue(country);
      }
      if (country === 'LY') {
        await expect(summary.locator('.summary-row.total')).toContainText('240');
        await expect(cash).toBeChecked();
        await expect(form.locator('a[href="/contact"]')).toHaveCount(0);
      } else {
        await expect(summary.locator('.summary-row.total')).toHaveCount(0);
        await expect(form.getByRole('radio')).toHaveCount(0);
        await expect(form.locator('a[href="/contact"]')).toHaveCount(1);
        await expect(form.locator('[type=submit]')).toBeDisabled();
      }
    }
    expect(requests).toBe(1);
  });
}

test('failed geo never infers Libya from Arabic or LYD and recovers on an explicit destination', async ({
  page,
  baseURL,
}) => {
  await prepare(page, baseURL, { country: '', currency: 'LYD', lang: 'ar', width: 320 });
  let reads = 0;
  await page.route('**/api/geo', (route) => {
    reads++;
    return route.fulfill({ status: 503, json: { country: 'LY' } });
  });
  await page.goto('/checkout');
  await page.getByRole('button', { name: /المتابعة كضيف/ }).click();
  const form = page.locator('.checkout-form');
  const country = form.locator('.country-combobox__trigger');
  await expect(country).toContainText('اختر البلد');
  await expect(form.locator('input[name=country]')).toHaveValue('');
  await expect(form.getByRole('radio')).toHaveCount(0);
  await expect(form.locator('button[type=submit]')).toBeDisabled();
  await expect(page.locator('.checkout-summary-toggle')).toContainText('220');
  await expect(page.locator('.checkout-summary .total, .freeship-track')).toHaveCount(0);
  await expect(form.locator('a[href="/contact"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await country.click();
  await form.getByRole('combobox').fill('LY');
  await form.getByRole('combobox').press('Enter');
  await expect(form.getByRole('radio', { name: /الدفع نقدًا/ })).toBeChecked();
  await expect(page.locator('.checkout-summary-toggle')).toContainText('240');
  await page.reload();
  await expect(page.locator('.checkout-summary-toggle')).toContainText('240');
  expect(reads).toBe(1);
});
