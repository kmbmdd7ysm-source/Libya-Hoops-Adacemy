import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { canSubmitCodCart, isCashTrainingPlan } from '../src/utils/commerceGuard';
import {
  createCheckoutSession,
  hostedPaymentMethod,
  isPaymentsConfigured,
  isTrainingCashConfigured,
  usePaymentSettings,
} from '../src/utils/payments';
import { useTrainingOffers } from '../src/services/trainingOffers';
import commerce from '../api/commerce-settings.js';

const capability = { methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] };
const tiered = {
  publicId: 'LHA-ONLINE-OT12',
  currency: 'USD',
  price: 15,
  tiers: { 'one-month': 15, 'three-months': 40, 'six-months': 65 },
};
const standard = {
  publicId: 'LHA-ONLINE-OT01',
  currency: 'USD',
  price: 20,
  tiers: { standard: 20 },
};
const offers = new Map([tiered, standard].map((offer) => [offer.publicId, offer]));
const plan = {
  type: 'training',
  id: 'ot12',
  price: 40,
  quantity: 1,
  purchaseOption: 'three-months',
  fulfillmentType: 'digital_training',
};
const plain = { ...plan, id: 'ot01', price: 20, purchaseOption: null };
const product = { type: 'product', sku: 'LHA-TEE', quantity: 1 };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function settings(view) {
  const res = {
    setHeader: vi.fn(),
    status: vi.fn().mockReturnThis(),
    json: (data) => data,
  };
  const data = await commerce({ method: 'GET', query: { view } }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  return data;
}

it('publishes only a central LY cash grant on the methods view, never on rate reads', async () => {
  const upstream = {
    currency: 'USD',
    shippingCountry: 'LY',
    usdToLydRate: 9,
    shippingLyd: 20,
    freeShippingThresholdUsd: 70,
    paymentMethods: ['cash_on_delivery', 'ignored'],
    trainingCashCountries: ['LY', 'US'],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(upstream)),
  );
  expect(await settings('payment-methods')).toEqual(capability);
  expect(await settings()).toEqual({ ok: true, usdToLydRate: 9 });
  for (const grant of [undefined, 'LY', ['US']]) {
    upstream.trainingCashCountries = grant;
    expect(await settings('payment-methods')).toEqual({ methods: ['cash_on_delivery'] });
  }
  upstream.trainingCashCountries = ['LY'];
  upstream.paymentMethods = ['libyan_card'];
  expect(await settings('payment-methods')).toEqual({ methods: ['libyan_card'] });
});

it('never treats a legacy, withdrawn, malformed or foreign grant as training cash', async () => {
  expect(isTrainingCashConfigured(capability, 'LY')).toBe(true);
  expect(isTrainingCashConfigured(capability, 'US')).toBe(false);
  for (const value of [
    null,
    { methods: [] },
    { methods: capability.methods },
    { ...capability, trainingCashCountries: 'LY' },
    { ...capability, trainingCashCountries: ['US'] },
  ])
    expect(isTrainingCashConfigured(value, 'LY')).toBe(false);
  expect(isPaymentsConfigured(capability.methods)).toBe(false);
  const transport = vi.fn().mockResolvedValueOnce(Response.json(capability));
  vi.stubGlobal('fetch', transport);
  const { result } = renderHook(usePaymentSettings);
  await waitFor(() => expect(isTrainingCashConfigured(result.current, 'LY')).toBe(true));
  act(() => window.dispatchEvent(new Event('offline')));
  expect(isTrainingCashConfigured(result.current, 'LY')).toBe(false);
  await expect(createCheckoutSession({}, capability.methods)).rejects.toMatchObject({
    code: 'not_configured',
  });
  expect(transport).toHaveBeenCalledTimes(1);
});

it('withdraws a valid cash grant when a refreshed methods response is malformed', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(capability))
      .mockResolvedValueOnce(
        Response.json({ methods: 'cash_on_delivery', trainingCashCountries: ['LY'] }),
      ),
  );
  const { result } = renderHook(usePaymentSettings);
  await waitFor(() => expect(isTrainingCashConfigured(result.current, 'LY')).toBe(true));
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(result.current).toEqual({ methods: [] }));
  expect(isTrainingCashConfigured(result.current, 'LY')).toBe(false);
});

