import { expect, test } from '@playwright/test';

// Only the public endpoints are replaced. The customer chooses a real plan,
// enters the address, and places the order in the production client. Never
// inject a checkout draft, attempt identity, receipt, or cart snapshot.
const owner = {
  email: 'buyer@example.invalid',
  tel: '0910000000',
  'given-name': 'Test',
  'family-name': 'Buyer',
  'address-line1': 'Test street',
  'address-level2': 'Tripoli',
};
const order = 'LH-ORD-0000987';
const receipt = {
  ok: true,
  orderNumber: order,
  centerVisionOrderPublicId: order,
  centerVision: 'synced',
  provider: 'center-vision',
};

async function customer(page, address = owner['address-line1']) {
  await page.getByRole('button', { name: /Continue as guest|المتابعة كضيف/ }).click();
  const form = page.locator('.checkout-form');
  for (const [key, value] of Object.entries({ ...owner, 'address-line1': address })) {
    await form.locator('[autocomplete="' + key + '"]').fill(value);
  }
  return form;
}

for (const locale of ['en', 'ar']) {
  test(
    'a real guest can reverify an emptied bag after the acknowledgement failed · ' + locale,
    async ({ page, context, baseURL }) => {
      const writes = [],
        reads = [];
      const origin = new URL(baseURL).origin;
      await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (url.pathname === '/api/commerce-settings') {
          const view = url.searchParams.get('view');
          if (view === 'payment-methods')
            return route.fulfill({
              json: { methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] },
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
                  },
                ],
              },
            });
          return route.fulfill({ json: { ok: true, usdToLydRate: 9 } });
        }
        if (url.pathname === '/api/order-notification') {
          const recover = url.searchParams.get('action') === 'recover';
          const data = request.postDataJSON();
          const payload = recover ? data.syncPayload : JSON.parse(data.syncPayload);
          (recover ? reads : writes).push(payload.idempotencyKey);
          if (
            recover &&
            (payload.idempotencyKey !== writes[0] ||
              payload.accountScope !== 'guest' ||
              payload.email !== owner.email ||
              payload.shipping.line1 !== owner['address-line1'] ||
              payload.items[0].purchaseOption !== 'three-months')
          )
            return route.fulfill({ status: 404, json: { ok: false } });
          return route.fulfill({ json: { ...receipt, duplicate: recover } });
        }
        return route.fulfill({ json: { user: null } });
      });
      await page.addInitScript((lang) => {
        localStorage.setItem('lha-cookie-consent', '{}');
        localStorage.setItem('lha-language', lang);
        localStorage.setItem('lha-commerce-version-country:guest', '1');
        localStorage.setItem('lha-checkout-country:guest', '"LY"');
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (name, value) {
          if (this === localStorage && name === 'lha-purchased:guest')
            throw new DOMException('full', 'QuotaExceededError');
          return write.call(this, name, value);
        };
      }, locale);
      await page.goto('/online-training/bodyweight-work?plan=three-months');
      await page.locator('.purchase-primary').click();
      const drawer = page.locator('.cart-drawer.open .cart-drawer-foot');
      await drawer.locator('.btn-primary').click();
      await expect(page).toHaveURL(/\/checkout$/);
      const initial = await customer(page);
      await initial.getByRole('checkbox').check();
      await initial.locator('[type=submit]').click();
      await expect(page.locator('.order-confirmed')).toContainText(order);
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('lha-cart:guest')))
        .toBe('[]');
      expect(await page.evaluate(() => localStorage.getItem('lha-purchased:guest'))).toBeNull();
      expect(writes).toHaveLength(1);
      await page.close();

      const reopened = await context.newPage();
      await reopened.goto('/checkout');
      expect(
        await reopened.evaluate(() => sessionStorage.getItem('lha-checkout-form:guest')),
      ).toBeNull();
      const check = await customer(reopened, 'Wrong destination');
      await expect(check.getByRole('checkbox')).toHaveCount(0);
      await expect(check.getByRole('radio')).toHaveCount(0);
      const verify = check.locator('[type=submit]');
      await expect(verify).toHaveText(locale === 'en' ? 'Track Order' : 'تتبّع الطلب');
      await verify.click();
      await expect(check.getByRole('alert')).toBeVisible();
      await expect(reopened.locator('.order-confirmed')).toHaveCount(0);
      expect(reads).toHaveLength(0);
      await check.locator('[autocomplete=address-line1]').fill(owner['address-line1']);
      await verify.click();
      await expect(reopened.locator('.order-confirmed')).toContainText(order);
      await expect
        .poll(() => reopened.evaluate(() => localStorage.getItem('lha-cash-pending:guest')))
        .toBeNull();
      expect(
        await reopened.evaluate(() => JSON.parse(localStorage.getItem('lha-purchased:guest'))),
      ).toEqual([order]);
      expect(await reopened.evaluate(() => localStorage.getItem('lha-cart:guest'))).toBe('[]');
      expect(writes).toHaveLength(1);
      expect(reads).toEqual(writes);
      await reopened.close();
    },
  );
}
