import { expect, test } from '@playwright/test';
import { centralAccount } from './fixtures/centralAccount.js';

const order = {
  publicId: 'LH-ORD-0000053',
  currencyCode: 'USD',
  orderDate: '2026-12-10T00:00:00Z',
  subtotal: 40,
  shippingTotal: 0,
  total: 40,
  status: 'CONFIRMED',
  paymentStatus: 'PARTIALLY_PAID',
  fulfillmentStatus: 'UNFULFILLED',
  lines: [
    { sku: 'LHA-TEE', description: 'Academy Tee', quantity: 2, unitPrice: 20, lineTotal: 40 },
  ],
};
const email = 'fixture@example.invalid';
const language = (page) =>
  page.addInitScript(() => {
    localStorage.setItem('lha-language', 'en');
    localStorage.setItem('lha-cookie-consent', '{}');
  });
test('history recovers on reconnect and clears the previous rows if the session changes', async ({
  page,
  baseURL,
}) => {
  await language(page);
  await centralAccount(page, baseURL);
  let status = 503;
  await page.route('**/api/customer?action=orders', (route) =>
    route.fulfill({
      status,
      json: status === 200 ? [order] : { error: 'unavailable' },
    }),
  );
  await page.goto('/order-tracking');
  const section = page.locator('section[aria-labelledby="my-orders-title"]');
  await expect(section.getByRole('alert')).toBeVisible();
  const online = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
  status = 200;
  await online();
  await expect(section.locator('.order-card')).toContainText('Partially Paid');
  status = 503;
  await online();
  await expect(section.getByRole('status')).toContainText('Some orders could not be loaded');
  await expect(section.locator('.order-card')).toContainText(order.publicId);
  status = 409;
  await online();
  await expect(section.getByRole('alert')).toBeVisible();
  await expect(section.locator('.order-card')).toHaveCount(0);
});
test('a guest receipt expires at its original deadline across reload and a pending refresh', async ({
  page,
  baseURL,
}) => {
  await language(page);
  await page.clock.install({ time: new Date('2026-12-11T08:00:00Z') });
  const latest = { ...order };
  await centralAccount(page, baseURL, { verified: false, orders: [latest], email });
  await page.goto('/order-tracking/' + order.publicId.toLowerCase());
  const field = page.locator('.track-form input[type=email]');
  await field.fill(email);
  await page.locator('.track-form button').click();
  await expect(page.locator('.order-detail')).toContainText(order.publicId);
  const deadline = () =>
    page.evaluate(
      () => JSON.parse(sessionStorage.getItem('lha-tracking-session-v1')).entries[0]?.expires,
    );
  const original = await deadline();
  await page.clock.fastForward(12 * 60000);
  await page.reload();
  await expect(page.locator('.order-detail')).toContainText(order.publicId);
  expect(await deadline()).toBe(original);
  // Move close to expiry before holding the request. A transport timeout is
  // shorter than the verification window and would cancel the simulated reply.
  const payment = page.locator('.order-detail-status dd').filter({ hasText: /Paid/ });
  await expect(payment).toHaveText('Partially Paid');
  latest.paymentStatus = 'PAID';
  const lastPoll = page.waitForResponse('**/api/center-vision-order-lookup');
  const untilLastPoll = original - (await page.evaluate(() => Date.now())) - 8000;
  await page.clock.fastForward(untilLastPoll);
  await lastPoll;
  // Response headers can arrive before the refresh releases its in-flight
  // guard. Verify the actual update before simulating another online event.
  await expect(payment).toHaveText('Paid');
  expect(await deadline()).toBe(original);

  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/center-vision-order-lookup', async (route) => {
    await held;
    await route.fulfill({ json: { order } });
  });
  const inflight = page.waitForRequest('**/api/center-vision-order-lookup');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await inflight;
  const remaining = original - (await page.evaluate(() => Date.now()));
  await page.clock.fastForward(Math.max(1, remaining + 100));
  await expect(field).toBeVisible();
  await expect(field).toHaveValue('');
  await expect(page.locator('.order-detail')).toHaveCount(0);
  const done = page.waitForResponse('**/api/center-vision-order-lookup');
  release();
  await done;
  await expect(field).toBeVisible();
  await expect(page.locator('.order-detail')).toHaveCount(0);
  expect(await deadline()).toBeUndefined();
});
