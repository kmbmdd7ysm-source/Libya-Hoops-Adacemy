import geo from '../api/geo';
import { webcrypto } from 'node:crypto';
import { beforeEach } from 'vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  contactAttempt,
  finishContactAttempt,
  queuedContactAttempt,
} from '../src/services/contactAttempt';
import { readCheckoutDraft, saveCheckoutDraft } from '../src/services/checkoutSession';
import { useCatalogInventory } from '../src/hooks/useCatalogInventory';
import { sendContactInquiry } from '../src/services/formspree';
import handler from '../api/formspree';

beforeEach(() => vi.stubGlobal('crypto', webcrypto));
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});
const request = {
  email: 'guest@example.invalid',
  fullName: 'Guest',
  message: 'Shipping question',
  inquiryType: 'order',
};
const receipt = (id) => ({
  ok: true,
  provider: 'center-vision',
  centerVision: 'synced',
  inquiryPublicId: 'INQ-0000056',
  attemptId: id,
});

it('keeps only an opaque tab receipt and can recover a lost reply without reusing a successful attempt', async () => {
  const ids = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, options) => {
      const { attemptId } = JSON.parse(options.body);
      ids.push(attemptId);
      if (ids.length === 1) throw Error('connection interrupted');
      return Response.json(receipt(ids.length === 2 ? 'wrong' : attemptId));
    }),
  );
  await expect(sendContactInquiry({ ...request, submittedAt: 'first' }, 'Order')).rejects.toThrow();
  expect(sessionStorage.getItem('lha-contact-attempt')).not.toMatch(/Shipping|guest@|Guest/);
  await expect(
    sendContactInquiry({ ...request, submittedAt: 'second' }, 'Order'),
  ).rejects.toThrow();
  await sendContactInquiry(request, 'Order');
  await sendContactInquiry(request, 'Order');
  expect(new Set(ids.slice(0, 3)).size).toBe(1);
  expect(ids[3]).not.toBe(ids[0]);
  expect(sessionStorage.getItem('lha-contact-attempt')).toBeNull();
});
it('separates edited submissions, preserves current receipt after late completion and matches old queue rows in separate tabs', async () => {
  const first = await contactAttempt(request),
    second = await contactAttempt({ ...request, message: 'Different' });
  finishContactAttempt(first);
  expect(await contactAttempt({ ...request, message: 'Different' })).toBe(second);
  finishContactAttempt(second);
  const item = { id: 'legacy-100', body: request };
  expect(await queuedContactAttempt(item)).toBe(
    await queuedContactAttempt(JSON.parse(JSON.stringify(item))),
  );
  expect(await queuedContactAttempt(item)).not.toBe(
    await queuedContactAttempt({ ...item, id: 'legacy-101' }),
  );
});
it('refuses a mismatched upstream receipt and preserves the central conflict response', async () => {
  const id = crypto.randomUUID(),
    res = {
      code: 0,
      setHeader() {},
      status(n) {
        this.code = n;
        return this;
      },
      json(b) {
        this.body = b;
        return this;
      },
    };
  const req = { method: 'POST', headers: {}, body: { ...request, attemptId: id } };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ publicId: 'INQ-0000056', attemptId: crypto.randomUUID() }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 409 })),
  );
  await handler(req, res);
  expect(res.code).toBe(502);
  await handler(req, res);
  expect(res.code).toBe(409);
});
it('recovers only supported text fields from stored checkout forms and clears unusable drafts', () => {
  saveCheckoutDraft(null, {
    email: 'guest@example.invalid',
    city: { unexpected: true },
    futureField: 'unused',
  });
  expect(readCheckoutDraft(null)).toEqual({ email: 'guest@example.invalid' });
  sessionStorage.setItem(
    'lha-checkout-form:guest',
    JSON.stringify({ expires: Date.now() + 60000, form: ['unexpected'] }),
  );
  expect(readCheckoutDraft(null)).toBeNull();
  expect(sessionStorage.getItem('lha-checkout-form:guest')).toBeNull();
});
it('retains the last complete central inventory across incomplete and duplicated refreshes', async () => {
  const ok = (variants) => Response.json({ authority: 'center-vision', variants });
  const transport = vi
    .fn()
    .mockResolvedValueOnce(ok([{ sku: 'A', available: 0 }]))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(
      ok([
        { sku: 'A', available: 3 },
        { sku: 'A', available: 8 },
      ]),
    )
    .mockResolvedValueOnce(Response.json({ authority: 'not-enabled', variants: [] }));
  vi.stubGlobal('fetch', transport);
  const { result, unmount } = renderHook(() => useCatalogInventory(true));
  await waitFor(() => expect(result.current).toEqual({ A: 0 }));
  for (const expected of [{ A: 0 }, { A: 0 }, null]) {
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(result.current).toEqual(expected);
  }
  unmount();
});

