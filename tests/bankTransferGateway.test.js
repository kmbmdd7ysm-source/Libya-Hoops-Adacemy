import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import storefront from '../api/storefront.js';
import settings from '../api/commerce-settings.js';
import { publicOrderReceipt } from '../server/order-receipt.js';
import { lookupGuestOrder } from '../src/services/orders.js';
import { checkoutTerms } from '../src/utils/checkoutTerms.js';
import { bankTransferEnabled, isPaymentsConfigured } from '../src/utils/payments.js';
import { trackCommerceSetting } from '../src/services/commerceSettings.js';

const orderNumber = 'LH-ORD-0000724';
const token = 'b'.repeat(43);
const session = '__Host-lha-session=lha_' + 's'.repeat(43);
const phone = '1234567';
const email = 'test@example.invalid';
const guest = { accountScope: 'guest', orderNumber };
const proof = { ...guest, bankReference: 'TEST-123', amountLyd: '380.000' };
const training = {
  type: 'training',
  fulfillmentType: 'digital_training',
  productId: 'ot12',
  purchaseOption: 'one-month',
  quantity: 1,
  unitPrice: 15,
};
const gear = { type: 'product', sku: 'test-socks', quantity: 2 };
const shippingAddress = {
  firstName: 'Test',
  lastName: 'Buyer',
  city: 'Tripoli',
  line1: 'Test',
  country: 'LY',
};
const payment = {
  idempotencyKey: 'd4633597-de52-4f94-858d-d01b133a53ca',
  accountScope: 'guest',
  fullName: 'Test Buyer',
  phone,
  email,
  locale: 'ar',
  checkoutTerms: checkoutTerms(true, 'ar'),
  shippingAddress,
  currencyCode: 'USD',
  items: [training, gear],
  expectedSubtotal: 40,
  shippingTotal: 2.22,
  expectedCashTotalLyd: '380',
};
const instructions = {
  bankName: 'TEST BANK',
  beneficiary: 'TEST ONLY',
  accountNumber: 'TEST-ACCOUNT',
};
const result = {
  orderNumber,
  reference: orderNumber,
  currency: 'LYD',
  amountLyd: '380',
  status: 'pending',
  expiresAt: new Date(Date.now() + 86400000).toISOString(),
  instructions,
  token,
};
const upstream = vi.fn();
beforeEach(() => {
  vi.stubEnv('CENTER_VISION_API_BASE_URL', 'https://center.example.invalid');
  vi.stubGlobal('fetch', upstream.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function response() {
  return {
    headers: {},
    status(code) {
      this.code = code;
      return this;
    },
    setHeader(key, value) {
      this.headers[key] = value;
    },
    json(body) {
      this.body = body;
    },
  };
}
async function send(operation, body, cookie = '') {
  const res = response();
  await storefront(
    {
      method: 'POST',
      headers: {
        host: 'shop.example.invalid',
        origin: 'https://shop.example.invalid',
        'content-type': 'application/json',
        cookie,
      },
      query: { action: 'transfer-' + operation },
      body,
    },
    res,
  );
  expect(res.headers['Cache-Control']).toBe('no-store');
  expect(JSON.stringify(res.body)).not.toContain(token);
  return res;
}
async function open() {
  upstream.mockResolvedValueOnce(Response.json(result));
  const res = await send('start', payment);
  expect(res.code).toBe(200);
  return res.headers['Set-Cookie'].split(';')[0];
}

it('only grants the current Libyan transfer capability and does not enable hosted payments', async () => {
  upstream.mockResolvedValueOnce(
    Response.json({
      shippingCountry: 'LY',
      currency: 'USD',
      shippingLyd: 20,
      freeShippingThresholdUsd: 70,
      usdToLydRate: 9,
      paymentMethods: ['bank_transfer', 'bank_transfer', 'transfer'],
      instructions,
    }),
  );
  const res = response();
  await settings({ method: 'GET', query: { view: 'payment-methods' } }, res);
  expect(res.body).toEqual({ methods: ['bank_transfer'] });
  expect(bankTransferEnabled(res.body, 'LY')).toBe(true);
  expect(isPaymentsConfigured(res.body.methods)).toBe(false);
  expect(bankTransferEnabled(res.body, 'TN')).toBe(false);
  expect(bankTransferEnabled(null, 'LY')).toBe(false);
  expect(bankTransferEnabled({ methods: 'bank_transfer' }, 'LY')).toBe(false);
  expect(bankTransferEnabled({ methods: [] }, 'LY')).toBe(false);
  trackCommerceSetting(res.body, 0);
  expect(bankTransferEnabled(res.body, 'LY')).toBe(false);
});

it('forwards a mixed reservation using the cash line contract and returns only customer instructions', async () => {
  upstream.mockResolvedValueOnce(
    Response.json(
      { ...result, staff: 'private', instructions: { ...instructions, swiftInternal: 'private' } },
      { status: 201 },
    ),
  );
  const res = await send('start', payment);
  const [url, options] = upstream.mock.calls[0];
  expect(url).toBe('https://center.example.invalid/v1/public/store/lha/transfer/start');
  expect(options).toMatchObject({ method: 'POST', redirect: 'error' });
  expect(options.headers.authorization).toBeUndefined();
  expect(JSON.parse(options.body)).toEqual({
    idempotencyKey: payment.idempotencyKey,
    checkoutTerms: payment.checkoutTerms,
    locale: 'ar',
    email,
    fullName: payment.fullName,
    phone,
    shippingAddress,
    currencyCode: 'USD',
    expectedSubtotal: '40',
    shippingTotal: '2.22',
    expectedCashTotalLyd: '380',
    lines: [
      { sku: 'TEST-SOCKS', quantity: 2 },
      {
        programPublicId: 'LHA-ONLINE-OT12',
        sku: 'LHA-ONLINE-OT12:ONE-MONTH',
        period: 'one-month',
        quantity: 1,
        expectedUnitPrice: '15',
      },
    ],
  });
  expect(res.code).toBe(200);
  expect(res.headers['Set-Cookie']).toMatch(
    /^__Host-lha-transfer-[0-9a-f]+-LH-ORD-0000724=b{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800$/,
  );
  const expected = { ok: true, ...result };
  delete expected.token;
  expect(res.body).toStrictEqual(expected);
  expect(res.body).not.toHaveProperty('token');
});

it.each([
  { accountScope: '' },
  { accountScope: undefined },
  { method: 'cash_on_delivery' },
  { token },
  { idempotencyKey: 'd4633597-de52-1f94-858d-d01b133a53ca' },
  { checkoutTerms: undefined },
  { currencyCode: 'LYD' },
  { email: 'broken' },
  { fullName: ' ' },
  { phone: '1\n2' },
  { phone: 15 },
  { shippingAddress: { ...shippingAddress, country: 'TN' } },
  { shippingAddress: { ...shippingAddress, countryCode: 'GB' } },
  { shippingAddress: { country: 'LY' } },
  { expectedCashTotalLyd: '0' },
  { expectedCashTotalLyd: '0.000' },
  { expectedCashTotalLyd: '380.0001' },
  { expectedCashTotalLyd: 380 },
  { expectedSubtotal: '0' },
  { shippingTotal: '-5' },
  { items: [training] },
  { items: [training, training] },
  { items: [{ ...gear, type: 'event' }] },
  { items: [{ ...gear, quantity: 98 }, gear] },
  { items: [{ ...gear, sku: 'LHA-ONLINE-OT12:ONE-MONTH' }] },
])('refuses malformed or out-of-policy transfer input %j', async (patch) => {
  expect((await send('start', { ...payment, ...patch })).code).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});

it('binds account and guest payments to distinct cookies and checks the current bearer owner', async () => {
  const owner = {
    ...payment,
    accountScope: 'customer-one',
    items: [training],
    shippingTotal: 0,
    expectedSubtotal: 15,
    expectedCashTotalLyd: '135',
    phone: '',
  };
  expect((await send('start', owner)).code).toBe(409);
  expect((await send('start', payment, session)).code).toBe(409);
  upstream.mockResolvedValueOnce(
    Response.json({ id: owner.accountScope, email: 'other@example.invalid' }),
  );
  expect((await send('start', owner, session)).code).toBe(409);
  upstream
    .mockResolvedValueOnce(Response.json({ id: owner.accountScope, email }))
    .mockResolvedValueOnce(Response.json({ ...result, amountLyd: '135' }));
  const accepted = await send('start', owner, session);
  expect(accepted.code).toBe(200);
  const cookie = accepted.headers['Set-Cookie'].split(';')[0];
  expect((await send('status', guest, cookie)).code).toBe(400);
  expect(
    (await send('status', { ...guest, accountScope: 'customer-two' }, session + '; ' + cookie))
      .code,
  ).toBe(400);
  upstream
    .mockResolvedValueOnce(Response.json({ id: owner.accountScope, email }))
    .mockResolvedValueOnce(Response.json({ ...result, status: 'paid', amountLyd: '135' }));
  const res = await send(
    'status',
    { ...guest, accountScope: owner.accountScope },
    session + '; ' + cookie,
  );
  expect(res.body).toMatchObject({ ok: true, status: 'paid' });
  for (const [url, options] of upstream.mock.calls) {
    expect(options.headers.authorization).toBe('Bearer lha_' + 's'.repeat(43));
    expect(url).not.toContain(token);
  }
});

it('accepts a bank reference only with the corresponding HttpOnly proof and strips unrelated fields', async () => {
  const cookie = await open();
  for (const [body, credentials] of [
    [proof, ''],
    [{ ...proof, orderNumber: 'LH-ORD-0000725' }, cookie],
    [{ ...proof, orderNumber: 'bad' }, cookie],
    [{ ...proof, token }, cookie],
    [{ ...proof, bankReference: 'A-12' }, cookie],
    [{ ...proof, bankReference: '-123456' }, cookie],
    [{ ...proof, bankReference: '1'.repeat(65) }, cookie],
    [{ ...proof, bankReference: '123_4567' }, cookie],
    [{ ...proof, amountLyd: '380e0' }, cookie],
    [{ ...proof, amountLyd: '380.0005' }, cookie],
  ])
    expect((await send('proof', body, credentials)).code).toBe(400);
  expect(upstream).toHaveBeenCalledTimes(1);
  upstream.mockResolvedValueOnce(Response.json({ ...result, status: 'review' }));
  const res = await send('proof', { ...proof, paid: true, notes: 'ignored' }, cookie);
  expect(res.body).toMatchObject({ ok: true, status: 'review', orderNumber });
  expect(res.body).not.toHaveProperty('instructions');
  const [url, options] = upstream.mock.calls[1];
  expect(url).toBe('https://center.example.invalid/v1/public/store/lha/transfer/proof');
  expect(JSON.parse(options.body)).toEqual({
    orderNumber,
    token,
    bankReference: proof.bankReference,
    amountLyd: proof.amountLyd,
  });
  upstream.mockResolvedValueOnce(Response.json({ ...result, status: 'cancelled' }));
  expect((await send('cancel', guest, cookie)).body.status).toBe('cancelled');
  expect(JSON.parse(upstream.mock.calls[2][1].body)).toEqual({ orderNumber, token });
  expect(upstream.mock.calls[2][0]).toMatch(/transfer\/cancel$/);
});

it('never forwards malformed, mismatched, provisional or failed upstream responses', async () => {
  const cookie = await open();
  for (const patch of [
    { ok: false },
    { token: 'wrong' },
    { token: 'c'.repeat(43) },
    { token: null },
    { status: 'success' },
    { currency: 'USD' },
    { instructions: null },
    { instructions: { ...instructions, bankName: '\n' } },
    { instructions: { ...instructions, bankName: token } },
    { reference: 'wrong' },
    { orderNumber: 'LH-ORD-0000725', reference: 'LH-ORD-0000725' },
    { amountLyd: 'NaN' },
    { expiresAt: 'bad' },
    { expiresAt: '2026-02-31T00:00:00Z' },
    { expiresAt: '2026-68-34T00:00:00Z' },
  ]) {
    upstream.mockResolvedValueOnce(Response.json({ ...result, ...patch }));
    expect(await send('status', guest, cookie)).toMatchObject({ code: 502, body: { ok: false } });
  }
  upstream
    .mockResolvedValueOnce(Response.json({ ...result, amountLyd: '381' }))
    .mockResolvedValueOnce(Response.json({ ...result, status: 'paid' }, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ token }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ token }, { status: 500 }));
  expect((await send('start', payment)).code).toBe(502);
  expect((await send('proof', proof, cookie)).code).toBe(502);
  expect((await send('proof', proof, cookie)).code).toBe(409);
  expect((await send('cancel', guest, cookie)).code).toBe(503);
});

it('reconciles collected transfer receipts in LYD, preserves USD and hides staff fields', async () => {
  const row = {
    publicId: orderNumber,
    status: 'CONFIRMED',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'UNFULFILLED',
    currencyCode: 'USD',
    subtotal: '40',
    shippingTotal: '2.22',
    total: '42.22',
    orderDate: '2026-05-03',
    lines: [
      {
        description: 'Test product',
        sku: 'TEST',
        unitPrice: '20',
        quantity: '2',
        lineTotal: '40',
        unitLyd: '180',
      },
    ],
    paymentMethod: 'bank_transfer',
    bankTransferTotalLyd: '380',
    shippingLyd: '20',
    token,
    instructions,
  };
  const order = publicOrderReceipt(row);
  expect(order).toMatchObject({ bankTransferTotalLyd: '380', paymentMethod: 'bank_transfer' });
  expect(order).not.toHaveProperty('instructions');
  expect(order).not.toHaveProperty('token');
  for (const patch of [
    { bankTransferTotalLyd: undefined },
    { cashTotalLyd: '380' },
    { bankTransferTotalLyd: '381' },
    { paymentMethod: 'cash_on_delivery' },
    { shippingLyd: '-20' },
  ])
    expect(publicOrderReceipt({ ...row, ...patch })).toBeNull();
  upstream.mockResolvedValueOnce(Response.json({ order }));
  const { order: found } = await lookupGuestOrder(orderNumber, email);
  expect(found).toMatchObject({
    paymentMethod: 'bank_transfer',
    displayCurrency: 'LYD',
    displayTotal: 380,
    displayShippingTotal: 20,
    displaySubtotal: 360,
    total: 42.22,
    currency: 'USD',
  });
  expect(found.items[0]).toMatchObject({ displayUnitPrice: 180, displayLineTotal: 360 });
});

it('rejects null upstream JSON without issuing verification credentials', async () => {
  upstream.mockResolvedValueOnce(Response.json(null));
  const res = await send('start', payment);
  expect(res.code).toBe(502);
  expect(res.headers['Set-Cookie']).toBeUndefined();
});
