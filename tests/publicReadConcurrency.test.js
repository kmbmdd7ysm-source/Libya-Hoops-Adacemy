import { afterEach, expect, it, vi } from 'vitest';
import settings from '../api/commerce-settings';
import stock from '../api/center-vision-inventory';

const policy = {
  currency: 'USD',
  shippingCountry: 'LY',
  shippingLyd: 20,
  freeShippingThresholdUsd: 70,
  usdToLydRate: 9,
  paymentMethods: ['cash_on_delivery', 'other'],
  internal: 'private',
};
const offer = { publicId: 'LHA-ONLINE-OT01', currency: 'USD', price: 12, tiers: { standard: 12 } };
const catalog = { offers: [offer] };
const inventory = { authority: 'center-vision', variants: [{ sku: 'kit', available: 3 }] };
afterEach(() => vi.unstubAllGlobals());
async function read(api, view, method = 'GET') {
  const headers = {};
  const res = {
    setHeader(k, v) {
      headers[k] = v;
    },
    status(n) {
      this.code = n;
      return this;
    },
    json(value) {
      return { body: JSON.parse(JSON.stringify(value)), headers, code: this.code };
    },
  };
  return api({ method, query: { view }, headers: { cookie: 'local=fixture' } }, res);
}
const repeat = (n, fn) => Promise.all(Array.from({ length: n }, fn));
it('uses three public reads for simultaneous settings, payment, training and inventory views', async () => {
  const fetch = vi.fn(async (url) =>
    Response.json(
      url.endsWith('commerce-settings')
        ? policy
        : url.endsWith('training-offers')
          ? { offers: [{ ...offer, internal: 'no' }] }
          : { ...inventory, internal: 'no' },
    ),
  );
  vi.stubGlobal('fetch', fetch);
  const cases = [
    [settings, undefined, { ok: true, usdToLydRate: 9 }],
    [settings, 'payment-methods', { methods: ['cash_on_delivery'] }],
    [settings, 'training-offers', catalog],
    [stock, undefined, { ok: true, ...inventory }],
  ];
  await Promise.all(
    cases.map(async ([api, view, expected]) => {
      const results = await repeat(64, () => read(api, view));
      for (const r of results) {
        expect(r.code).toBe(200);
        expect(r.body).toEqual(expected);
        expect(r.headers['Cache-Control']).toContain('no-store');
      }
    }),
  );
  expect(fetch).toHaveBeenCalledTimes(3);
  for (const [, options] of fetch.mock.calls) {
    expect(new Headers(options.headers).has('cookie')).toBe(false);
    expect(options.redirect).toBe('error');
  }
});
it.each([
  [settings, undefined, policy],
  [settings, 'training-offers', catalog],
  [stock, undefined, inventory],
])(
  'releases the in-flight read on failure, invalid data and success %#',
  async (api, view, valid) => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json(valid))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    for (const status of [503, api === stock ? 502 : 503, 200, 503]) {
      const results = await repeat(8, () => read(api, view));
      expect(results.map((x) => x.code)).toEqual(Array(8).fill(status));
    }
    expect(fetch).toHaveBeenCalledTimes(4);
  },
);
it('never serves an old price after a completed read and never joins a write', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(policy))
    .mockResolvedValueOnce(Response.json({ ...policy, usdToLydRate: 10 }));
  vi.stubGlobal('fetch', fetch);
  const [first, rejected] = await Promise.all([read(settings), read(settings, undefined, 'POST')]);
  expect(first.body.usdToLydRate).toBe(9);
  expect(rejected.code).toBe(405);
  expect((await read(settings)).body.usdToLydRate).toBe(10);
  expect(fetch).toHaveBeenCalledTimes(2);
});
it('coalesces through slow body delivery and cannot retain failed inventory', async () => {
  let resolve;
  const json = vi.fn(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const fetch = vi.fn().mockResolvedValue({ ok: true, json });
  vi.stubGlobal('fetch', fetch);
  const a = read(stock);
  await vi.waitFor(() => expect(json).toHaveBeenCalledTimes(1));
  const b = read(stock);
  await Promise.resolve();
  resolve(inventory);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await a).body).toEqual((await b).body);
});
