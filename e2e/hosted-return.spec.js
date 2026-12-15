import { expect, test } from '@playwright/test';

const order = 'LH-ORD-0000037';
const merchant = 'https://merchant.invalid/checkout';
const success = '/checkout/success?ref=' + order;
const bag = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest')));
const training = {
  key: 'training:ot12:three-months',
  type: 'training',
  fulfillmentType: 'digital_training',
  id: 'ot12',
  purchaseOption: 'three-months',
  name: { en: 'Test training', ar: 'تدريب' },
  price: 42,
  quantity: 1,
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

async function checkout({ page, context, baseURL }, country) {
  const origin = new URL(baseURL).origin;
  const language = await page.evaluate(() => (navigator.language.startsWith('ar') ? 'ar' : 'en'));
  const fixture = { attempts: [], checks: [], events: [], status: 'pending', amountMinor: 4200 };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href === merchant)
      return route.fulfill({
        contentType: 'text/html',
        body: '<a href="' + origin + success + '">Return to academy</a>',
      });
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/commerce-settings') {
      if (url.searchParams.get('view') === 'payment-methods')
        return route.fulfill({ json: { methods: ['libyan_card', 'international_card'] } });
      return route.fulfill({ json: { ok: true, usdToLydRate: 9 } });
    }
    if (url.pathname === '/api/storefront') {
      const action = url.searchParams.get('action');
      if (action === 'activity') {
        const event = request.postDataJSON();
        expect(Object.keys(event)).toEqual(['event']);
        expect(await request.headerValue('cookie')).toBeNull();
        expect(await request.headerValue('referer')).toBeNull();
        fixture.events.push(event.event);
        return route.fulfill({ status: 204 });
      }
      if (action === 'payment') {
        fixture.attempts.push(request.postDataJSON());
        return route.fulfill({
          // An inert same-origin cookie checks how credentials travel in a real browser.
          headers: { 'Set-Cookie': 'fixture=proof; HttpOnly; Path=/; SameSite=Lax' },
          json: { ok: true, url: merchant, sessionId: order },
        });
      }
      if (action === 'payment-status') {
        expect(request.method()).toBe('POST');
        expect(await request.headerValue('cookie')).toContain('fixture=proof');
        expect(request.postDataJSON()).toEqual({ orderNumber: order, accountScope: 'guest' });
        fixture.checks.push(fixture.status);
        return route.fulfill({
          json: {
            ok: true,
            orderNumber: order,
            status: fixture.status,
            amountMinor: fixture.amountMinor,
            currencyCode: 'USD',
          },
        });
      }
    }
    return route.fulfill({ json: { user: null } });
  });
  await page.addInitScript(
    ({ origin, country, training, language }) => {
      if (location.origin !== origin || sessionStorage.getItem('hosted-fixture')) return;
      sessionStorage.setItem('hosted-fixture', '1');
      localStorage.setItem('lha-cart:guest', JSON.stringify([training]));
      localStorage.setItem('lha-language', language);
      localStorage.setItem('lha-checkout-country:guest', JSON.stringify(country));
      localStorage.setItem('lha-display-currency:guest', JSON.stringify('USD'));
      localStorage.setItem('lha-cookie-consent', JSON.stringify({ analytics: true }));
    },
    { origin, country, training, language },
  );
  await page.goto('/checkout');
  await page
    .getByRole('button', { name: language === 'ar' ? 'الدفع كضيف' : 'Checkout as Guest' })
    .click();
  const form = page.locator('.checkout-form');
  await expect(form.getByRole('radio', { name: /online payment|الدفع الإلكتروني/i })).toBeChecked();
  await form.locator('[autocomplete=email]').fill('test@example.invalid');
  await form.locator('[type=checkbox]').check();
  await form.locator('[type=submit]').click();
  await expect(page).toHaveURL(merchant);
  await expect
    .poll(() => fixture.events.filter((event) => event === 'checkout_submit'))
    .toHaveLength(1);
  expect(fixture.attempts).toMatchObject([
    {
      accountScope: 'guest',
      locale: language,
      country,
      currency: 'USD',
      quotedTotal: 42,
      shippingTotal: 0,
      method: country === 'LY' ? 'libyan_card' : 'international_card',
      items: [{ id: training.id, purchaseOption: training.purchaseOption, quantity: 1 }],
    },
  ]);
  return fixture;
}

