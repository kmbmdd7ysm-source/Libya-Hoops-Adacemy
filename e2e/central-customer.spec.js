import { test, expect } from '@playwright/test';

for (const lang of ['en', 'ar']) {
  test(
    'new customer waits for Center Vision email confirmation ' + lang,
    async ({ page, baseURL }) => {
      let signups = 0;
      const remoteRequests = [];
      await page.addInitScript((language) => {
        localStorage.setItem('lha-language', language);
        localStorage.setItem(
          'lha-cookie-consent',
          JSON.stringify({ necessary: true, analytics: false }),
        );
      }, lang);
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(baseURL).origin) {
          remoteRequests.push(url.origin);
          return route.abort();
        }
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (url.pathname === '/api/customer' && url.searchParams.get('action') === 'register') {
          expect(route.request().postDataJSON()).toMatchObject({ email: 'fixture@example.test' });
          signups++;
          return route.fulfill({ json: { accepted: true } });
        }
        return route.fulfill({
          json: url.pathname === '/api/customer' ? { user: null } : { ok: true, usdToLydRate: 9 },
        });
      });
      await page.goto('/account?mode=signup');
      const form = page.locator('form.auth-form');
      await form.locator('[autocomplete=name]').fill('Fixture Customer');
      await form.locator('input[type=email]').fill('fixture@example.test');
      for (const input of await form.locator('input[type=password]').all())
        await input.fill('Fixture-password-2026!');
      const close = page.locator('.cookie-banner .btn-secondary').first();
      if (await close.isVisible()) await close.click();
      await form.locator('[type=submit]').click();
      await expect.poll(() => signups).toBe(1);
      await expect(
        page
          .getByText(lang === 'en' ? /check your email to verify/i : /بريدك.*(تأكيد|تفعيل|تحقق)/)
          .first(),
      ).toBeVisible();
      await expect(page.locator('.account-section-picker')).toHaveCount(0);
      expect(remoteRequests).toEqual([]);
    },
  );
}
