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
  it.each([
    [undefined, []],
    ['http://test.invalid,broken,https://test.invalid/pay', []],
    [' https://test.invalid ', ['digital_wallet']],
  ])('offers a central wallet only with an approved secure origin %j', async (origin, methods) => {
    vi.stubEnv('CENTER_VISION_WALLET_ORIGINS', origin);
    try {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        Response.json({ ...valid, paymentMethods: ['digital_wallet', 'digital_wallet'] }),
      );
      const res = response();
      await handler({ method: 'GET', query: { view: 'payment-methods' } }, res);
      expect(res.statusCode).toBe(200);
      expect(res.body.methods).toEqual(methods);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('only reads settings from the central service and exposes the validated rate', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ ...valid, contractVersion: 1 }));
    const res = response();
    await handler({ method: 'GET' }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, usdToLydRate: 9 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toMatch(/\/v1\/public\/store\/lha\/commerce-settings$/);
  });
  it.each([
    { usdToLydRate: 0 },
    { contractVersion: 2 },
    { contractVersion: '1' },
    { shippingLyd: 0 },
    { shippingCountry: 'US' },
    { shippingLyd: 21 },
    { freeShippingThresholdUsd: 69.99 },
    { currency: 'LYD' },
  ])('rejects a mismatched central policy: %j', async (patch) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ ...valid, ...patch }));
    const res = response();
    await handler({ method: 'GET' }, res);
    expect(res.statusCode).toBe(503);
    expect(res.body.ok).toBe(false);
  });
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

it('projects only reviewed public fields for managed training and refuses incomplete or malformed publications', async () => {
  const publication = {
    nameAr: 'تدريب',
    nameEn: 'Training',
    eligibility: 'Adults',
    durationDays: 30,
    revision: 2,
  };
  const offer = {
    publicId: 'LHA-ONLINE-OT9000000000001',
    currency: 'USD',
    price: 10,
    tiers: { standard: 10 },
  };
  const fetch = vi.spyOn(globalThis, 'fetch');
  const read = async (fields) => {
    fetch.mockResolvedValueOnce(Response.json({ offers: [{ ...offer, publication: fields }] }));
    const res = response();
    await handler({ method: 'GET', query: { view: 'training-offers' } }, res);
    return res;
  };
  expect(
    (await read({ ...publication, materialEn: 'private', contentReference: 'internal' })).body,
  ).toEqual({ offers: [{ ...offer, publication }] });
  const options = [{ period: 'option-d', durationDays: 87, price: 18 }];
  const extended = { ...offer, tiers: { standard: 10, 'option-d': 18 } };
  const project = async (price) => {
    fetch.mockResolvedValueOnce(
      Response.json({
        offers: [
          {
            ...extended,
            publication: {
              ...publication,
              options: [{ ...options[0], price, materialEn: 'private' }],
            },
          },
        ],
      }),
    );
    const res = response();
    await handler({ method: 'GET', query: { view: 'training-offers' } }, res);
    return res;
  };
  expect((await project(18)).body).toEqual({
    offers: [{ ...extended, publication: { ...publication, options } }],
  });
  expect((await project(19)).statusCode).toBe(503);
  for (const patch of [
    undefined,
    { nameAr: 'bad' },
    { nameEn: '<bad>' },
    { nameEn: '22' },
    { eligibility: '' },
    { durationDays: 0 },
    { durationDays: 3651 },
    { durationDays: 1.2 },
    { revision: 0 },
    { revision: '1' },
  ]) {
    expect((await read(patch && { ...publication, ...patch })).statusCode).toBe(503);
  }
});
