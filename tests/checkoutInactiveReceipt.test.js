import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, expect, it, vi } from 'vitest';
import { checkoutAttempt } from '../src/services/checkoutSession';
import { sendFormspree } from '../src/services/formspree';

const request = { lines: [['test', 1]], currency: 'USD' };
const key = 'lha-cart:guest';
const snapshot = JSON.stringify(request.lines);
const retry = (prior, scope) => checkoutAttempt(request, scope, prior, null, request);
const submit = (attempt, scope = attempt.scope) =>
  sendFormspree({
    formType: 'order',
    syncPayload: { idempotencyKey: attempt.id, accountScope: scope },
  });
const inactive = (attempt, patch) =>
  Response.json(
    { ok: false, error: 'inactive_order', retiredAttempt: attempt.id, retryable: false, ...patch },
    { status: 409 },
  );

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});
it.each([true, false])(
  'only an explicit new submission may follow a cancelled order, IndexedDB %s',
  async (enabled) => {
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('indexedDB', enabled ? new IDBFactory() : undefined);
    localStorage.setItem(key, snapshot);
    const attempt = await retry();
    const transport = vi.fn().mockResolvedValueOnce(inactive(attempt));
    vi.stubGlobal('fetch', transport);
    await expect(submit(attempt)).rejects.toThrow('409');
    expect(localStorage.getItem(key)).toBe(snapshot);
    expect(transport).toHaveBeenCalledOnce();
    const next = await retry(attempt);
    expect(next.id).not.toBe(attempt.id);
    expect((await retry()).id).toBe(next.id);
    transport.mockResolvedValueOnce(inactive(attempt));
    await expect(submit(attempt)).rejects.toThrow('409');
    expect((await retry(attempt)).id).toBe(next.id);
  },
);
it.each([
  { ok: true },
  { error: 'order_rejected' },
  { retryable: true },
  { retiredAttempt: 'other' },
  null,
])('keeps the same id on an unrelated or incomplete rejection %j', async (patch) => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  const attempt = await retry(null, 'buyer');
  const transport = vi
    .fn()
    .mockResolvedValueOnce(
      patch ? inactive(attempt, patch) : new Response('offline', { status: 409 }),
    );
  vi.stubGlobal('fetch', transport);
  await expect(submit(attempt)).rejects.toThrow('409');
  expect((await retry(attempt, 'buyer')).id).toBe(attempt.id);
  expect(transport).toHaveBeenCalledOnce();
});
it('cannot retire an attempt from another cart or account', async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  const a = await retry(null, 'a');
  const b = await retry(null, 'b');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(inactive(a)).mockResolvedValueOnce(inactive(b)),
  );
  await expect(submit(a, 'b')).rejects.toThrow('409');
  expect((await retry(a, 'a')).id).toBe(a.id);
  expect((await retry(b, 'b')).id).toBe(b.id);
  await expect(submit(b)).rejects.toThrow('409');
  expect((await retry(b, 'b')).id).not.toBe(b.id);
});