it('accepts same-origin JSON contacts and rejects unsupported input before forwarding', async () => {
  const res = {
    code: 0,
    setHeader() {},
    status(n) {
      this.code = n;
      return this;
    },
    json() {
      return this;
    },
  };
  const transport = vi.fn().mockResolvedValue(Response.json({ publicId: 'INQ-0000056' }));
  vi.stubGlobal('fetch', transport);
  const headers = {
    host: 'fixture.example',
    origin: 'https://fixture.example',
    'content-type': 'application/json',
  };
  await handler(
    { method: 'POST', headers: { ...headers, 'content-type': 'text/plain' }, body: request },
    res,
  );
  expect(res.code).toBe(415);
  expect(transport).not.toHaveBeenCalled();
  await handler(
    { method: 'POST', headers: { ...headers, 'sec-fetch-site': 'cross-site' }, body: request },
    res,
  );
  expect(res.code).toBe(403);
  expect(transport).not.toHaveBeenCalled();
  await handler({ method: 'POST', headers, body: request }, res);
  expect(res.code).toBe(200);
});
it('returns only a two-letter country hint for reads and never caches it', () => {
  const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), end: vi.fn(), json: vi.fn() };
  for (const [header, expected] of [
    ['ly', 'LY'],
    ['unspecified', ''],
    [null, ''],
  ]) {
    geo({ method: 'GET', headers: { 'x-vercel-ip-country': header } }, res);
    expect(res.json).toHaveBeenLastCalledWith({ country: expected });
  }
  geo({ method: 'POST', headers: {} }, res);
  expect(res.status).toHaveBeenLastCalledWith(405);
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
});

it('keeps stock at zero when the initial central inventory is rejected and recovers on a verified update', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ error: 'invalid_inventory_response' }, { status: 502 }),
      )
      .mockResolvedValueOnce(
        Response.json({ authority: 'center-vision', variants: [{ sku: 'A', available: 2 }] }),
      ),
  );
  const { result, unmount } = renderHook(() => useCatalogInventory(true));
  await waitFor(() => expect(result.current).toEqual({}));
  await act(async () => {
    window.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(result.current).toEqual({ A: 2 });
  unmount();
});

it('refreshes inventory immediately on reconnect even during a stalled read', async () => {
  let resolveOld;
  const old = new Promise((resolve) => {
    resolveOld = resolve;
  });
  const stock = (available) =>
    Response.json({ authority: 'center-vision', variants: [{ sku: 'shirt', available }] });
  const transport = vi.fn().mockReturnValueOnce(old).mockResolvedValueOnce(stock(0));
  vi.stubGlobal('fetch', transport);
  const { result, unmount } = renderHook(() => useCatalogInventory(true));
  try {
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[0][1].signal.aborted).toBe(true);
    expect(result.current).toEqual({ shirt: 0 });
    await act(async () => {
      resolveOld(stock(5));
    });
    expect(result.current).toEqual({ shirt: 0 });
  } finally {
    unmount();
  }
});
