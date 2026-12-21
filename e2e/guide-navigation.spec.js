import { expect, test } from '@playwright/test';
import { sizeGuides } from '../src/data/sizeGuide';
import { legal } from '../src/data/legal';

for (const lang of ['ar', 'en']) {
  for (const width of [390, 1440]) {
    test.describe(`${lang} · ${width}`, () => {
      test.beforeEach(async ({ page, baseURL }) => {
        const origin = new URL(baseURL).origin;
        await page.route('**/*', (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== origin) return route.abort();
          if (url.pathname.startsWith('/api/'))
            return route.fulfill({ json: { configured: false } });
          return route.continue();
        });
        await page.setViewportSize({ width, height: 850 });
        await page.addInitScript((locale) => {
          localStorage.setItem('lha-language', locale);
          localStorage.setItem('lha-cookie-consent', '{}');
          localStorage.setItem('lha-commerce-version-country:guest', '1');
          localStorage.setItem('lha-checkout-country:guest', JSON.stringify('LY'));
          localStorage.setItem(
            'lha-cart:guest',
            JSON.stringify([
              {
                key: 'product:p014:white-XL',
                type: 'product',
                id: 'p014',
                sku: 'LHA-TEE-WIN-WH-XL',
                name: 'LHA Win Tee',
                price: 20,
                quantity: 1,
              },
            ]),
          );
        }, lang);
      });

      test('size guides keep measurements, units and product selections', async ({ page }) => {
        await page.goto('/faq#faq-sizing');
        await expect(page.locator('#faq-sizing')).toBeFocused();
        await page.locator('#faq-sizing .accordion-header button').click();
        await page.locator('#faq-sizing a[href="/size-guide"]').click();
        await page.locator('.guide-picker select').selectOption('all');
        for (const unit of ['cm', 'in']) {
          await page
            .locator('.guide-units label')
            .filter({ has: page.locator('input[value="' + unit + '"]') })
            .click();
          const nf = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
          for (const [index, guide] of sizeGuides.entries()) {
            const values = guide.rows.flatMap((row) =>
              row.slice(1).map((value) =>
                value
                  .split('–')
                  .map((n) => nf.format(Number(n) / (unit === 'in' ? 2.54 : 1)))
                  .join('–'),
              ),
            );
            await expect(page.locator('.size-table').nth(index).locator('td')).toHaveText(values);
          }
        }
        await page.goto('/products/all-i-know-is-win-tee?color=white&size=XL');
        const guideButton = page.locator('.size-head button');
        await guideButton.click();
        await expect(page.locator('.modal .guide-units input[value=in]')).toBeChecked();
        await expect(page.locator('.modal tr[aria-current=true] th')).toHaveText('XL');
        await page.keyboard.press('Escape');
        await expect(guideButton).toBeFocused();

        for (const slug of [
          'lha-full-length-compression-tights',
          'lha-one-leg-compression-tights',
          'lha-compression-shorts',
        ]) {
          await page.goto('/products/' + slug + '?size=L');
          await guideButton.click();
          await expect(page.locator('.modal .size-table thead th')).toHaveCount(2);
          await expect(page.locator('.modal tr[aria-current=true] th')).toHaveText('L');
          await expect(page.locator('.modal .size-guide-note')).toContainText(
            lang === 'ar' ? 'الخصر' : 'Waist',
          );
        }
        await page.goto('/products/lha-compression-long-sleeve');
        await guideButton.click();
        await expect(page.locator('.modal .size-table tbody tr').first()).toContainText(
          lang === 'ar' ? 'القياسات غير متوفرة' : 'Measurements unavailable',
        );
        await page.goto('/size-guide?guide=shorts');
        if (width === 390) {
          await page.locator('.mobile-more-action').click();
          await page.locator('.menu-language').click();
          await page.keyboard.press('Escape');
        } else {
          await page.locator('.desktop-utilities .lang-text-btn').click();
        }
        await expect(page.locator('html')).toHaveAttribute('lang', lang === 'en' ? 'ar' : 'en');
        await expect(page.locator('.guide-picker select')).toHaveValue('shorts');
        await expect(page.locator('.guide-units input[value=in]')).toBeChecked();
      });

      test('checkout country search handles empty results and restores focus', async ({ page }) => {
        await page.goto('/checkout');
        await page.locator('.checkout-entry .btn-primary').click();
        const country = page.locator('#checkout-country');
        await country.click();
        const search = page.locator('.country-combobox__search input');
        await search.fill('zzzz');
        await search.press('Enter');
        await expect(search).toBeFocused();
        await expect(page.locator('.checkout-form [aria-invalid=true]')).toHaveCount(0);
        await page.locator('.country-combobox__empty button').click();
        await expect(search).toHaveValue('');
        await search.fill('ايطاليا');
        await expect(page.getByRole('option').filter({ hasText: 'IT' })).toBeVisible();
        await page.locator('.country-close').click();
        await expect(country).toBeFocused();
        await country.click();
        await expect(search).toHaveValue('');
        await search.fill('US');
        await search.press('Enter');
        await expect(page.locator('input[name=country]')).toHaveValue('US');
      });

      test('filtering countries keeps keyboard selection until the pointer moves', async ({
        page,
      }) => {
        await page.goto('/checkout');
        await page.locator('.checkout-entry .btn-primary').click();
        const trigger = page.locator('#checkout-country');
        const search = page.locator('.country-combobox__search input');
        const options = page.locator('.country-combobox__list').getByRole('option');
        const country = page.locator('input[name=country]');

        await trigger.click();
        await options.nth(3).hover();
        await search.fill('US');
        // Let the browser hit-test the new list under the stationary pointer.
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        await expect(search).toHaveAttribute('aria-activedescendant', 'checkout-country-option-US');
        await search.press('Enter');
        await expect(country).toHaveValue('US');

        await trigger.click();
        await search.fill('US');
        await page.mouse.move(0, 0);
        const other = options.nth(1);
        const otherCode = await other.locator('bdi').innerText();
        await other.hover();
        await expect(search).toHaveAttribute(
          'aria-activedescendant',
          'checkout-country-option-' + otherCode,
        );
        await search.press('Enter');
        await expect(country).toHaveValue(otherCode);

        await trigger.click();
        await search.fill('US');
        await search.press('ArrowDown');
        await expect(search).toHaveAttribute(
          'aria-activedescendant',
          'checkout-country-option-' + otherCode,
        );
        await search.press('Enter');
        await expect(country).toHaveValue(otherCode);

        // WebKit can replay mousemove on a different row after list layout, with unchanged coordinates.
        await trigger.click();
        await page.mouse.move(0, 0);
        const stationary = { clientX: 195, clientY: 687 };
        await options.nth(3).dispatchEvent('mousemove', stationary);
        await search.fill('US');
        await expect(search).toHaveAttribute('aria-activedescendant', 'checkout-country-option-US');
        await options.nth(1).dispatchEvent('mousemove', stationary);
        await search.press('Enter');
        await expect(country).toHaveValue('US');
      });

      for (const [key, doc] of Object.entries(legal)) {
        test(`document links focus every section of ${key}`, async ({ page }) => {
          await page.goto('/' + key + '#policy-2');
          await expect(page.locator('#policy-2')).toBeFocused();
          for (let i = 1; i <= doc.sections.length; i++) {
            await page.locator('.policy-index summary').click();
            await page.locator('.policy-index a[href="#policy-' + i + '"]').click();
            await expect(page.locator('.policy-index')).not.toHaveAttribute('open', '');
            await expect(page.locator('#policy-' + i)).toBeFocused();
          }
        });
      }
    });
  }
}
