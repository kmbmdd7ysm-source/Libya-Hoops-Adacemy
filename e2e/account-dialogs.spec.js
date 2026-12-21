import { centralAccount } from './fixtures/centralAccount.js';
import { expect, test } from '@playwright/test';

for (const lang of ['ar', 'en']) {
  for (const width of [390, 1440]) {
    test(`address and account confirmations preserve the selected record · ${lang} · ${width}`, async ({
      page,
      baseURL,
    }) => {
      const origin = new URL(baseURL).origin;
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false } });
        return route.continue();
      });
      await page.setViewportSize({ width, height: 850 });
      await page.addInitScript((locale) => {
        localStorage.setItem('lha-language', locale);
        localStorage.setItem('lha-cookie-consent', '{}');
      }, lang);
      await centralAccount(page, baseURL);
      await page.goto('/account');
      const auth = page.locator('.auth-form');
      const picker = page.locator('.account-section-picker select');
      const section = async (key) => {
        if (width < 900) await picker.selectOption(key);
        else {
          const label = await picker.locator('option[value="' + key + '"]').textContent();
          await page
            .locator('.account-nav')
            .getByRole('button', { name: label, exact: true })
            .click();
        }
      };
      await section('addresses');
      await page.locator('.address-toolbar button').click();
      const editor = page.locator('.address-form');
      await expect(page.locator('.address-section .account-empty')).toHaveCount(0);
      for (const [name, value] of Object.entries({
        firstName: 'Test',
        lastName: 'Player',
        addressLine1: 'Fixture street',
        city: 'Tripoli',
      }))
        await editor.locator('#address-' + name).fill(value);
      const country = editor.locator('#address-country');
      await expect(editor.locator('input[name=country]')).toHaveValue('');
      await editor.locator('.btn-primary').click();
      await expect(country).toBeFocused();
      await expect(country).toHaveAttribute('aria-describedby', 'address-country-error');
      await expect(page.locator('.address-card')).toHaveCount(0);
      await country.click();
      await editor.getByRole('combobox').fill('LY');
      await editor.getByRole('combobox').press('Enter');
      await expect(editor.locator('input[name=country]')).toHaveValue('LY');
      await expect(country).not.toHaveAttribute('aria-describedby', 'address-country-error');
      await expect(editor.locator('#address-country-error')).toHaveCount(0);
      await editor.locator('.btn-primary').click();
      const remove = page.locator('.address-card button[aria-haspopup=dialog]');
      await expect(remove).toBeVisible();
      // A layout adjustment after saving can repeatedly flip the sticky header.
      // Observe frames without adding a sleep or bypassing click actionability.
      const changes = await page.locator('.site-header').evaluate(async (header) => {
        let last = header.classList.contains('scrolled');
        let flips = 0;
        for (let n = 0; n < 16; n++) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const current = header.classList.contains('scrolled');
          if (current !== last) flips++;
          last = current;
        }
        return flips;
      });
      expect(changes).toBeLessThan(5);
      const dialog = page.locator('.modal[role=dialog]');
      await remove.click();
      await expect(dialog).toContainText('Fixture street');
      await dialog.locator('.btn-secondary').click();
      await expect(remove).toBeFocused();
      await remove.click();
      await dialog.locator('.btn-primary').click();
      await expect(page.locator('.address-section .account-empty')).toBeVisible();
      await expect(page.locator('.address-toolbar button')).toBeFocused();
      await section('security');
      const password = page.locator('#security-new-password');
      await page.locator('.security-stack .password-field button').click();
      await expect(password).toHaveAttribute('type', 'text');
      await page.locator('.security-stack .password-field button').click();
      await expect(password).toHaveAttribute('type', 'password');
      const accountDelete = page.locator('.danger-button');
      await accountDelete.click();
      await page.keyboard.press('Escape');
      await expect(accountDelete).toBeFocused();
      await accountDelete.click();
      await dialog.locator('.btn-primary').click();
      await expect(auth).toBeVisible();
    });
  }
}
