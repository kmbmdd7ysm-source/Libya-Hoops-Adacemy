import { expect, test } from '@playwright/test';

async function setup(page, baseURL, lang = 'en', width = 390) {
  const origin = new URL(baseURL).origin;
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== origin) return route.abort();
    if (u.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false } });
    return route.continue();
  });
  await page.addInitScript((lang) => {
    localStorage.setItem('lha-language', lang);
    localStorage.setItem('lha-cookie-consent', '{"necessary":true,"analytics":false}');
  }, lang);
  await page.setViewportSize({ width, height: 845 });
}
const fitted = async (page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
for (const lang of ['ar', 'en'])
  for (const width of [320, 390, 768, 1440]) {
    test(
      'auth actions keep language, return path and field-level errors ' + lang + ' ' + width,
      async ({ page, baseURL }) => {
        await setup(page, baseURL, lang, width);
        await page.goto('/account?returnTo=%2Fcheckout');
        const form = page.locator('form.auth-form');
        await form.locator('button[type=submit]').click();
        const email = form.locator('input[type=email]');
        await expect(email).toBeFocused();
        await expect(email).toHaveAttribute('aria-describedby', 'account-field-error');
        await expect(form.locator('#account-field-error')).toContainText(
          lang === 'ar' ? 'بريد' : 'email',
        );
        await email.fill('fixture@lha.example');
        await form.locator('button[type=submit]').click();
        await expect(form.locator('input[autocomplete=current-password]')).toBeFocused();
        await form.locator('.account-switch button').last().click();
        await expect(page).toHaveURL(/mode=reset/);
        await expect(form.locator('input[type=email]')).toHaveValue('fixture@lha.example');
        await expect(form.locator('input[type=password]')).toHaveCount(0);
        await expect(form.locator('button[type=submit]')).toHaveText(
          lang === 'ar' ? 'إرسال رابط الاسترجاع' : 'Send reset link',
        );
        await page.goBack();
        await expect(form.locator('button[type=submit]')).toHaveText(
          lang === 'ar' ? 'تسجيل الدخول' : 'Sign in',
        );
        await expect(form.locator('a[href="/checkout"]')).toBeVisible();
        await fitted(page);
      },
    );
  }
for (const lang of ['ar', 'en']) {
  test(
    'address editor, account preferences, sign-out and second login ' + lang,
    async ({ page, baseURL }) => {
      await setup(page, baseURL, lang);
      await page.goto('/account?mode=signup');
      const auth = page.locator('.auth-form');
      await auth.locator('[autocomplete=name]').fill('QA Player');
      await auth.locator('[type=email]').fill('fixture@lha.example');
      await auth.locator('input[type=password]').first().fill('Testing-account-24');
      await auth.locator('input[type=password]').last().fill('Testing-account-23');
      await auth.locator('button[type=submit]').click();
      await expect(auth.locator('input[type=password]').last()).toBeFocused();
      await auth.locator('input[type=password]').last().fill('Testing-account-24');
      await auth.locator('button[type=submit]').click();
      const picker = page.locator('.account-section-picker select');
      await expect(picker).toBeVisible();
      await picker.selectOption('addresses');
      await page.locator('.address-toolbar button').click();
      const form = page.locator('.address-form');
      await expect(form.locator('#address-label')).toBeFocused();
      await form.locator('.btn-primary').click();
      await expect(form.locator('#address-firstName')).toBeFocused();
      await expect(form.locator('#address-firstName-error')).toHaveText(
        lang === 'ar' ? 'هذا الحقل مطلوب' : 'Required',
      );
      for (const [k, v] of Object.entries({
        firstName: 'First',
        lastName: 'Player',
        addressLine1: 'QA street',
        city: 'Tripoli',
      }))
        await form.locator('#address-' + k).fill(v);
      await expect(form.locator('#address-postalCode')).toHaveCount(0);
      await form.locator('.btn-primary').click();
      await expect(page.locator('.address-card')).toContainText('QA street');
      await page.locator('.address-card button').first().click();
      await form.locator('#addressLine1, #address-addressLine1').fill('Updated street');
      await form.locator('.btn-primary').click();
      await expect(page.locator('.address-card')).toContainText('Updated street');
      await page.reload();
      await expect(page.locator('.address-card')).toContainText('Updated street');
      await picker.selectOption('preferences');
      const prefs = page.locator('.account-content form');
      await prefs.locator('input:not([type=checkbox])').fill('XL');
      await prefs.locator('.btn-primary').click();
      await expect(page.locator('.account-content')).toContainText(
        lang === 'ar' ? 'تم حفظ التفضيلات' : 'Preferences saved',
      );
      await picker.selectOption('overview');
      await expect(page.locator('.account-destinations a[href="/favorites"]')).toBeVisible();
      await page.locator('.account-heading button').click();
      await expect(page.locator('.auth-form')).toBeVisible();
      await expect(page.locator('.auth-form input[type=email]')).toHaveValue('');
      await expect(page.locator('.auth-form')).toContainText(
        lang === 'ar' ? 'تم تسجيل الخروج' : 'signed out',
      );
      await auth.locator('[type=email]').fill('fixture@lha.example');
      await auth.locator('[type=password]').fill('Testing-account-24');
      await auth.locator('button[type=submit]').click();
      await picker.selectOption('preferences');
      await expect(prefs.locator('input:not([type=checkbox])')).toHaveValue('XL');
      await fitted(page);
    },
  );
  test('help search, FAQ, policies and cookie choices ' + lang, async ({ page, baseURL }) => {
    await setup(page, baseURL, lang);
    await page.goto('/help');
    const input = page.locator('#help-search-input');
    await input.fill('zzmissing');
    await expect(page.locator('.help-topic')).toHaveCount(0);
    await page.locator('.help-search button').click();
    await expect(input).toBeFocused();
    await input.fill('الشحن');
    await expect(page.locator('.help-topic').first()).toBeVisible();
    await page.reload();
    await expect(input).toHaveValue('الشحن');
    await page.goto('/faq');
    await page.locator('.faq-jump-nav a').nth(1).click();
    const faq = page.locator('.faq-category').nth(1).locator('.accordion-header button').first();
    await faq.click();
    await expect(faq).toHaveAttribute('aria-expanded', 'true');
    await page.goto('/cookies');
    await page.locator('.policy-index summary').click();
    await page.locator('.policy-index nav a').last().click();
    await expect(page).toHaveURL(/#policy-/);
    await page.locator('main .legal-doc button').click();
    const dialog = page.locator('.cookie-banner[role=dialog]');
    await expect(dialog.locator('input:not(:disabled)')).toBeFocused();
    await dialog.locator('input:not(:disabled)').check();
    await dialog.locator('.btn-primary').click();
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem('lha-cookie-consent')).analytics),
    ).toBe(true);
    await fitted(page);
  });
  test('contact validation and acknowledged submission ' + lang, async ({ page, baseURL }) => {
    await setup(page, baseURL, lang);
    const sent = [];
    await page.route('**/api/formspree', (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, provider: 'formspree' } });
    });
    await page.goto('/contact?type=order');
    const form = page.locator('.contact-form');
    await expect(form.locator('select').first()).toHaveValue('order');
    await expect(form.locator('input[type=tel]')).toBeHidden();
    await form.locator('[type=submit]').click();
    await expect(form.locator('[autocomplete=name]')).toBeFocused();
    await form.locator('[autocomplete=name]').fill('QA Test');
    await form.locator('[type=email]').fill('qa@example.test');
    await form.locator('textarea').fill('Test fixture');
    await form.locator('[type=checkbox]').check();
    await form.locator('[type=submit]').click();
    await expect(page.locator('.contact-form-wrap [role=status]')).toBeVisible();
    expect(sent.length).toBe(1);
    expect(sent[0]).toMatchObject({
      email: 'qa@example.test',
      message: 'Test fixture',
      inquiryType: 'order',
    });
  });
}
test('newsletter errors, queued contact and restored settings distinguish delivery states', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL);
  await page.goto('/help');
  const newsletter = page.locator('.newsletter-form').last();
  await newsletter.locator('[type=submit]').click();
  await expect(newsletter.locator('[type=email]')).toBeFocused();
  await newsletter.locator('[type=email]').fill('qa@example.test');
  await newsletter.locator('[type=submit]').click();
  await expect(newsletter.locator('[type=checkbox]')).toBeFocused();
  await page.route('**/api/formspree', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<html>Fixture</html>' }),
  );
  await newsletter.locator('[type=checkbox]').check();
  await newsletter.locator('[type=submit]').click();
  await expect(page.locator('.newsletter-success').last()).toContainText('saved on this device');
  const queue = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('lha-formspree-retry-v3')),
  );
  expect(queue.length).toBe(1);
});

