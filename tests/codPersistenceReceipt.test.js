import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendFormspree } from '../src/services/formspree';

const order = {
  formType: 'order',
  orderNumber: 'LHA-LOCAL-FIXTURE',
  message: 'Synthetic order, no money or customer data',
  email: 'fixture@lha.example',
  syncPayload: { idempotencyKey: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' },
};

const accepted = {
  ok: true,
  provider: 'center-vision',
  centerVision: 'synced',
  orderNumber: 'LH-ORD-0000010',
  centerVisionOrderPublicId: 'LH-ORD-0000010',
  notification: 'pending',
  duplicate: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('authoritative Academy order receipt', () => {
  it.each([
    ['empty body', null],
    ['malformed JSON body', '<!doctype html>'],
    ['generic success', JSON.stringify({ ok: true })],
    [
      'different canonical IDs',
      JSON.stringify({ ...accepted, centerVisionOrderPublicId: 'LHA-OTHER' }),
    ],
    [
      'non-canonical order number',
      JSON.stringify({ ...accepted, orderNumber: 'other', centerVisionOrderPublicId: 'other' }),
    ],
    ['not persisted', JSON.stringify({ ...accepted, centerVision: 'pending' })],
  ])('keeps %s unconfirmed and retries with the same key', async (_label, body) => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => new Response(body, { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const check = expect(sendFormspree(order)).rejects.toThrow('order_persistence_not_confirmed');
    await vi.runAllTimersAsync();
    await check;
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const [url, request] of fetch.mock.calls) {
      expect(url).toBe('/api/order-notification');
      const normalized = JSON.parse(request.body);
      expect(JSON.parse(normalized.syncPayload).idempotencyKey).toBe(
        order.syncPayload.idempotencyKey,
      );
    }
  });

  it.each(['pending', 'sent', 'not_sent'])(
    'returns a stored order even when notification is %s',
    async (notification) => {
      const fetch = vi.fn(async () => Response.json({ ...accepted, notification }));
      vi.stubGlobal('fetch', fetch);
      await expect(sendFormspree(order)).resolves.toMatchObject({
        orderNumber: accepted.orderNumber,
        notification,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it('rejects generic success for non-order contact messages', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ok: true })),
    );
    await expect(sendFormspree({ formType: 'contact', email: order.email })).rejects.toThrow(
      'inquiry_persistence_not_confirmed',
    );
  });
});

it('recovers the same order after an ambiguous 202 without treating notification as payment evidence', async () => {
  vi.useFakeTimers();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...accepted, notification: 'sent' }, { status: 202 }))
    .mockResolvedValueOnce(
      Response.json({ ...accepted, duplicate: true, notification: 'pending' }),
    );
  vi.stubGlobal('fetch', fetch);
  const check = expect(sendFormspree(order)).resolves.toMatchObject({
    orderNumber: accepted.orderNumber,
    duplicate: true,
    notification: 'pending',
  });
  await vi.runAllTimersAsync();
  await check;
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][1].body).toBe(fetch.mock.calls[0][1].body);
});
