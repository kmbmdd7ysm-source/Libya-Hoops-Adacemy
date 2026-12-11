import { afterEach, expect, it, vi } from 'vitest';
import storefront from '../api/storefront';
import { buildInquiry } from '../api/formspree';
import { mergeCart, mergeCartSnapshots } from '../src/services/sync/protocol';
import { enabledPrograms } from '../src/data/programs';
import { onlineTraining } from '../src/data/onlineTraining';

const origin = 'https://academy.example';
const session = 'lha_' + 'A'.repeat(43);
const request = (action, body, cookie = '') => ({
  method: 'POST',
  headers: { origin, host: 'academy.example', 'content-type': 'application/json', cookie },
  query: { action },
  body,
});
async function submit(action, body, cookie = '') {
  const res = {
    code: 0,
    setHeader() {},
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  await storefront(request(action, body, cookie), res);
  return res;
}
const event = {
  id: 'LHA-EV-000054',
  fullName: 'Test Player',
  email: '  Player@Example.invalid ',
  locale: 'ar',
  accountScope: 'guest',
};
const reg = {
  status: 'PENDING',
  registrationPublicId: 'LHA-EVR-0000054',
  orderPublicId: 'LH-ORD-0000054',
  price: 75,
  currencyCode: 'USD',
};
const receipt = {
  publicId: reg.orderPublicId,
  status: 'CONFIRMED',
  fulfillmentStatus: 'UNFULFILLED',
  paymentStatus: 'UNPAID',
  orderDate: '2026-12-11T05:00:00Z',
  currencyCode: 'USD',
  total: '18.50',
  subtotal: '18.50',
  shippingTotal: '0',
  lines: [{ description: 'Registration', quantity: 1, unitPrice: '18.50', lineTotal: '18.50' }],
};
afterEach(() => vi.unstubAllGlobals());

it('prices an existing pending registration from its original verified order', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(Response.json(reg))
    .mockResolvedValueOnce(Response.json(receipt));
  vi.stubGlobal('fetch', f);
  const r = await submit('event', event);
  expect(r.code).toBe(200);
  expect(r.body).toEqual({ ok: true, ...reg, price: '18.50' });
  expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({
    fullName: 'Test Player',
    email: 'player@example.invalid',
    locale: 'ar',
  });
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({
    orderNumber: reg.orderPublicId,
    email: 'player@example.invalid',
  });
});
it.each([
  ['partial payment', { paymentStatus: 'PARTIALLY_PAID' }],
  ['fully paid', { paymentStatus: 'PAID' }],
  ['refunded', { paymentStatus: 'REFUNDED' }],
  ['cancelled', { status: 'CANCELLED' }],
  ['other order', { publicId: 'LH-ORD-0009999' }],
  ['other currency', { currencyCode: 'LYD' }],
  ['shipping', { shippingTotal: 5 }],
  ['multiple seats', { lines: [{ ...receipt.lines[0], quantity: 2 }] }],
  ['invalid amount', { total: '  ' }],
])('keeps a pending %s receipt out of checkout', async (_name, changes) => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(reg))
      .mockResolvedValueOnce(Response.json({ ...receipt, ...changes })),
  );
  expect((await submit('event', event)).code).toBe(502);
});
it.each([
  ['pending without order', { ...reg, orderPublicId: null }, 502],
  ['waitlist without order', { ...reg, status: 'WAITLISTED', orderPublicId: null }, 200],
  ['waitlist with order', { ...reg, status: 'WAITLISTED' }, 502],
  ['free', { ...reg, status: 'CONFIRMED', price: '0' }, 200],
])('treats registration %s according to its central state', async (_name, result, status) => {
  const f = vi.fn().mockResolvedValueOnce(Response.json(result));
  vi.stubGlobal('fetch', f);
  expect((await submit('event', event)).code).toBe(status);
  expect(f).toHaveBeenCalledTimes(1);
});
const line = {
  id: 'ev54',
  type: 'event',
  registrationId: reg.registrationPublicId,
  quantity: 1,
  fulfillmentType: 'event_registration',
};
it.each(['event', 'payment'])(
  '%s checks a switched, ended or newly signed-in session before sending',
  async (action) => {
    const body = action === 'event' ? event : { items: [line] };
    const f = vi.fn().mockResolvedValueOnce(Response.json({ id: 'new-account' }));
    vi.stubGlobal('fetch', f);
    const cookie = '__Host-lha-session=' + session;
    expect((await submit(action, { ...body, accountScope: 'old-account' }, cookie)).code).toBe(409);
    expect((await submit(action, { ...body, accountScope: 'old-account' })).code).toBe(409);
    expect((await submit(action, { ...body, accountScope: 'guest' }, cookie)).code).toBe(409);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toMatch(/\/session$/);
  },
);
it('forwards only the registration identifiers and a single place to the payment route', async () => {
  const f = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 503 }));
  vi.stubGlobal('fetch', f);
  const r = await submit('payment', {
    accountScope: 'guest',
    customer: { email: 'fixture@example.invalid' },
    items: [{ ...line, price: 100, participantName: 'Private' }],
  });
  expect(r.code).toBe(503);
  expect(JSON.parse(f.mock.calls[0][1].body).items).toEqual([
    { ...line, eventPublicId: 'LHA-EVENT-EV54' },
  ]);
});
it.each([[{ ...line, registrationId: null }], [{ ...line, quantity: 2 }], [line, line]])(
  'blocks payment preparation for an invalid or duplicate registration',
  async (...items) => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect((await submit('payment', { items })).code).toBe(400);
    expect(f).not.toHaveBeenCalled();
  },
);
it('keeps one seat per registration across account or device merges, including historic line keys', () => {
  const old = { ...line, key: 'old', price: 75, quantity: 2 },
    current = { ...line, key: 'new', price: 18.5 };
  const second = { ...old, key: 'other', registrationId: 'LHA-EVR-0000055' };
  for (const items of [
    mergeCartSnapshots([current], [old, second]),
    mergeCart([current], [old, second], new Map()).items,
  ]) {
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      registrationId: line.registrationId,
      quantity: 1,
      price: 18.5,
    });
    expect(items[1]).toMatchObject({ registrationId: second.registrationId, quantity: 1 });
  }
});
it('derives the 22 displayed program references from the catalog and preserves legacy inquiry text', () => {
  const input = {
    email: 'buyer@example.invalid',
    fullName: 'Fixture',
    message: 'Program question',
    inquiryType: 'program',
  };
  const refs = [
    ...enabledPrograms().map((p) => [p.slug, 'LHA-PROGRAM-' + p.id.toUpperCase()]),
    ...onlineTraining
      .filter((p) => p.available !== false)
      .map((p) => ['online/' + p.slug, 'LHA-ONLINE-' + p.id.toUpperCase()]),
  ];
  expect(refs.length).toBeGreaterThan(0);
  for (const [slug, ref] of refs)
    expect(
      buildInquiry({ ...input, program: slug, programPublicId: 'ignored' }).metadata,
    ).toMatchObject({ program: slug, programPublicId: ref });
  expect(buildInquiry({ ...input, program: 'Earlier program name' }).metadata).not.toHaveProperty(
    'programPublicId',
  );
  expect(
    buildInquiry({ ...input, inquiryType: 'general', program: refs[0][0] }).metadata,
  ).not.toHaveProperty('programPublicId');
});
