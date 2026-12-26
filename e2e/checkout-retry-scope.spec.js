import { test, expect } from '@playwright/test';
const gear = {
  key: 'product:tee:M',
  type: 'product',
  fulfillmentType: 'physical',
  id: 'tee',
  sku: 'LHA-TEE-M',
  name: { en: 'Fixture Tee', ar: 'قميص' },
  price: 20,
  quantity: 1,
};
// The read-only lookup has no notification envelope and cannot create a
// missing order. Keep it unavailable here to exercise the explicit manual
// retry and original-key guarantees independently of automatic recovery.
function unavailableReceipt(route, lookups, expectedKey) {
  const input = route.request().postDataJSON();
  expect(input).not.toHaveProperty('orderNumber');
  expect(input).not.toHaveProperty('message');
  expect(input.syncPayload).toMatchObject({
    accountScope: 'guest',
    idempotencyKey: expectedKey,
    email: 'fixture@example.invalid',
    items: [{ sku: gear.sku, quantity: 1 }],
  });
  lookups.push(input.syncPayload.idempotencyKey);
  return route.fulfill({
    status: 404,
    json: { ok: false, error: 'order_rejected', retryable: false },
  });
}

async function guestForm(page) {
  await page.goto('/checkout');
  const guest = page.getByRole('button', { name: 'Continue as guest' });
  await guest.click();
  const form = page.locator('.checkout-form');
  for (const [key, value] of Object.entries({
    email: 'fixture@example.invalid',
    tel: '0910000000',
    'given-name': 'Fixture',
    'family-name': 'Buyer',
    'address-line1': 'Test street',
    'address-level2': 'Tripoli',
  }))
    await form.locator('[autocomplete="' + key + '"]').fill(value);
  await form.locator('[type=checkbox]').check();
  return form;
}
for (const recovery of ['updated quote', 'previous checkout version']) {
  test(
    'two tabs share a lost receipt after ' + recovery + ' and a subsequent purchase gets a new key',
    async ({ context, page, baseURL }) => {
      await context.addInitScript((item) => {
        localStorage.setItem('lha-language', 'en');
        localStorage.setItem('lha-cookie-consent', '{}');
        localStorage.setItem('lha-commerce-version-country:guest', '1');
        localStorage.setItem('lha-checkout-country:guest', '"LY"');
        if (localStorage.getItem('lha-cart:guest') === null)
          localStorage.setItem('lha-cart:guest', JSON.stringify([item]));
      }, gear);
      let available = false,
        pairCount = 0,
        releasePair;
      const pair = new Promise((resolve) => {
        releasePair = resolve;
      });
      const lookups = [];
      const orders = new Map();
      const keys = [];
      let rate = 9;
      const subtotals = [];
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(baseURL).origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (url.pathname === '/api/order-notification') {
          if (url.searchParams.get('action') === 'recover')
            return unavailableReceipt(route, lookups, keys[0]);
          expect(url.searchParams.has('action')).toBe(false);
          const { idempotencyKey, accountScope } = JSON.parse(
            route.request().postDataJSON().syncPayload,
          );
          expect(accountScope).toBe('guest');
          keys.push(idempotencyKey);
          subtotals.push(Number(route.request().postDataJSON().canonicalSubtotal));
          const duplicate = orders.has(idempotencyKey);
          const number =
            orders.get(idempotencyKey) || 'LH-ORD-' + String(orders.size + 1).padStart(7, '0');
          orders.set(idempotencyKey, number);
          if (!available) return route.abort();
          if (++pairCount === 2) releasePair();
          await pair;
          return route.fulfill({
            json: {
              ok: true,
              provider: 'center-vision',
              centerVision: 'synced',
              orderNumber: number,
              centerVisionOrderPublicId: number,
              duplicate,
            },
          });
        }
        return route.fulfill({
          json:
            url.pathname === '/api/customer' ? { user: null } : { ok: true, usdToLydRate: rate },
        });
      });
      const form = await guestForm(page);
      await form.locator('[type=submit]').click();
      await expect(form.getByRole('alert')).toContainText('could not be fully confirmed');
      expect(keys).toHaveLength(3);
      expect(orders.size).toBe(1);
      if (recovery === 'previous checkout version') {
        await page.evaluate(async () => {
          // The previous site only stored the quote-keyed record. Keep it and
          // remove the new index and post-upgrade mirrors before loading
          // checkout in two fresh tabs. No new fallback may mask a regression.
          localStorage.removeItem('lha-cash-pending:guest');
          for (const key of Object.keys(localStorage))
            if (key.startsWith('lha-checkout-shared:guest:')) localStorage.removeItem(key);
          const db = await new Promise((resolve, reject) => {
            const req = indexedDB.open('lha-checkout', 1);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          await new Promise((resolve, reject) => {
            const tx = db.transaction('attempts', 'readwrite');
            const store = tx.objectStore('attempts');
            const index = store.openKeyCursor();
            index.onsuccess = () => {
              const cursor = index.result;
              if (!cursor) return;
              if (String(cursor.key).includes(':cod:')) store.delete(cursor.key);
              cursor.continue();
            };
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
          });
          db.close();
        });
      } else {
        rate = 12;
        await page.evaluate(
          (item) =>
            localStorage.setItem('lha-cart:guest', JSON.stringify([{ ...item, price: 24 }])),
          gear,
        );
      }
      await page.close();
      const second = await context.newPage(),
        third = await context.newPage();
      const forms = await Promise.all([guestForm(second), guestForm(third)]);
      if (recovery === 'updated quote') await expect.poll(() => lookups.length).toBe(2);
      else expect(lookups).toEqual([]);
      expect(keys).toHaveLength(3);
      available = true;
      await Promise.all(forms.map((f) => f.locator('[type=submit]').click()));
      for (const tab of [second, third])
        await expect(tab.locator('.order-confirmed')).toContainText('LH-ORD-0000001');
      expect(keys).toHaveLength(5);
      expect(new Set(keys).size).toBe(1);
      expect(subtotals[0]).toBe(20);
      expect(subtotals.at(-1)).toBe(recovery === 'updated quote' ? 24 : 20);
      await expect
        .poll(() => second.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest'))))
        .toEqual([]);
      await expect
        .poll(() => second.evaluate(() => localStorage.getItem('lha-cash-pending:guest')))
        .toBeNull();
      await second.evaluate(
        (item) => localStorage.setItem('lha-cart:guest', JSON.stringify([item])),
        gear,
      );
      const next = await context.newPage();
      const fresh = await guestForm(next);
      await fresh.locator('[type=submit]').click();
      await expect(next.locator('.order-confirmed')).toContainText('LH-ORD-0000002');
      expect(orders.size).toBe(2);
    },
  );
}
test('a saved checkout in the same tab recovers its receipt after a quote change without IndexedDB', async ({
  page,
}) => {
  await page.addInitScript((item) => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
    localStorage.setItem('lha-language', 'en');
    localStorage.setItem('lha-cookie-consent', '{}');
    localStorage.setItem('lha-commerce-version-country:guest', '1');
    localStorage.setItem('lha-checkout-country:guest', '"LY"');
    if (localStorage.getItem('lha-cart:guest') === null)
      localStorage.setItem('lha-cart:guest', JSON.stringify([item]));
  }, gear);
  const requests = [];
  const lookups = [];
  let recover = false;
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/order-notification') {
      if (url.searchParams.get('action') === 'recover')
        return unavailableReceipt(route, lookups, requests[0]);
      expect(url.searchParams.has('action')).toBe(false);
      requests.push(JSON.parse(route.request().postDataJSON().syncPayload).idempotencyKey);
      if (!recover) return route.abort();
      return route.fulfill({
        json: {
          ok: true,
          provider: 'center-vision',
          centerVision: 'synced',
          orderNumber: 'LH-ORD-0000001',
          centerVisionOrderPublicId: 'LH-ORD-0000001',
          duplicate: true,
        },
      });
    }
    return route.fulfill({
      json:
        url.pathname === '/api/customer'
          ? { user: null }
          : { ok: true, usdToLydRate: recover ? 12 : 9 },
    });
  });
  const form = await guestForm(page);
  await form.locator('[type=submit]').click();
  await expect(form.getByRole('alert')).toContainText('could not be fully confirmed');
  await page.evaluate(
    (item) => localStorage.setItem('lha-cart:guest', JSON.stringify([{ ...item, price: 24 }])),
    gear,
  );
  recover = true;
  await page.reload();
  await expect.poll(() => lookups).toEqual([requests[0]]);
  expect(requests).toHaveLength(3);
  const retry = page.locator('.checkout-form');
  await retry.locator('[type=checkbox]').check();
  await retry.locator('[type=submit]').click();
  await expect(page.locator('.order-confirmed')).toContainText('LH-ORD-0000001');
  expect(requests).toHaveLength(4);
  expect(new Set(requests).size).toBe(1);
});
test('the storefront and language selection stay usable when the browser denies persistent storage', async ({
  page,
  baseURL,
}) => {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL).origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { user: null } });
    return route.continue();
  });
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    }),
  );
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/shop/clothing');
  await expect(page.locator('.catalog-tile').first()).toBeVisible();
  expect(await page.locator('html').getAttribute('lang')).toBe('en');
  expect(errors).toEqual([]);
});

