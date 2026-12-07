import { expect, test } from '@playwright/test';

for (const [locale, width] of [
  ['en', 320],
  ['ar', 390],
  ['en', 1440],
  ['ar', 1440],
]) {
  test(`support and FAQ entry points remain visible with cookie choices (${locale}, ${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript((lang) => localStorage.setItem('lha-language', lang), locale);
    await page.goto('/contact');
    const hero = page.locator('main .page-hero--journey');
    const message = hero.locator('a[href="#contact-message"]');
    const track = hero.locator('a[href="/order-tracking"]');
    const consent = page.locator('.cookie-banner');
    await expect(message).toBeInViewport();
    await expect(track).toBeInViewport();
    await expect(consent).toBeVisible();
    if (width < 768) {
      const banner = await consent.boundingBox();
      for (const action of [message, track]) {
        const bounds = await action.boundingBox();
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(banner.y);
      }
    }
    await message.click();
    await expect(page).toHaveURL(/#contact-message$/);
    await expect(page.locator('.support-content-heading').first()).toBeInViewport();
    await expect(page.locator('.support-optional')).not.toHaveAttribute('open');
    await expect(page.locator('.support-optional input[type="tel"]')).not.toBeVisible();

    await page.goto('/faq');
    const faq = page.locator('main .page-hero--journey');
    await expect(faq.locator('a[href="/contact"]')).toBeInViewport();
    await faq.locator('a[href="#faq-topics"]').click();
    await expect(page).toHaveURL(/#faq-topics$/);
    await expect(page.locator('.faq-jump-nav')).toBeInViewport();
    const support = page.locator('.support-next-step');
    await expect(support.locator('a[href="/order-tracking"]')).toHaveCount(1);
    await expect(support.locator('a[href="/contact"]')).toHaveCount(1);
    const dimensions = await page.evaluate(() => [
      document.documentElement.clientWidth,
      document.documentElement.scrollWidth,
    ]);
    expect(dimensions[1]).toBeLessThanOrEqual(dimensions[0] + 2);
  });
}

test('contact keeps a failed draft in the form only and can retry deliberately', async ({
  page,
  baseURL,
}) => {
  const local = new URL(baseURL).origin;
  let attempts = 0;
  let externalWrites = 0;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === local) return route.continue();
    if (route.request().method() !== 'GET') externalWrites++;
    return route.abort();
  });
  await page.route('**/api/formspree', (route) => {
    attempts++;
    const body = route.request().postDataJSON();
    expect(body.form_type).toBe('contact');
    expect(body.inquiryType).toBe('order');
    expect(body.consent).toBe('true');
    expect(body.orderNumber).toBe('FIXTURE-123');
    return attempts === 1
      ? route.fulfill({ status: 502, json: { ok: false, error: 'fixture_failure' } })
      : route.fulfill({ json: { ok: true, provider: 'formspree', centerVision: 'pending' } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/contact?type=order');
  const dismiss = page.locator('.cookie-banner .btn-secondary').first();
  if (await dismiss.isVisible()) await dismiss.click();
  const form = page.locator('.contact-form');
  await form.locator('[autocomplete="name"]').fill('Fixture Visitor');
  await form.locator('input[type="email"]').fill('visitor@lha.example');
  await form.locator('input[maxlength="80"]').fill('FIXTURE-123');
  await form.locator('textarea').fill('This is a local Academy support fixture.');
  await form.locator('input[type="checkbox"]').check();
  const submit = form.locator('button[type="submit"]');
  await submit.click();
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(form.locator('textarea')).toHaveValue('This is a local Academy support fixture.');
  await page.evaluate(() => dispatchEvent(new Event('online')));
  expect(attempts).toBe(1);
  expect(externalWrites).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('lha-formspree-retry-v3'))).toBeNull();
  await submit.click();
  await expect(page.locator('.contact-form-wrap .notice--ok')).toBeVisible();
  expect(attempts).toBe(2);
  expect(externalWrites).toBe(0);
});
