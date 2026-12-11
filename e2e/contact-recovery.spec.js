import { test, expect } from '@playwright/test';

test('a contact submission keeps its opaque key after an ambiguous result and a reload', async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL).origin,
    attempts = [];
  await page.addInitScript(() => localStorage.setItem('lha-cookie-consent', '{}'));
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== origin) return r.abort();
    if (u.pathname === '/api/formspree') {
      const body = r.request().postDataJSON();
      attempts.push(body.attemptId);
      if (attempts.length === 1) return r.abort('failed');
      return r.fulfill({
        json: {
          ok: true,
          provider: 'center-vision',
          centerVision: 'synced',
          inquiryPublicId: 'INQ-0000056',
          inbox: 'routed',
          attemptId: body.attemptId,
        },
      });
    }
    if (u.pathname.startsWith('/api/')) return r.fulfill({ json: {} });
    return r.continue();
  });
  await page.goto('/contact?type=program&program=youth-development');
  async function submit() {
    const form = page.locator('.contact-form');
    await form.locator('[autocomplete=name]').fill('Recovery fixture');
    await form.locator('[type=email]').fill('recovery@example.invalid');
    await form.locator('textarea').fill('Programme question');
    await form.locator('[type=checkbox]').check();
    await form.locator('[type=submit]').click();
  }
  await submit();
  await expect(page.locator('.contact-form [role=alert]')).toBeVisible();
  const saved = await page.evaluate(() => sessionStorage.getItem('lha-contact-attempt'));
  expect(saved).toBeTruthy();
  expect(saved).not.toMatch(/recovery@|Programme question|Recovery fixture/);
  await page.reload();
  await submit();
  await expect(page.locator('.contact-form-wrap [role=status]')).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toBe(attempts[0]);
  expect(await page.evaluate(() => sessionStorage.getItem('lha-contact-attempt'))).toBeNull();
});