it('does not read offers for unrelated carts or reuse a disabled/ambiguous offer', async () => {
  const transport = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ offers: [tiered] }))
    .mockResolvedValueOnce(Response.json({ offers: [tiered, tiered] }));
  vi.stubGlobal('fetch', transport);
  const hook = renderHook((enabled) => useTrainingOffers(enabled), { initialProps: false });
  expect(transport).not.toHaveBeenCalled();
  hook.rerender(true);
  await waitFor(() => expect(canSubmitCodCart([plan], 'LY', hook.result.current)).toBe(true));
  hook.rerender(false);
  expect(hook.result.current).toBeNull();
  hook.rerender(true);
  expect(canSubmitCodCart([plan], 'LY', hook.result.current)).toBe(false);
  await waitFor(() => expect(hook.result.current?.get(tiered.publicId)).toBeNull());
  expect(canSubmitCodCart([plan], 'LY', hook.result.current)).toBe(false);
  expect(transport).toHaveBeenCalledTimes(2);
});

it('accepts exact central standard and tiered offers once per program with eligible gear', () => {
  expect(canSubmitCodCart([plain], 'LY', offers)).toBe(true);
  expect(canSubmitCodCart([plan], 'LY', offers)).toBe(true);
  expect(canSubmitCodCart([product, plan, plain], 'LY', offers)).toBe(true);
  expect(canSubmitCodCart([plan], 'LY')).toBe(false);
  expect(canSubmitCodCart([plan], 'TN', offers)).toBe(false);
  expect(
    canSubmitCodCart([plan, { ...plan, purchaseOption: 'one-month', price: 15 }], 'LY', offers),
  ).toBe(false);
  expect(canSubmitCodCart([plan, { ...product, type: 'event' }], 'LY', offers)).toBe(false);
  expect(canSubmitCodCart([plan, { ...product, quantity: 99 }, product], 'LY', offers)).toBe(false);
  expect(canSubmitCodCart([plan, ...Array(25).fill(product)], 'LY', offers)).toBe(false);
  expect(canSubmitCodCart([{ ...plain, purchaseOption: 'standard' }], 'LY', offers)).toBe(false);
  expect(
    canSubmitCodCart([plain], 'LY', new Map([[standard.publicId, { ...standard, tiers: {} }]])),
  ).toBe(false);
});

it.each([
  { quantity: 2 },
  { quantity: '1' },
  { sku: 'TEE' },
  { type: 'event' },
  { registrationId: 'LHA-EVR-0000001' },
  { eventPublicId: 'LHA-EVENT-EV01' },
  { fulfillmentType: 'physical' },
  { fulfillment_type: 'event_registration' },
  { id: 'ot06' },
  { id: 'OT12' },
  { id: 'ot999' },
  { purchaseOption: null },
  { purchaseOption: 'annual' },
  { purchaseOption: { id: 'three-months' } },
  { price: 39.99 },
  { price: '40' },
  { price: 0 },
  { price: 40.00001 },
])('blocks conflicting, untrusted and stale training fields %j', (patch) => {
  expect(canSubmitCodCart([{ ...plan, ...patch }], 'LY', offers)).toBe(false);
});

it('does not turn reserved training identifiers or registration metadata into physical lines', () => {
  for (const patch of [
    { sku: 'LHA-ONLINE-OT01:STANDARD' },
    { eventPublicId: 'LHA-EVENT-EV01' },
    { purchaseOption: 'monthly' },
    { fulfillmentType: 'physical', fulfillment_type: 'digital_training' },
    { programPublicId: 'LHA-ONLINE-OT01' },
  ])
    expect(canSubmitCodCart([{ ...product, ...patch }], 'LY', offers)).toBe(false);
  expect(canSubmitCodCart([{ ...plan, fulfillmentType: undefined }], 'LY', offers)).toBe(true);
  expect(canSubmitCodCart([plan], 'LY', {})).toBe(false);
});