test('only another explicit submission can replace a centrally cancelled purchase', async ({
  page,
}) => {
  await page.addInitScript((item) => {
    localStorage.setItem('lha-language', 'en');
    localStorage.setItem('lha-cookie-consent', '{}');
    localStorage.setItem('lha-commerce-version-country:guest', '1');
    localStorage.setItem('lha-checkout-country:guest', '"LY"');
    localStorage.setItem('lha-cart:guest', JSON.stringify([item]));
  }, gear);
  const keys = [];
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== '/api/order-notification')
      return route.fulfill({
        json: url.pathname === '/api/customer' ? { user: null } : { ok: true, usdToLydRate: 9 },
      });
    const id = JSON.parse(route.request().postDataJSON().syncPayload).idempotencyKey;
    keys.push(id);
    if (keys.length === 1)
      return route.fulfill({
        status: 409,
        json: { ok: false, error: 'inactive_order', retryable: false, retiredAttempt: id },
      });
    return route.fulfill({
      json: {
        ok: true,
        provider: 'center-vision',
        centerVision: 'synced',
        orderNumber: 'LH-ORD-0000002',
        centerVisionOrderPublicId: 'LH-ORD-0000002',
        duplicate: false,
      },
    });
  });
  const form = await guestForm(page);
  await form.locator('[type=submit]').click();
  await expect(form.getByRole('alert')).toContainText('could not be fully confirmed');
  expect(keys).toHaveLength(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest')).length)).toBe(
    1,
  );
  await form.locator('[type=submit]').click();
  await expect(page.locator('.order-confirmed')).toContainText('LH-ORD-0000002');
  expect(keys).toHaveLength(2);
  expect(keys[0]).not.toBe(keys[1]);
});

