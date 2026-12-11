import { test, expect } from '@playwright/test';
const id = 'INQ-0000015',
  token = 'n'.repeat(43);
for (const [lang, action, state] of [
  ['ar', 'confirm', 'ACTIVE'],
  ['en', 'cancel', 'WITHDRAWN'],
]) {
  test(
    'newsletter ' + action + ' runs from an email link at the top of the home page (' + lang + ')',
    async ({ page }) => {
      const calls = [];
      await page.addInitScript((lang) => {
        localStorage.setItem('lha-language', lang);
        localStorage.setItem('lha-cookie-consent', '{}');
      }, lang);
      await page.route('**/api/storefront?action=newsletter-action', (route) => {
        calls.push(route.request().postDataJSON());
        return route.fulfill({ json: { ok: true, state } });
      });
      await page.goto(
        '/?from=mail#newsletter_action=' + id + '.' + action + '.' + token + '&keep=test',
      );
      await expect.poll(() => calls.length).toBe(1);
      await expect(page).toHaveURL(/\?from=mail#keep=test$/);
      expect(calls).toEqual([{ id, action, token }]);
      expect(await page.evaluate(() => scrollY)).toBe(0);
    },
  );
}
test('a failed subscription link can retry on reconnect without scrolling or reloading', async ({
  page,
}) => {
  let attempts = 0;
  await page.route('**/api/storefront?action=newsletter-action', (route) =>
    ++attempts === 1 ? route.abort() : route.fulfill({ json: { ok: true, state: 'ACTIVE' } }),
  );
  await page.goto('/#newsletter_action=' + id + '.confirm.' + token);
  await expect(page.locator('.newsletter-form [role=alert]')).toBeAttached();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page).toHaveURL(/\/$/);
  expect(attempts).toBe(2);
});
test('a tracking email from another customer or from the previous client never verifies a guest order', async ({
  page,
}) => {
  const lookups = [];
  await page.addInitScript(() => {
    sessionStorage.setItem('lha-order-verification:LH-ORD-0000009', 'former@example.invalid');
    sessionStorage.setItem(
      'lha-tracking-session-v1',
      JSON.stringify({
        scope: 'signed-in-fixture',
        entries: [
          {
            number: 'LH-ORD-0000009',
            email: 'former@example.invalid',
            expires: Date.now() + 60000,
          },
        ],
      }),
    );
  });
  await page.route('**/api/customer?action=session', (route) =>
    route.fulfill({ json: { user: null } }),
  );
  await page.route('**/api/center-vision-order-lookup', (route) => {
    lookups.push(route.request().postDataJSON());
    return route.fulfill({ status: 404, json: { ok: false } });
  });
  await page.goto('/order-tracking/LH-ORD-0000009');
  const input = page.locator('main input[type=email]');
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('');
  expect(lookups).toEqual([]);
  expect(
    await page.evaluate(() => sessionStorage.getItem('lha-order-verification:LH-ORD-0000009')),
  ).toBeNull();
});
