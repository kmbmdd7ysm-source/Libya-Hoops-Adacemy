import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/commerce-settings.js';
import { fetchUsdToLydRate } from '../src/services/commerceSettings';

const valid = {
  currency: 'USD',
  shippingCountry: 'LY',
  shippingLyd: 20,
  freeShippingThresholdUsd: 70,
  usdToLydRate: 9,
};
function response() {
  return {
    statusCode: 200,
    setHeader() {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}
afterEach(() => vi.restoreAllMocks());
describe('central commerce settings', () => {
  it('only reads settings from the central service and exposes the validated rate', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(valid));
    const res = response();
    await handler({ method: 'GET' }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, usdToLydRate: 9 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toMatch(/\/v1\/public\/store\/lha\/commerce-settings$/);
  });
  it.each([{ usdToLydRate: 0 }, { shippingLyd: 0 }, { shippingCountry: 'US' }])(
    'rejects a mismatched central policy: %j',
    async (patch) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ ...valid, ...patch }));
      const res = response();
      await handler({ method: 'GET' }, res);
      expect(res.statusCode).toBe(503);
      expect(res.body.ok).toBe(false);
    },
  );
  it('uses the same-origin endpoint rather than Supabase', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ ok: true, usdToLydRate: 10 }));
    await expect(fetchUsdToLydRate()).resolves.toBe(10);
    expect(fetch.mock.calls[0][0]).toBe('/api/commerce-settings');
  });
  it('does not accept an unsuccessful receipt', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({ ok: false, usdToLydRate: 9 }),
    );
    await expect(fetchUsdToLydRate()).rejects.toThrow('commerce_settings_unavailable');
  });
});