test('pending and mismatched returns preserve the bag, then a paid retry settles the original lines once', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = await checkout({ page, context, baseURL }, 'LY');
  // The customer continues shopping in another tab during the hosted payment.
  const other = await context.newPage();
  await other.goto('/cart');
  await other.evaluate(
    (items) => localStorage.setItem('lha-cart:guest', JSON.stringify(items)),
    [training, gear],
  );
  await page.getByRole('link', { name: 'Return to academy' }).click();
  await expect.poll(() => fixture.checks).toContain('pending');
  await expect(page.locator('.return-title')).toHaveText(
    /Payment confirmation pending|بانتظار تأكيد الدفع/,
  );
  expect(await bag(page)).toEqual([training, gear]);
  expect(fixture.events).not.toContain('order_confirmed');

  // Even an explicit success flag cannot authorize a different order.
  const before = fixture.checks.length;
  await page.goto('/checkout/success?ref=LH-ORD-0000038&status=paid');
  await expect(page.locator('.return-reference')).toContainText('LH-ORD-0000038');
  expect(fixture.checks).toHaveLength(before);
  expect(await bag(page)).toEqual([training, gear]);

  fixture.status = 'paid';
  fixture.amountMinor = 4201;
  const mismatched = page.waitForResponse('**/api/storefront?action=payment-status');
  await page.goto(success);
  await mismatched;
  await expect(page.locator('.return-title')).toHaveText(
    /Payment confirmation pending|بانتظار تأكيد الدفع/,
  );
  expect(await bag(page)).toEqual([training, gear]);
  expect(fixture.events).not.toContain('order_confirmed');

  fixture.amountMinor = 4200;
  fixture.status = 'pending';
  const retry = page.waitForResponse('**/api/storefront?action=payment-status');
  await page.reload();
  await retry;
  fixture.status = 'paid';
  await expect(page).toHaveURL(new URL('/order-tracking/' + order, baseURL).href);
  await expect.poll(() => bag(page)).toEqual([gear]);
  await expect
    .poll(() => fixture.events.filter((name) => name === 'order_confirmed'))
    .toHaveLength(1);

  // Re-adding the same plan after payment must survive an old return link.
  await other.evaluate(
    (items) => localStorage.setItem('lha-cart:guest', JSON.stringify(items)),
    [gear, training],
  );
  const total = fixture.checks.length;
  await page.goto(success);
  await expect(page.locator('.return-reference')).toContainText(order);
  expect(await bag(page)).toEqual([gear, training]);
  expect(fixture.checks).toHaveLength(total);
  expect(fixture.attempts).toHaveLength(1);
  expect(fixture.events.filter((name) => name === 'order_confirmed')).toHaveLength(1);
});

test('international payment settles without analytics when consent is revoked in another tab', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = await checkout({ page, context, baseURL }, 'FR');
  const other = await context.newPage();
  await other.goto('/cart');
  await other.evaluate(() =>
    localStorage.setItem('lha-cookie-consent', JSON.stringify({ analytics: false })),
  );
  fixture.status = 'paid';
  await page.getByRole('link', { name: 'Return to academy' }).click();
  await expect(page).toHaveURL(new URL('/order-tracking/' + order, baseURL).href);
  await expect.poll(() => bag(page)).toEqual([]);
  expect(fixture.checks).toEqual(['paid']);
  expect(fixture.events).not.toContain('order_confirmed');
});