test('recovery keeps checkout as the return destination and handles a provider rejection', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL);
  await page.route('**/api/public-config?*', (route) =>
    route.fulfill({
      json: {
        configured: true,
        supabaseUrl: 'https://fixture-account.supabase.co',
        supabasePublishableKey: 'sb_publishable_fixture_only_12345678901234567890',
      },
    }),
  );
  let accept = false;
  const requests = [];
  await page.route('https://fixture-account.supabase.co/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/recover') {
      requests.push({
        email: route.request().postDataJSON().email,
        redirect: url.searchParams.get('redirect_to'),
      });
      return route.fulfill(
        accept
          ? { json: {} }
          : {
              status: 429,
              json: { message: 'Too many requests', code: 'over_email_send_rate_limit' },
            },
      );
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/account?mode=reset&returnTo=%2Fcheckout');
  const form = page.locator('.auth-form');
  await form.locator('input[type=email]').fill('buyer@example.test');
  await form.locator('[type=submit]').click();
  await expect(form.locator('[role=status]')).toContainText('Too many attempts');
  accept = true;
  await form.locator('[type=submit]').click();
  await expect(form.locator('[role=status]')).toContainText('receive a reset link');
  expect(requests).toHaveLength(2);
  const back = new URL(requests[1].redirect);
  expect(back.origin).toBe(new URL(baseURL).origin);
  expect(back.searchParams.get('mode')).toBe('reset-password');
  expect(back.searchParams.get('returnTo')).toBe('/checkout');
  await page.goto('/account?mode=reset-password');
  await expect(page.locator('main h1')).toHaveText('Request a new reset link');
});

