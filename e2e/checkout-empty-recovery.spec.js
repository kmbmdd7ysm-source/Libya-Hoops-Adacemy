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

// Independently published items. Drive the actual storefront and COD
// request, replacing only the network boundaries with synthetic API replies.
for (const scenario of ['product', 'training', 'original program listing']) {
  test(
    'published ' + scenario + ' preserves the reviewed selection through checkout',
    async ({ page, baseURL }) => {
      const original = scenario === 'original program listing';
      const training = scenario !== 'product';
      const type = training ? 'training' : 'product';
      const purchaseOption = original ? 'three-months' : 'option-c';
      const price = original ? 40 : 39.95;
      const edition = original ? {} : { publicationRevision: 3 };
      const image = (hash) =>
        '/api/center-vision-inventory?image=' + hash[0] + '-' + hash[1].repeat(64);
      const id = original ? 'ot12' : 'ot9000000000001';
      const variants = ['red', 'black'].map((color) => ({
        sku: 'LHA-CV-SHORT-' + color.toUpperCase() + '-M',
        size: 'M',
        color,
      }));
      const fields = {
        nameEn: 'Practice shorts',
        nameAr: 'شورت التدريب',
        descriptionEn: 'Light',
        descriptionAr: 'خفيف',
        category: 'clothing',
        subcategory: 'shorts',
        image: image('ga'),
        gallery: [
          { color: 'red', image: image('gb') },
          { color: 'black', image: image('gc') },
        ],
      };
      const publication = {
        revision: 3,
        nameEn: 'Shooting',
        nameAr: 'تسديد',
        eligibility: 'All ages',
        eligibilityAr: 'كل الأعمار',
        durationDays: 30,
        coverImage: image('td'),
        options: [{ period: 'option-c', durationDays: 90, price: 39.95 }],
      };
      const listing = {
        nameAr: 'تدريب منزلي',
        nameEn: 'Home practice',
        descriptionAr: 'مهارات وقوة',
        descriptionEn: 'Skills and strength',
        revision: 7,
        coverImage: image('td'),
      };
      const offer = original
        ? {
            publicId: 'LHA-ONLINE-OT12',
            currency: 'USD',
            price: 15,
            listing,
            tiers: { 'one-month': 15, 'three-months': 40, 'six-months': 65 },
          }
        : {
            publicId: 'LHA-ONLINE-' + id.toUpperCase(),
            currency: 'USD',
            price: 18,
            publication,
            tiers: { standard: 18, 'option-c': 39.95 },
          };
      const requests = [];
      await page.route('**/*', (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== new URL(baseURL).origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (url.pathname === '/api/center-vision-inventory') {
          if (url.searchParams.has('image'))
            return route.fulfill({
              contentType: 'image/png',
              body: Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEggGAZGtzVwAAAABJRU5ErkJggg==',
                'base64',
              ),
            });
          return route.fulfill({
            json: {
              authority: 'center-vision',
              editions: [{ slug: 'lha-cv-short', fields, variants }],
              variants: variants.map(({ sku }, index) => ({
                sku,
                available: 3,
                price: 15 + index,
                currency: 'USD',
              })),
            },
          });
        }
        if (url.pathname === '/api/commerce-settings') {
          const view = url.searchParams.get('view');
          if (view === 'payment-methods')
            return route.fulfill({
              json: { methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] },
            });
          if (view === 'training-offers') return route.fulfill({ json: { offers: [offer] } });
          return route.fulfill({ json: { ok: true, usdToLydRate: 9 } });
        }
        if (url.pathname === '/api/order-notification') {
          const body = request.postDataJSON();
          requests.push({ ...JSON.parse(body.syncPayload), subtotal: body.canonicalSubtotal });
          return route.fulfill({ json: { ...receipt, duplicate: false } });
        }
        return route.fulfill({ json: { user: null } });
      });
      await page.addInitScript(() => {
        localStorage.setItem('lha-cookie-consent', '{}');
        localStorage.setItem('lha-language', 'en');
        localStorage.setItem('lha-commerce-version-country:guest', '1');
        localStorage.setItem('lha-checkout-country:guest', '"LY"');
      });
      if (training) {
        await page.goto(
          '/online-training/' + (original ? 'bodyweight-work' : id) + '?plan=' + purchaseOption,
        );
        if (original) {
          await expect(page.locator('h1.detail-title')).toHaveText(listing.nameEn);
          await expect(page.locator('main .lead').first()).toHaveText(listing.descriptionEn);
        }
        await expect(page.locator('img.detail-image')).toHaveAttribute(
          'src',
          /^\/api\/center-vision-inventory\?image=t-d{64}(&|$)/,
        );
        await expect(
          page.locator('input[name="training-access-plan"][value="' + purchaseOption + '"]'),
        ).toBeChecked();
      } else {
        await page.goto('/products/lha-cv-short?color=red&size=M');
        const photo = page.locator('img.gallery-image');
        await expect(photo).toHaveAttribute(
          'src',
          /^\/api\/center-vision-inventory\?image=g-b{64}(&|$)/,
        );
        await page.locator('.swatch-row [role=radio]').nth(1).click();
        await expect(photo).toHaveAttribute(
          'src',
          /^\/api\/center-vision-inventory\?image=g-c{64}(&|$)/,
        );
        await expect(page).toHaveURL(/color=black/);
      }
      await page.locator('.purchase-primary').click();
      await expect(page.locator('.cart-drawer.open .cart-line')).toContainText(
        original ? '3 Months' : training ? '90 days' : fields.nameEn,
      );
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('lha-cart:guest')));
      expect(saved).toMatchObject([
        training
          ? { id, quantity: 1, purchaseOption, ...edition, price }
          : { sku: variants[1].sku, color: 'black', size: 'M', quantity: 1, price: 16 },
      ]);
      await page.locator('.cart-drawer.open .cart-drawer-foot .btn-primary').click();
      const form = await customer(page);
      await form.getByRole('checkbox').check();
      await form.locator('[type=submit]').click();
      await expect(page.locator('.order-confirmed')).toContainText(order);
      expect(requests).toHaveLength(1);
      expect(Number(requests[0].subtotal)).toBe(training ? price : 16);
      if (original) {
        expect(saved[0]).not.toHaveProperty('publicationRevision');
        expect(requests[0].items[0]).not.toHaveProperty('publicationRevision');
      }
      expect(requests[0].items).toMatchObject([
        training
          ? {
              type,
              quantity: 1,
              purchaseOption,
              ...edition,
              unitPrice: price,
            }
          : {
              type,
              quantity: 1,
              sku: variants[1].sku,
              variantId: 'lha-cv-short:' + variants[1].sku,
            },
      ]);
    },
  );
}
