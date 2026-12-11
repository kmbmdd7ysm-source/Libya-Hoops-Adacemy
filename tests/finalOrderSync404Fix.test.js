import { describe, expect, it, vi } from 'vitest';
import { getMyOrders } from '../src/services/orders';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(file, 'utf8');

describe('final cross-device order, total, and refresh fixes', () => {
  it('uses the saved display total on every order card', () => {
    const card = read('src/components/account/OrderCard.jsx');
    expect(card).toContain('(order.displayTotal ?? order.total).toFixed(2)');
    expect(card).not.toContain('{order.total.toFixed(2)} {order.displayCurrency}');
  });

  it('reads order history from the central customer session', async () => {
    const order = { publicId: 'LH-ORD-0000042', currencyCode: 'USD', total: '24.00' };
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json([order]));
    try {
      await expect(getMyOrders('customer-42')).resolves.toMatchObject({
        source: 'center-vision',
        orders: [{ orderNumber: order.publicId, currency: 'USD', total: 24 }],
      });
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        '/api/customer?action=orders',
        expect.objectContaining({
          method: 'GET',
          credentials: 'same-origin',
          headers: expect.objectContaining({ 'X-LHA-Customer-Id': 'customer-42' }),
        }),
      );
    } finally {
      request.mockRestore();
    }
  });

  it('keeps API routes excluded while routing SPA refreshes to the application root', () => {
    const vercel = JSON.parse(read('vercel.json'));
    expect(vercel.rewrites).toEqual([{ source: '/((?!api/).*)', destination: '/' }]);
  });

  it('does not cache private order pages in the service worker', () => {
    const worker = read('public/sw.js');
    expect(worker).toContain('\\/order-tracking\\b');
    expect(worker).toContain('const PRIVATE=');
    expect(worker).toContain('PRIVATE.test(u.href)');
  });

  it('requires Center Vision synchronization before checkout success', () => {
    const notification = read('api/order-notification.js');
    const checkout = read('src/pages/CheckoutPage.jsx');
    expect(notification).toContain('/v1/public/store/lha/cod-order');
    expect(notification).toContain("centerVision: 'synced'");
    expect(notification).toContain("error: 'order_sync_failed'");
    expect(notification).toContain("stage = 'center_vision'");
    expect(checkout).toContain('Your order could not be fully confirmed.');
  });

  it('uses Center Vision as the order synchronization readiness authority', () => {
    const health = read('api/order-sync-health.js');
    expect(health).toContain("orderAuthority: 'center-vision'");
    expect(health).toContain('/v1/health/ready');
  });

  it('uses Center Vision for canonical order creation and guest lookup', () => {
    const notification = read('api/order-notification.js');
    const lookup = read('api/center-vision-order-lookup.js');
    expect(notification).toContain('/v1/public/store/lha/cod-order');
    expect(notification).toContain("provider: 'center-vision'");
    expect(lookup).toContain('/v1/public/store/lha/order-lookup');
  });
});