test('offline navigation can retry the original public URL after reconnecting', async ({
  page,
  context,
}) => {
  await page.goto('/help');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  await context.setOffline(true);
  await page.goto('/faq?offline-check=1');
  await expect(page.locator('h1')).toHaveText('الاتصال مقطوع');
  await expect(page).toHaveURL(/faq\?offline-check=1/);
  await context.setOffline(false);
  await page.locator('nav a').first().click();
  await expect(page.locator('.faq-jump-nav')).toBeVisible();
});

for (const lang of ['en', 'ar']) {
  test('tracking corrections and order enquiry preserve context ' + lang, async ({ page, baseURL }) => {
    await setup(page, baseURL, lang, 320);
    await page.goto('/order-tracking');
    const form = page.locator('.track-form');
    await form.locator('[type=submit]').click();
    const number = form.locator('[name=orderNumber]');
    await expect(number).toBeFocused();
    await expect(number).toHaveAccessibleDescription(lang === 'ar' ? 'اكتب رقم طلبك.' : 'Enter your order number.');
    await number.fill('LHA-EXAMPLE');
    await expect(page.locator('#track-number-error')).toHaveCount(0);
    await expect(page.locator('#track-email-error')).toBeVisible();
    await page.locator('main a[href="/contact?type=order"]').last().click();
    await expect(page.locator('.contact-form [name=orderNumber]')).toHaveValue('LHA-EXAMPLE');
    await expect(page).not.toHaveURL(/LHA-EXAMPLE/);
    const hero = page.locator('main .page-hero--media');
    await expect(hero.locator('h1')).toBeVisible();
    expect((await hero.locator('img').boundingBox()).width).toBeGreaterThanOrEqual(319);
    await fitted(page);
  });

  test('comparison clear, cancel and single removal preserve focus ' + lang, async ({ page, baseURL }) => {
    await setup(page, baseURL, lang, 390);
    await page.addInitScript(() => localStorage.setItem('lha-compare:guest', '["p014","p015","p016"]'));
    await page.goto('/compare');
    const remove = page.locator('.compare-remove');
    await expect(remove).toHaveCount(3);
    const trigger = page.locator('.compare-head button');
    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(remove).toHaveCount(3);
    await remove.nth(1).click();
    await expect(remove.nth(1)).toBeFocused();
    await trigger.click();
    await page.getByRole('dialog').locator('.clear-list-actions .btn-primary').click();
    await expect(remove).toHaveCount(0);
    await expect(page.locator('main h1')).toBeFocused();
  });
}