test('a guest re-entering their details after a browser restart reuses the lost cash order', async ({
  playwright,
  browserName,
  baseURL,
  launchOptions,
}, testInfo) => {
  const profile = testInfo.outputPath('isolated-guest');
  const keys = [];
  const lookups = [];
  const origin = new URL(baseURL).origin;
  const number = 'LH-ORD-0000019';
  for (const restart of [false, true]) {
    const context = await playwright[browserName].launchPersistentContext(profile, {
      ...launchOptions,
      baseURL,
      serviceWorkers: 'block',
    });
    try {
      if (!restart)
        await context.addInitScript((item) => {
          localStorage.setItem('lha-language', 'en');
          localStorage.setItem('lha-cookie-consent', '{}');
          localStorage.setItem('lha-commerce-version-country:guest', '1');
          localStorage.setItem('lha-checkout-country:guest', '"LY"');
          localStorage.setItem('lha-cart:guest', JSON.stringify([item]));
        }, gear);
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (url.pathname !== '/api/order-notification')
          return route.fulfill({
            json: url.pathname === '/api/customer' ? { user: null } : { ok: true, usdToLydRate: 9 },
          });
        if (url.searchParams.get('action') === 'recover')
          return unavailableReceipt(route, lookups, keys[0]);
        const data = JSON.parse(route.request().postDataJSON().syncPayload);
        keys.push(data.idempotencyKey);
        if (!restart) return route.abort();
        expect(data.idempotencyKey).toBe(keys[0]);
        return route.fulfill({
          json: {
            ok: true,
            provider: 'center-vision',
            centerVision: 'synced',
            orderNumber: number,
            centerVisionOrderPublicId: number,
            duplicate: true,
          },
        });
      });
      const page = await context.newPage();
      if (restart) {
        await page.goto('/');
        expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(
          'fixture@example.invalid',
        );
        expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
          'fixture@example.invalid',
        );
      }
      const form = await guestForm(page);
      await form.locator('[type=submit]').click();
      if (!restart) {
        await expect(form.getByRole('alert')).toContainText('could not be fully confirmed');
        expect(keys).toHaveLength(3);
        expect(keys[0]).toBeTruthy();
      } else {
        await expect(page.locator('.order-confirmed')).toContainText(number);
        await expect
          .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest'))))
          .toEqual([]);
        expect(keys).toHaveLength(4);
        expect(new Set(keys).size).toBe(1);
      }
    } finally {
      await context.close();
    }
  }
});
