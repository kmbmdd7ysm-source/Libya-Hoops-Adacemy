import { describe, expect, it, vi } from 'vitest';
import { getOrderDetails, lookupGuestOrder } from '../src/services/orders.js';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(file, 'utf8');

describe('phase 1 order synchronization invariants', () => {
  it('requires Center Vision synchronization before checkout success', () => {
    const notification = read('api/order-notification.js');
    const checkout = read('src/pages/CheckoutPage.jsx');

    expect(notification).toContain('/v1/public/store/lha/cod-order');
    expect(notification).toContain("centerVision: 'synced'");
    expect(notification).toContain("error: 'order_sync_failed'");
    expect(notification).toContain("stage = 'center_vision'");
    expect(checkout).toContain('Your order could not be fully confirmed.');
  });

  it('sends SKU lines to Center Vision and persists its canonical order ID', () => {
    const notification = read('api/order-notification.js');
    const checkout = read('src/pages/CheckoutPage.jsx');
    const orders = read('src/services/orders.js');

    expect(notification).toContain('idempotencyKey');
    expect(checkout).toContain('sku: item.sku || null');
    expect(checkout).toContain('canonicalNumber = notification.orderNumber');
    expect(orders).toContain("source: 'center-vision'");
  });

  it('uses Center Vision for order readiness and guest lookup', () => {
    const health = read('api/order-sync-health.js');
    const lookup = read('api/center-vision-order-lookup.js');
    const orders = read('src/services/orders.js');

    expect(health).toContain("orderAuthority: 'center-vision'");
    expect(health).toContain('/v1/health/ready');
    expect(lookup).toContain('/v1/public/store/lha/order-lookup');
    expect(orders).toContain('/api/center-vision-order-lookup');
  });

  it('keeps order synchronization retryable and idempotent', () => {
    const notification = read('api/order-notification.js');

    expect(notification).toContain('idempotencyKey');
    expect(notification).toContain('for (let attempt = 0; attempt < 3; attempt += 1)');
    expect(notification).toContain('retryable: true');
  });
  it('prioritizes Center Vision status when a verified customer opens an order', async () => {
    const publicId = 'LH-ORD-0001234';
    const shipment = { status: 'OUT_FOR_DELIVERY', trackingNumber: '00021' };
    const params = { orderNumber: publicId, userId: 'owner', email: 'Buyer@example.test' };
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ order: { publicId, shipment } }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json([]));
    try {
      await expect(getOrderDetails(params)).resolves.toMatchObject({
        state: 'success',
        source: 'center-vision',
        verifiedEmail: 'buyer@example.test',
        order: { shipment },
      });
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.calls[0][0]).toBe('/api/center-vision-order-lookup');
      await expect(getOrderDetails(params)).resolves.toMatchObject({
        state: 'error',
        order: null,
        error: expect.any(Error),
      });
      expect(request).toHaveBeenCalledTimes(3);
      expect(request.mock.calls[1][0]).toBe('/api/center-vision-order-lookup');
      expect(request.mock.calls[2][1].headers['X-LHA-Customer-Id']).toBe('owner');
    } finally {
      request.mockRestore();
    }
  });

  it('refreshes verified order tracking without requiring a page reload', () => {
    const detail = read('src/pages/OrderDetailPage.jsx');
    expect(detail).toContain('const interval = setInterval(refresh, 30_000)');
    expect(detail).toContain("document.visibilityState === 'hidden'");
    expect(detail).toContain('clearInterval(interval)');
  });

  it('maps the operational Center Vision order and fulfillment states in both languages', () => {
    const statuses = read('src/services/orderStatus.js');
    expect(statuses).toContain("draft: { category: 'pending'");
    expect(statuses).toContain("partial: { category: 'warning'");
    expect(statuses).toContain("on_hold: { category: 'warning'");
  });

  it('retains central shipment state and shows it in verified order tracking', async () => {
    const publicId = 'LH-ORD-0001234';
    const shipment = { status: 'OUT_FOR_DELIVERY', trackingNumber: '00021' };
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ order: { publicId, shipment: { ...shipment, internalNote: 'staff' } } }),
      );
    try {
      const result = await lookupGuestOrder(publicId, 'buyer@example.test');
      expect(result.order.shipment).toEqual(shipment);
    } finally {
      request.mockRestore();
    }
    const statuses = read('src/services/orderStatus.js');
    const detail = read('src/pages/OrderDetailPage.jsx');
    expect(statuses).toContain("out_for_delivery: { category: 'pending'");
    expect(detail).toContain("presentOrderStatus('shipment', order.shipment.status, lang)");
    expect(detail).toContain('order.shipment?.trackingNumber');
  });

  it('uses real Center Vision stock only when inventory authority is enabled', () => {
    const proxy = read('api/center-vision-inventory.js');
    const page = read('src/pages/ProductPage.jsx');
    expect(proxy).toContain('/v1/public/store/inventory?siteKey=LHA');
    const inventory = read('src/hooks/useCatalogInventory.js');
    expect(inventory).toContain('publicInventory(raw)');
    expect(inventory).toContain('authoritativeStock[variant.sku] ?? 0');
    expect(page).toContain('maxStock: effectiveStock(matchedVariant)');
  });
});
