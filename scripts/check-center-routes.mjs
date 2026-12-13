import assert from 'node:assert/strict';

// Exercise real handlers with an unavailable synthetic upstream. No sockets,
// credentials, user data, or dependency on a running development server.
export async function checkCenterRoutes() {
  const base = 'https://center.example.invalid/api';
  const email = 'fixture@example.invalid';
  const fullName = 'Test Buyer';
  const orderNumber = 'LH-ORD-0000001';
  const idempotencyKey = '00000000-0000-4000-8000-000000000001';
  const item = { sku: 'TEST-SKU', quantity: 1, id: 'test' };
  const cases = [
    ['customer', '/lha/customer/status', { action: 'status' }],
    ['customer', '/lha/customer/data/state', { action: 'state' }],
    ['commerce-settings', '/public/store/lha/commerce-settings'],
    ['commerce-settings', '/public/store/lha/commerce-settings', { view: 'payment-methods' }],
    ['commerce-settings', '/public/lha/training-offers', { view: 'training-offers' }],
    ['center-vision-inventory', '/public/store/inventory?siteKey=LHA'],
    ['order-sync-health', '/health/ready'],
    ['center-vision-order-lookup', '/public/store/lha/order-lookup', {}, { email, orderNumber }],
    [
      'order-notification',
      '/public/store/lha/cod-order',
      {},
      {
        paymentMethod: 'Cash on Delivery',
        orderNumber,
        message: 'test',
        syncPayload: { email, idempotencyKey, shipping: { country: 'LY' }, items: [item] },
      },
    ],
    ['formspree', '/public/inquiries', {}, { email, fullName, message: 'test' }],
    ['storefront', '/public/lha/activity', { action: 'activity' }, { event: 'page_view' }],
    ['storefront', '/public/lha/newsletter', { action: 'newsletter' }, { email, consent: true }],
    [
      'storefront',
      '/public/lha/newsletter/action',
      { action: 'newsletter-action' },
      {
        id: 'INQ-0000001',
        action: 'cancel',
        token: 'x'.repeat(43),
      },
    ],
    [
      'storefront',
      '/public/lha/events/LHA-EVENT-EV01/register',
      { action: 'event' },
      { email, fullName, id: 'ev01' },
    ],
    [
      'storefront',
      '/public/store/lha/payment-session',
      { action: 'payment' },
      { idempotencyKey, customer: { email }, items: [item] },
    ],
  ];
  const originalFetch = globalThis.fetch;
  const originalBase = process.env.CENTER_VISION_API_BASE_URL;
  const calls = [];
  try {
    process.env.CENTER_VISION_API_BASE_URL = base;
    globalThis.fetch = async (url, options) => {
      calls.push([
        String(url),
        options?.method ?? 'GET',
        options?.redirect,
        Boolean(options?.signal),
      ]);
      return Response.json(
        { internal: 'test-marker' },
        { status: options?.method === 'POST' ? 429 : 503 },
      );
    };
    for (const [name, path, query, body] of cases) {
      const { default: handler } = await import('../api/' + name + '.js');
      const method = body ? 'POST' : 'GET';
      const headers = {
        origin: 'https://shop.example.invalid',
        host: 'shop.example.invalid',
        'content-type': 'application/json',
      };
      const res = {
        headers: new Headers(),
        setHeader(key, value) {
          this.headers.set(key, value);
        },
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(payload) {
          this.payload = payload;
        },
      };
      await handler({ method, headers, query, body }, res);
      assert.deepEqual(
        calls.splice(0),
        [[base + '/v1' + path, method, 'error', true]],
        name + ' routing',
      );
      assert.ok(
        res.statusCode >= 400 && res.statusCode < 600,
        name + ' accepted an upstream rejection',
      );
      assert.match(res.headers.get('cache-control') ?? '', /\bno-store\b/, name + ' cache policy');
      assert.doesNotMatch(
        JSON.stringify(res.payload),
        /test-marker/,
        name + ' upstream error disclosure',
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalBase === undefined) delete process.env.CENTER_VISION_API_BASE_URL;
    else process.env.CENTER_VISION_API_BASE_URL = originalBase;
  }
  return cases.length;
}
