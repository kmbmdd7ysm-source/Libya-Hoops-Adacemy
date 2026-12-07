import { expect, test } from '@playwright/test';

const authHost = 'https://fixture-account-provider.supabase.co';
const email = 'fixture@example.test';
const accountKey = 'fixture-public-key-not-a-secret';
const password = 'fixture-password-2026';
async function fixture(page, baseURL, handler) {
  const origin = new URL(baseURL).origin;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === authHost) {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET,POST,OPTIONS',
            'access-control-allow-headers': '*',
          },
        });
      }
      const response = handler(url, route.request());
      return route.fulfill({
        status: response.status,
        headers: { 'access-control-allow-origin': '*' },
        json: response.body,
      });
    }
    if (url.origin === origin && url.pathname === '/api/public-config') {
      return route.fulfill({ json: { supabaseUrl: authHost, supabaseAnonKey: accountKey } });
    }
    if (url.origin === origin && route.request().method() === 'GET') return route.continue();
    return route.abort();
  });
}

async function dismissCookie(page) {
  const cookie = page.locator('.cookie-banner .btn-secondary').first();
  if (await cookie.isVisible()) await cookie.click();
}

for (const locale of ['en', 'ar']) {
  test(`account access presents retry vs invalid credentials on mobile in ${locale}`, async ({ page, baseURL }) => {
    let attempts = 0;
    await fixture(page, baseURL, (url) => {
      if (!url.pathname.endsWith('/token')) return { status: 404, body: {} };
      attempts++;
      return attempts === 1
        ? { status: 503, body: { msg: 'Upstream response' } }
        : { status: 400, body: { error_code: 'invalid_credentials', msg: 'Rejected' } };
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((lang) => localStorage.setItem('lha-language', lang), locale);
    await page.goto('/account');
    const form = page.locator('.account-access-form');
    const heading = form.getByRole('heading', { level: 1 });
    const banner = page.locator('.cookie-banner');
    await expect(heading).toBeInViewport();
    await expect(form.locator('input[type=email]')).toBeInViewport();
    await expect(banner).toBeVisible();
    const edges = { heading: await heading.boundingBox(), email: await form.locator('input[type=email]').boundingBox(), banner: await banner.boundingBox() };
    expect(edges.heading.y + edges.heading.height).toBeLessThan(edges.banner.y);
    expect(edges.email.y + edges.email.height).toBeLessThan(edges.banner.y);
    console.log(`account first visit ${locale}: title y=${Math.round(edges.heading.y)}, email y=${Math.round(edges.email.y)}, consent y=${Math.round(edges.banner.y)}`);
    await dismissCookie(page);
    await form.locator('input[type=email]').fill(email);
    await form.locator('input[autocomplete=current-password]').fill(password);
    await form.locator('.btn-primary[type=submit]').click();
    const outage = form.getByRole('alert');
    await expect(outage).toContainText(locale === 'ar' ? 'خدمة الحسابات غير متاحة مؤقتًا' : 'temporarily unavailable');
    await expect(outage.getByRole('link')).toHaveAttribute('href', '/order-tracking');
    await expect(outage).not.toContainText('Upstream response');
    expect(attempts).toBe(1);
    await outage.getByRole('button').click();
    await expect(form.locator('#account-error-summary')).toContainText(locale === 'ar' ? 'غير صحيحة' : 'incorrect');
    await expect(form.locator('input[type=email]')).toHaveValue(email);
    expect(attempts).toBe(2);
  });
}

test('recovery rejects an outage, gives conditional guidance on acknowledgement, and ignores URL hints', async ({ page, baseURL }) => {
  let recoveries = 0;
  await fixture(page, baseURL, (url) => {
    if (!url.pathname.endsWith('/recover')) return { status: 404, body: {} };
    recoveries++;
    return recoveries === 1
      ? { status: 503, body: { msg: 'Provider paused' } }
      : { status: 200, body: {} };
  });
  await page.goto('/account?verified=1');
  const form = page.locator('.account-access-form');
  await expect(form.getByText('This page cannot confirm your email by itself.', { exact: false })).toBeVisible();
  await expect(page.getByText('Email verified.', { exact: true })).toHaveCount(0);
  await page.goto('/account?mode=reset-password');
  await expect(form.getByRole('heading', { name: 'Reset password' })).toBeVisible();
  await expect(form.locator('input[autocomplete=new-password]')).toHaveCount(0);
  await dismissCookie(page);
  await form.locator('input[type=email]').fill(email);
  await form.locator('.btn-primary[type=submit]').click();
  const outage = form.getByRole('alert');
  await expect(outage).toContainText('temporarily unavailable');
  await expect(form.locator('#account-error-summary')).toHaveCount(0);
  await outage.getByRole('button').click();
  await expect(form.locator('#account-error-summary')).toContainText('If an account exists');
  expect(recoveries).toBe(2);
});

test('a signup response missing a real user does not claim an account or email was created', async ({ page, baseURL }) => {
  let signups = 0;
  await fixture(page, baseURL, (url) => {
    if (!url.pathname.endsWith('/signup')) return { status: 404, body: {} };
    signups++;
    return { status: 200, body: {} };
  });
  await page.goto('/account?mode=signup');
  await dismissCookie(page);
  const form = page.locator('.account-access-form');
  await form.locator('input[autocomplete=name]').fill('Synthetic Fixture');
  await form.locator('input[type=email]').fill(email);
  for (const field of await form.locator('input[autocomplete=new-password]').all()) await field.fill(password);
  await form.locator('.btn-primary[type=submit]').click();
  await expect(form.getByRole('alert')).toContainText('temporarily unavailable');
  await expect(form.locator('.account-verification-panel')).toHaveCount(0);
  expect(signups).toBe(1);
});
