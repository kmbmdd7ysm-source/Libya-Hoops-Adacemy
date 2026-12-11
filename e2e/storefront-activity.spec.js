import { test, expect } from '@playwright/test';

test('comparison actions reach the anonymous activity gateway only while consent is active', async ({
  page,
  context,
  baseURL,
}) => {
  const events = [];
  const origin = new URL(baseURL).origin;
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/storefront' && url.searchParams.get('action') === 'activity') {
      const body = request.postDataJSON();
      expect(Object.keys(body)).toEqual(['event']);
      expect(await request.headerValue('referer')).toBeNull();
      expect(await request.headerValue('cookie')).toBeNull();
      events.push(body.event);
      return route.fulfill({ status: 204 });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    return route.continue();
  });
  await context.addCookies([{ name: 'fixture', value: 'local', url: origin }]);
  await page.addInitScript(() =>
    localStorage.setItem('lha-cookie-consent', JSON.stringify({ analytics: false })),
  );
  await page.goto('/products/all-i-know-is-win-tee');
  const toggle = page.locator('.compare-product');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(events).toEqual([]);
  const settings = await context.newPage();
  await settings.goto('/events');
  const setConsent = (value) =>
    settings.evaluate(
      (analytics) => localStorage.setItem('lha-cookie-consent', JSON.stringify({ analytics })),
      value,
    );
  await setConsent(true);
  await expect.poll(() => events.filter((e) => e === 'view_item').length).toBe(1);
  await toggle.click();
  await expect.poll(() => events.filter((e) => e === 'comparison_remove').length).toBe(1);
  await toggle.click();
  await expect.poll(() => events.filter((e) => e === 'comparison_add').length).toBe(1);
  await setConsent(false);
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('lha-cookie-consent')).analytics === false,
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await setConsent(true);
  await expect.poll(() => events.filter((e) => e === 'view_item').length).toBe(2);
  expect(events.filter((e) => e === 'comparison_remove')).toHaveLength(1);
});
