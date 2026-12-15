import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { normalizeEventLines } from '../src/utils/eventRegistration.js';
import storefront from '../api/storefront.js';
import { canSubmitCodCart, isPhysicalCodLine } from '../src/utils/commerceGuard.js';
import { createCheckoutSession, isPaymentsConfigured } from '../src/utils/payments.js';
import { createEventRegistration } from '../src/services/eventRegistrations.js';
import { useTrainingOffers, withTrainingOffer } from '../src/services/trainingOffers.js';
import { eventReceipt } from '../server/event-registration.js';

const email = 'customer@example.invalid';
const training = { id: 'ot12', type: 'training', quantity: 1, fulfillmentType: 'digital_training' };
const product = { id: 'p1', sku: 'LHA-SOCK-PERF-WH-SM', type: 'product', quantity: 80 };
const alias = { ...product, sku: 'lha-sock-perf-wh-s/m', quantity: 20 };
const seat = {
  registrationPublicId: 'LHA-EVR-0000001',
  orderPublicId: 'LH-ORD-0000001',
  status: 'PENDING',
  price: '18.50',
  currencyCode: 'USD',
};
const input = { email, customerName: 'Test Runner' };
const transport = vi.fn();
beforeEach(() => {
  transport.mockReset().mockImplementation(async () => new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', transport);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function payment(body, action = 'payment', cookie = '') {
  const res = {
    setHeader() {},
    status(status) {
      this.code = status;
      return this;
    },
    json(data) {
      this.data = data;
    },
  };
  await storefront(
    {
      method: 'POST',
      body,
      headers: {
        cookie,
        host: 'store.example',
        origin: 'https://store.example',
        'content-type': 'application/json',
      },
      query: { action },
    },
    res,
  );
  return res;
}

it.each([true, [1], '1e1', '1.0', ' 1', '0x1'])(
  'rejects a quantity the COD route would refuse %j',
  (quantity) => {
    expect(isPhysicalCodLine({ ...product, quantity })).toBe(false);
  },
);
it('counts split legacy SOCK lines under the central SKU before allowing COD', () => {
  expect(canSubmitCodCart([product, alias], 'LY')).toBe(false);
  expect(canSubmitCodCart([product, { ...alias, quantity: '19' }], 'LY')).toBe(true);
  expect(canSubmitCodCart([product, { ...product, quantity: 20 }], 'LY')).toBe(false);
  expect(canSubmitCodCart([product, { ...product, sku: 'LHA-TEE' }], 'LY')).toBe(true);
});
it('rejects unknown fulfillment types and event registrations on physical COD lines', () => {
  expect(isPhysicalCodLine({ ...product, fulfillmentType: 'unrecognized' })).toBe(false);
  expect(isPhysicalCodLine({ ...product, registrationId: seat.registrationPublicId })).toBe(false);
});

it.each([
  { items: [training, { ...training, purchaseOption: 'six-months' }] },
  { items: [training, { ...training, id: ' OT12 ' }] },
  { items: [product, alias] },
  { items: [{ ...product, sku: ['LHA-TEE'] }] },
  { items: [{ ...training, fulfillmentType: 'physical' }] },
  { items: [{ ...product, fulfillmentType: 'digital_training' }] },
  { items: [training], idempotencyKey: '   ' },
  { items: [training], customer: { email: 'invalid' } },
])('blocks inconsistent checkout input before opening a merchant session %j', async (body) => {
  expect((await payment(body)).code).toBe(400);
  expect(transport).not.toHaveBeenCalled();
});

it('keeps a valid mixed cart with distinct plans and a legacy alias, using central identifiers only', async () => {
  const response = await payment({
    customer: { email },
    items: [training, { ...training, id: 'ot13' }, alias],
  });
  expect(response.code).toBe(503);
  expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({
    email,
    items: [
      { id: 'ot12', quantity: 1 },
      { id: 'ot13', quantity: 1 },
      { id: 'p1', sku: product.sku, quantity: 20 },
    ],
  });
});

it('does not navigate to a checkout URL received as an array', async () => {
  transport.mockResolvedValueOnce(Response.json({ ok: true, url: ['https://pay.example/start'] }));
  await expect(createCheckoutSession({}, ['libyan_card'])).rejects.toMatchObject({
    code: 'session_failed',
  });
});
it('treats malformed capabilities as unavailable without making a payment call', async () => {
  for (const unavailable of [null, 'libyan_card', { libyan_card: true }]) {
    expect(isPaymentsConfigured(unavailable)).toBe(false);
    await expect(createCheckoutSession({}, unavailable)).rejects.toMatchObject({
      code: 'not_configured',
    });
  }
  expect(transport).not.toHaveBeenCalled();
});
it('requires a fresh session response with an explicit HTTPS URL', async () => {
  transport.mockResolvedValueOnce(Response.json({ ok: true, url: 'https://pay.example/start' }));
  await expect(createCheckoutSession({}, ['libyan_card'])).resolves.toEqual({
    url: 'https://pay.example/start',
  });
  expect(transport.mock.calls[0][1]).toMatchObject({ cache: 'no-store', redirect: 'error' });
});

it.each([
  { status: 'WAITLISTED' },
  { status: 'WAITLISTED', orderPublicId: null, currencyCode: 'invalid' },
  { status: 'CONFIRMED', orderPublicId: 'unverified' },
  { status: 'CONFIRMED', price: '-1' },
  { price: '1.00001' },
  { price: '9007199254740991' },
])('does not let an inconsistent event receipt affect registration %j', async (change) => {
  transport.mockResolvedValueOnce(Response.json({ ok: true, ...seat, ...change }));
  await expect(createEventRegistration('ev01', input)).rejects.toThrow(
    'registration_service_unavailable',
  );
});

it.each([
  { status: 'WAITLISTED', orderPublicId: null, price: null, currencyCode: null },
  { status: 'CONFIRMED', price: '0' },
  { status: 'PENDING' },
])('retains valid central state %j', async (change) => {
  transport.mockResolvedValueOnce(Response.json({ ok: true, ...seat, ...change }));
  await expect(createEventRegistration('ev01', input)).resolves.toMatchObject({
    status: change.status,
    registration_id: seat.registrationPublicId,
  });
});

it('a physical order cannot authorize a pending event with the same amount', async () => {
  transport.mockResolvedValueOnce(
    Response.json({
      publicId: seat.orderPublicId,
      currencyCode: 'USD',
      orderDate: '2026-11-01',
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      fulfillmentStatus: 'UNFULFILLED',
      subtotal: seat.price,
      total: seat.price,
      shippingTotal: 0,
      lines: [
        {
          sku: 'LHA-TEE',
          description: 'Product',
          quantity: 1,
          unitPrice: seat.price,
          lineTotal: seat.price,
        },
      ],
    }),
  );
  expect(await eventReceipt('https://center.example', seat, email)).toBeNull();
});

it('never selects the last of two competing prices for the same training plan', async () => {
  const offer = {
    publicId: 'LHA-ONLINE-OT12',
    price: 10,
    currency: 'USD',
    tiers: { standard: 10 },
  };
  transport.mockResolvedValueOnce(Response.json({ offers: [offer, { ...offer, price: 12 }] }));
  const { result, unmount } = renderHook(useTrainingOffers);
  await waitFor(() => expect(result.current).toBeInstanceOf(Map));
  expect(withTrainingOffer(training, result.current).centralOffer).toBe(false);
  unmount();
});
it('rejects a price that cannot be converted safely into cart cents', () => {
  const offers = new Map([
    ['LHA-ONLINE-OT12', { price: Number.MAX_SAFE_INTEGER, currency: 'USD' }],
  ]);
  expect(withTrainingOffer(training, offers).centralOffer).toBe(false);
});

const recovery = '__Host-lha-action=' + 'x'.repeat(43);
it.each([recovery, recovery + '; __Host-lha-session=lha_' + 'z'.repeat(43)])(
  'holds identity-dependent writes during account recovery %s',
  async (cookie) => {
    expect(
      (await payment({ items: [training], accountScope: 'member' }, 'payment', cookie)).code,
    ).toBe(409);
    expect(
      (await payment({ id: 'ev01', fullName: 'Test Member', email }, 'event', cookie)).code,
    ).toBe(409);
    expect(transport).not.toHaveBeenCalled();
    expect((await payment({ event: 'page_view' }, 'activity', cookie)).code).toBe(503);
    expect(transport.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' });
  },
);
it('preserves older checkout clients that use only a central id', async () => {
  const response = await payment({ items: [{ id: 'ot12', quantity: 1 }] });
  expect(response.code).toBe(503);
  expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({
    items: [{ id: 'ot12', quantity: 1 }],
  });
});
it('does not register on malformed event or contact input', async () => {
  for (const id of [null, 'not-an-event']) {
    await expect(createEventRegistration(id, input)).rejects.toThrow(
      'registration_service_unavailable',
    );
  }
  await expect(createEventRegistration('ev01', { ...input, email: 'bad' })).rejects.toThrow(
    'invalid_registration_email',
  );
  expect(transport).not.toHaveBeenCalled();
});
it('preserves separate participant and customer information after a temporary error', async () => {
  await expect(
    createEventRegistration('ev01', { ...input, participantName: 'Team Member' }),
  ).rejects.toThrow('registration_service_unavailable');
  expect(JSON.parse(transport.mock.calls[0][1].body)).toMatchObject({
    fullName: input.customerName,
    notes: 'Team Member',
  });
});
it('normalizing legacy event lines leaves unrelated cart entries and unknown registrations separate', () => {
  const line = { type: 'event', quantity: 1 };
  expect(normalizeEventLines([product, line, line, training])).toEqual([
    product,
    line,
    line,
    training,
  ]);
});
it('matches a central plan with no duration tiers and leaves unavailable plans untouched', () => {
  const offers = new Map([['LHA-ONLINE-OT12', { price: 40, currency: 'USD' }]]);
  expect(withTrainingOffer(training, offers)).toMatchObject({ price: 40, centralOffer: true });
  const unavailable = { ...training, available: false };
  expect(withTrainingOffer(unavailable, offers)).toBe(unavailable);
});

it.each([
  { sku: product.sku },
  { purchaseOption: 'three-months' },
  { type: false },
  { fulfillmentType: 0 },
])('rejects conflicting metadata on a single event seat %j', async (extra) => {
  const line = {
    id: 'ev01',
    type: 'event',
    registrationId: seat.registrationPublicId,
    quantity: 1,
    ...extra,
  };
  expect((await payment({ items: [line] })).code).toBe(400);
  expect(transport).not.toHaveBeenCalled();
});

it('keeps an explicit guest checkout separate from pending recovery when there is no account session', async () => {
  for (const [action, body] of [
    ['payment', { items: [training] }],
    ['event', { id: 'ev01', fullName: 'Test Member', email }],
  ]) {
    const data = { ...body, accountScope: 'guest' };
    expect((await payment(data, action, recovery)).code).toBe(503);
    expect(transport.mock.lastCall[1].headers).not.toHaveProperty('authorization');
    expect(
      (await payment(data, action, recovery + '; __Host-lha-session=lha_' + 'b'.repeat(43))).code,
    ).toBe(409);
  }
  expect(transport).toHaveBeenCalledTimes(2);
});
