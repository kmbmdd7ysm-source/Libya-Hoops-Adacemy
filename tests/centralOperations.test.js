import { afterEach, describe, expect, it, vi } from 'vitest';
import inventory from '../api/center-vision-inventory.js';
import readiness from '../api/order-sync-health.js';

async function request(handler, upstream, method = 'GET') {
  const fetch = vi.fn().mockResolvedValue(upstream);
  vi.stubGlobal('fetch', fetch);
  const res = {
    setHeader: vi.fn(),
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };
  await handler({ method }, res);
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0], fetch };
}
afterEach(() => vi.unstubAllGlobals());

describe('central order readiness', () => {
  it('requires a ready database and storage before confirming order-service health', async () => {
    const { status, body } = await request(
      readiness,
      Response.json({
        status: 'ready',
        database: 'ok',
        storage: { status: 'ok', driver: 'local' },
      }),
    );
    expect(status).toBe(200);
    expect(body).toEqual({
      ok: true,
      orderAuthority: 'center-vision',
      centerVision: { status: 'ready' },
    });
  });

  it.each([
    new Response('ok'),
    Response.json({ status: 'ready', storage: { status: 'ok' } }),
    Response.json({ status: 'ready', database: 'ok', storage: { status: 'failed' } }),
    Response.json({ status: 'ok', database: 'ok', storage: { status: 'ok' } }),
    new Response(null, { status: 503 }),
  ])('reports an unavailable dependency with HTTP 503', async (upstream) => {
    const { status, body } = await request(readiness, upstream);
    expect(status).toBe(503);
    expect(body).toMatchObject({ ok: false, centerVision: { status: 'failed' } });
  });
});

describe('public inventory contract', () => {
  const row = { sku: 'LHA-ITEM-XL', available: 0 };
  it('exposes only the public SKU and quantity, preserving zero stock', async () => {
    const { body, status } = await request(
      inventory,
      Response.json({
        authority: 'center-vision',
        ok: false,
        internalId: 'fixture',
        variants: [
          { ...row, warehouse: 'fixture' },
          { sku: 'LHA-ITEM-L', available: 2 },
        ],
      }),
    );
    expect(status).toBe(200);
    expect(body).toEqual({
      ok: true,
      authority: 'center-vision',
      variants: [row, { sku: 'LHA-ITEM-L', available: 2 }],
    });
  });

  it('preserves the explicit disabled state', async () => {
    const { body } = await request(
      inventory,
      Response.json({ authority: 'not-enabled', variants: [] }),
    );
    expect(body).toEqual({ ok: true, authority: 'not-enabled', variants: [] });
  });

  it.each([
    { authority: 'not-enabled', variants: [row] },
    { authority: 'center-vision', variants: [] },
    { authority: 'center-vision', variants: [row, row] },
    ...[-1, 0.5, '2', Number.MAX_SAFE_INTEGER + 1].map((available) => ({
      authority: 'center-vision',
      variants: [row, { sku: 'LHA-ITEM-L', available }],
    })),
    { authority: 'center-vision', variants: [{ sku: ' ', available: 1 }] },
  ])('rejects the whole inconsistent snapshot', async (snapshot) => {
    const { status, body } = await request(inventory, Response.json(snapshot));
    expect(status).toBe(502);
    expect(body).toEqual({ ok: false, error: 'invalid_inventory_response' });
  });
  it('does not query Center Vision for an unsupported method', async () => {
    for (const handler of [inventory, readiness]) {
      const { status, fetch } = await request(handler, null, 'POST');
      expect(status).toBe(405);
      expect(fetch).not.toHaveBeenCalled();
    }
  });
});