it('permits actual central durations only, with all catalog tiers quoted in USD', () => {
  const annual = {
    publicId: 'LHA-ONLINE-OT10',
    currency: 'USD',
    price: 30,
    tiers: { monthly: 30, annual: 280 },
  };
  const catalog = new Map([[annual.publicId, annual]]);
  expect(isCashTrainingPlan('ot10', 'annual', 280, catalog)).toBe(true);
  expect(isCashTrainingPlan('ot10', 'monthly', 30, catalog)).toBe(true);
  expect(isCashTrainingPlan('ot10', 'one-month', 30, catalog)).toBe(false);
  expect(isCashTrainingPlan('ot10', null, 30, catalog)).toBe(false);
  annual.currency = 'LYD';
  expect(isCashTrainingPlan('ot10', 'annual', 280, catalog)).toBe(false);
  annual.currency = 'USD';
  delete annual.tiers.monthly;
  expect(isCashTrainingPlan('ot10', 'annual', 280, catalog)).toBe(false);
});

it('preserves all central prices but never authorizes a duration outside the program window', async () => {
  const short = { ...tiered, availablePeriods: ['one-month'] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ offers: [{ ...short, capacity: 5 }] })),
  );
  const published = await settings('training-offers');
  expect(published).toEqual({ offers: [short] });
  const catalog = new Map([[short.publicId, published.offers[0]]]);
  expect(isCashTrainingPlan('ot12', 'one-month', 15, catalog)).toBe(true);
  expect(isCashTrainingPlan('ot12', 'six-months', 65, catalog)).toBe(false);
  expect(canSubmitCodCart([plan], 'LY', catalog)).toBe(false);
  expect(canSubmitCodCart([product, plan], 'LY', catalog)).toBe(false);
  const missingTier = new Map([[standard.publicId, { ...standard, tiers: undefined }]]);
  expect(isCashTrainingPlan('ot01', null, 20, missingTier)).toBe(false);
  const standardOnly = { ...standard, availablePeriods: ['standard'] };
  expect(canSubmitCodCart([plain], 'LY', new Map([[standard.publicId, standardOnly]]))).toBe(true);
  expect(
    canSubmitCodCart(
      [plain],
      'LY',
      new Map([[standard.publicId, { ...standardOnly, tiers: undefined }]]),
    ),
  ).toBe(false);
});

it.each(
  [null, 'three-months', [], ['annual'], ['three-months', 'three-months'], [{}]].map(
    (availablePeriods) => ({ availablePeriods }),
  ),
)(
  'rejects an invalid central duration restriction $availablePeriods',
  async ({ availablePeriods }) => {
    const offer = { ...tiered, availablePeriods };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ offers: [offer] })),
    );
    const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: (data) => data };
    const response = await commerce({ method: 'GET', query: { view: 'training-offers' } }, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(response).toEqual({ ok: false, error: 'commerce_settings_unavailable' });
    expect(
      isCashTrainingPlan('ot12', 'three-months', 40, new Map([[tiered.publicId, offer]])),
    ).toBe(false);
  },
);

it('selects a supported USD hosted method independently from cash and retains its reference', async () => {
  const domestic = ['cash_on_delivery', 'libyan_card'];
  const both = [...domestic, 'international_card'];
  expect(hostedPaymentMethod(capability.methods, 'LY', 'USD')).toBeNull();
  expect(hostedPaymentMethod(both, '', 'USD')).toBeNull();
  expect(hostedPaymentMethod(both, 'ZZ', 'USD')).toBeNull();
  expect(hostedPaymentMethod(both, 'ly', 'USD')).toBeNull();
  expect(hostedPaymentMethod(both, 'LY', 'LYD')).toBeNull();
  expect(hostedPaymentMethod(domestic, 'TN', 'USD')).toBeNull();
  expect(hostedPaymentMethod(both, 'LY', 'USD')).toBe('libyan_card');
  expect(hostedPaymentMethod(both, 'TN', 'USD')).toBe('international_card');
  expect(hostedPaymentMethod(['international_card'], 'LY', 'USD')).toBe('international_card');
  const result = { url: 'https://checkout.example.test/start', sessionId: 'LH-ORD-0000199' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ok: true, ...result })));
  await expect(createCheckoutSession({ method: 'libyan_card' }, domestic)).resolves.toEqual(result);
});
