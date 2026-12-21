import { expect, test as base } from '@playwright/test';
import { preview } from 'vite';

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

// WebKit intercepts routes before it attaches cookies. Observe both the
// HttpOnly status proof and anonymous activity at the actual HTTP boundary.
async function storefront(req, res, fixture) {
  const action = new URL(req.url, 'http://localhost').searchParams.get('action');
  let raw = '';
  req.setEncoding('utf8');
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const reply = (data) => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  expect(req.method).toBe('POST');
  if (action === 'activity') {
    expect(Object.keys(body)).toEqual(['event']);
    expect(req.headers.cookie).toBeUndefined();
    expect(req.headers.referer).toBeUndefined();
    fixture.events.push(body.event);
    res.writeHead(204);
    return res.end();
  }
  if (action === 'payment') {
    fixture.attempts.push(body);
    res.setHeader('Set-Cookie', 'fixture=proof; HttpOnly; Path=/; SameSite=Lax');
    return reply({ ok: true, url: merchant, sessionId: order });
  }
  expect(action).toBe('payment-status');
  expect(req.headers.cookie?.split(/; */)).toContain('fixture=proof');
  expect(body).toEqual({ orderNumber: order, accountScope: 'guest' });
  fixture.checks.push(fixture.status);
  return reply({
    ok: true,
    orderNumber: order,
    status: fixture.status,
    amountMinor: fixture.amountMinor,
    currencyCode: 'USD',
  });
}

const test = base.extend({
  store: async ({ context }, use) => {
    const fixture = { attempts: [], checks: [], events: [], status: 'pending', amountMinor: 4200 };
    let failure;
    const server = await preview({
      configFile: false,
      envFile: false,
      preview: { host: '127.0.0.1', port: 0, cors: false },
      plugins: [
        {
          name: 'hosted-checkout-fixture',
          configurePreviewServer({ middlewares }) {
            middlewares.use('/api/storefront', (req, res) => {
              storefront(req, res, fixture).catch((error) => {
                failure ??= error;
                res.writeHead(500);
                res.end();
              });
            });
          },
        },
      ],
    });
    try {
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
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
          if (url.searchParams.get('view') === 'training-offers')
            return route.fulfill({
              json: {
                offers: [
                  {
                    publicId: 'LHA-ONLINE-OT12',
                    currency: 'USD',
                    price: 18,
                    tiers: { 'one-month': 18, 'three-months': 42, 'six-months': 67 },
                  },
                ],
              },
            });
          return route.fulfill({ json: { ok: true, usdToLydRate: 9 } });
        }
        if (url.pathname === '/api/storefront') return route.continue();
        return route.fulfill({ json: { user: null } });
      });
      await use({ fixture, origin });
    } finally {
      await server.close();
    }
    if (failure) throw failure;
  },
});

async function checkout({ page, store }, country) {
  const { origin, fixture } = store;
  const language = await page.evaluate(() => (navigator.language.startsWith('ar') ? 'ar' : 'en'));
  await page.addInitScript(
    ({ origin, country, training, language }) => {
      if (location.origin !== origin || sessionStorage.getItem('hosted-fixture')) return;
      sessionStorage.setItem('hosted-fixture', '1');
      localStorage.setItem('lha-cart:guest', JSON.stringify([training]));
      localStorage.setItem('lha-language', language);
      localStorage.setItem('lha-commerce-version-country:guest', '1');
      localStorage.setItem('lha-checkout-country:guest', JSON.stringify(country));
      localStorage.setItem('lha-display-currency:guest', JSON.stringify('USD'));
      localStorage.setItem('lha-cookie-consent', JSON.stringify({ analytics: true }));
    },
    { origin, country, training, language },
  );
  await page.goto(origin + '/checkout');
  await page
    .getByRole('button', { name: language === 'ar' ? 'المتابعة كضيف' : 'Continue as guest' })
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
  store,
}) => {
  const fixture = await checkout({ page, store }, 'LY');
  // The customer continues shopping in another tab during the hosted payment.
  const other = await context.newPage();
  await other.goto(store.origin + '/cart', { waitUntil: 'domcontentloaded' });
  await expect(other.locator('.site-header[data-hydrated="true"]')).toBeVisible();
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
  await page.goto(store.origin + '/checkout/success?ref=LH-ORD-0000038&status=paid');
  await expect(page.locator('.return-reference')).toContainText('LH-ORD-0000038');
  expect(fixture.checks).toHaveLength(before);
  expect(await bag(page)).toEqual([training, gear]);

  fixture.status = 'paid';
  fixture.amountMinor = 4201;
  const mismatched = page.waitForResponse('**/api/storefront?action=payment-status');
  await page.goto(store.origin + success);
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
  await expect(page).toHaveURL(new URL('/order-tracking/' + order, store.origin).href);
  await expect.poll(() => bag(page)).toEqual([{ ...gear, guestDebits: [order] }]);
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lha-purchased:guest'))))
    .toEqual([order]);
  await expect
    .poll(() => fixture.events.filter((name) => name === 'order_confirmed'))
    .toHaveLength(1);

  // Re-adding the same plan after payment must survive an old return link.
  await other.evaluate(
    (items) => localStorage.setItem('lha-cart:guest', JSON.stringify(items)),
    [gear, training],
  );
  const total = fixture.checks.length;
  await page.goto(store.origin + success);
  await expect(page.locator('.return-reference')).toContainText(order);
  expect(await bag(page)).toEqual([gear, training]);
  expect(fixture.checks).toHaveLength(total);
  expect(fixture.attempts).toHaveLength(1);
  expect(fixture.events.filter((name) => name === 'order_confirmed')).toHaveLength(1);
});

test('international payment settles without analytics when consent is revoked in another tab', async ({
  page,
  context,
  store,
}) => {
  const fixture = await checkout({ page, store }, 'FR');
  const other = await context.newPage();
  await other.goto(store.origin + '/cart', { waitUntil: 'domcontentloaded' });
  await expect(other.locator('.site-header[data-hydrated="true"]')).toBeVisible();
  await other.evaluate(() =>
    localStorage.setItem('lha-cookie-consent', JSON.stringify({ analytics: false })),
  );
  fixture.status = 'paid';
  await page.getByRole('link', { name: 'Return to academy' }).click();
  await expect(page).toHaveURL(new URL('/order-tracking/' + order, store.origin).href);
  await expect.poll(() => bag(page)).toEqual([]);
  expect(fixture.checks).toEqual(['paid']);
  expect(fixture.events).not.toContain('order_confirmed');
});
