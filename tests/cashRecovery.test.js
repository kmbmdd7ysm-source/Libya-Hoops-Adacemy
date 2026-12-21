import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import gateway from '../api/order-notification.js';
import { hostedPayment } from '../server/hosted-payment.js';
import { checkoutTerms, checkoutTermsVersion } from '../src/utils/checkoutTerms.js';
import {
  cashOrderIdentity,
  checkoutAttempt,
  hasPendingCashAttempt,
  releaseCheckoutClaim,
  saveCheckoutDraft,
  clearCheckoutDraft,
  readCheckoutDraft,
  currentCheckoutDraft,
  prepareCheckoutSignIn,
  readCheckoutCart,
  completeCheckoutAttempt,
  retireInactiveOrder,
} from '../src/services/checkoutSession.js';
import { rememberCashAttempt, readJournal } from '../src/services/cashJournal.js';
import { deductPurchase } from '../src/services/sync/customerSnapshot.js';
import {
  recoverCashAttempt,
  beginCashSubmission,
  watchCashSubmission,
  settleCashAttempt,
  checkoutFailure,
  checkoutPaused,
} from '../src/services/cashRecovery.js';

const form = {
  email: 'buyer@example.invalid',
  firstName: 'Sample',
  lastName: 'Buyer',
  address: 'Private road',
  city: 'Tripoli',
  phone: '000000',
  country: 'LY',
};
const scope = 'guest';
const training = {
  id: 'ot12',
  key: 'training:ot12:three-months',
  purchaseOption: 'three-months',
  quantity: 1,
  price: 40,
  unitPrice: 40,
  type: 'training',
  fulfillmentType: 'digital_training',
};
const gear = { key: 'product:p123:L', type: 'product', sku: 'LHA-GEAR-L', price: 35, quantity: 2 };
const items = [training, gear];
const payload = {
  customer: { email: form.email, phone: form.phone, name: 'Sample Buyer' },
  shipping: { ...form, line1: form.address },
  items,
};
const number = 'LH-ORD-0000237';
const receipt = {
  publicId: number,
  status: 'CONFIRMED',
  paymentStatus: 'UNPAID',
  fulfillmentStatus: 'UNFULFILLED',
  duplicate: true,
  currencyCode: 'USD',
  subtotal: '110',
  shippingTotal: '0',
  total: '110',
};
const attempt = (owner = scope) =>
  checkoutAttempt(payload, owner, null, null, cashOrderIdentity(payload));
const recover = (fields = {}) =>
  recoverCashAttempt({
    scope,
    form,
    locale: 'en',
    blocked: true,
    signal: new AbortController().signal,
    ...fields,
  });
const serve = async (body, action = undefined, cookie = '') => {
  const res = {
    headers: {},
    setHeader(key, value) {
      this.headers[key] = value;
    },
    status(status) {
      this.code = status;
      return this;
    },
    json(data) {
      this.data = data;
    },
  };
  await gateway(
    {
      method: 'POST',
      query: { action },
      headers: {
        cookie,
        'x-lha-order-retry': 'client',
        host: 'shop.example',
        origin: 'https://shop.example',
      },
      body,
    },
    res,
  );
  return Response.json(res.data, { status: res.code, headers: res.headers });
};
const center = vi.fn();
const transport = vi.fn();
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  center.mockReset().mockImplementation(async () => Response.json(receipt));
  transport.mockReset().mockImplementation((path, options) => {
    if (path === '/api/order-notification?action=recover')
      return serve(JSON.parse(options.body), 'recover');
    return center(path, options);
  });
  vi.stubGlobal('fetch', transport);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

it('uses only the read endpoint, original tier and owner after a lost response and plan withdrawal', async () => {
  const pending = await attempt();
  rememberCashAttempt(pending, items, 110, 0);
  expect(hasPendingCashAttempt(scope)).toBe(true);
  const stored = JSON.stringify(localStorage);
  for (const value of [form.email, form.address, form.city, form.firstName])
    expect(stored).not.toContain(value);
  expect(await recover({ blocked: false })).toBeUndefined();
  expect(await recover({ scope: 'member' })).toBeUndefined();
  expect(await recover({ form: { ...form, country: 'TN' } })).toBeUndefined();
  expect(await recover({ form: { ...form, city: 'Benghazi' } })).toBeUndefined();
  expect(await recover({ form: { ...form, email: 'other@example.invalid' } })).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
  const result = await recover();
  expect(result).toMatchObject({ number, attempt: { id: pending.id } });
  expect(center).toHaveBeenCalledTimes(1);
  const [url, options] = center.mock.calls[0];
  expect(url).toMatch(/\/v1\/public\/store\/lha\/cod-recovery$/);
  expect(JSON.parse(options.body)).toMatchObject({
    idempotencyKey: pending.id,
    email: form.email,
    expectedSubtotal: '110',
    shippingTotal: '0',
    lines: [
      { sku: gear.sku, quantity: 2 },
      { programPublicId: 'LHA-ONLINE-OT12', period: 'three-months', expectedUnitPrice: '40' },
    ],
  });
  const request = JSON.parse(transport.mock.calls[0][1].body);
  expect(request).not.toHaveProperty('message');
  expect(request).not.toHaveProperty('orderNumber');
  // An old notification gateway, or a lost query parameter, must never convert recovery to a purchase.
  expect((await serve(request)).status).toBe(400);
  expect((await serve(request, 'invalid')).status).toBe(400);
  expect((await serve({ ...request, orderNumber: number }, 'recover')).status).toBe(400);
  expect(center).toHaveBeenCalledTimes(1);
});

it.each([404, 503, 429])('does not create on a %i from recovery', async (status) => {
  const owner = 'g' + status;
  const pending = await attempt(owner);
  rememberCashAttempt(pending, items, 110, 0);
  transport.mockResolvedValueOnce(new Response(null, { status }));
  expect(await recover({ scope: owner })).toBeUndefined();
  expect(checkoutPaused(owner)).toBe(status !== 404);
  expect(transport).toHaveBeenCalledOnce();
  expect((await attempt(owner)).id).toBe(pending.id);
});

it.each([{ duplicate: false }, { publicId: 'LH-ORD-0000456' }, { subtotal: '12' }])(
  'never treats ambiguous or different receipts as recovered %j',
  async (patch) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const pending = await attempt();
    rememberCashAttempt(pending, items, 110, 0, number);
    center.mockResolvedValueOnce(Response.json({ ...receipt, ...patch }));
    expect(await recover({ blocked: false })).toBeUndefined();
    expect(center).toHaveBeenCalledOnce();
    expect(hasPendingCashAttempt(scope)).toBe(true);
  },
);

it('retires only the recovered inactive order and never deducts it', async () => {
  const pending = await attempt();
  rememberCashAttempt(pending, items, 110, 0);
  center.mockResolvedValueOnce(Response.json({ ...receipt, status: 'CANCELLED' }));
  expect(await recover()).toBeUndefined();
  expect(hasPendingCashAttempt(scope)).toBe(false);
  expect((await attempt()).id).not.toBe(pending.id);
});

it('survives a tab interruption, failing cart persistence and an acknowledgement lost after the debit', async () => {
  const pending = await attempt();
  rememberCashAttempt(pending, items, 110, 0, number);
  const delayed = Promise.withResolvers();
  const settling = settleCashAttempt(pending, items, number, () => delayed.promise);
  sessionStorage.clear();
  expect((await attempt()).id).toBe(pending.id);
  delayed.resolve(false);
  expect(await settling).toBeNull();
  expect(hasPendingCashAttempt(scope)).toBe(true);
  const saved = await recover({ blocked: false });
  expect(saved.attempt.id).toBe(pending.id);
  const orders = new Set();
  let units = 5;
  const remove = vi.fn(async (lines, order) => {
    if (orders.has(order)) return;
    orders.add(order);
    units -= lines.find((line) => line.key === gear.key).quantity;
    throw Error('interrupted after persistence');
  });
  await expect(settleCashAttempt(pending, saved.lines, number, remove)).rejects.toThrow(
    'interrupted',
  );
  expect((await attempt()).id).toBe(pending.id);
  expect(await settleCashAttempt(pending, saved.lines, number, remove)).toBe(true);
  expect(units).toBe(3);
  expect(orders.size).toBe(1);
  expect(hasPendingCashAttempt(scope)).toBe(false);
  expect((await attempt()).id).not.toBe(pending.id);
});

it('mirrors only an opaque scoped attempt when the database is blocked and the first tab closes', async () => {
  vi.stubGlobal('indexedDB', undefined);
  const claim = vi.fn((_name, _options, callback) => callback());
  vi.stubGlobal('navigator', { locks: { request: claim } });
  const first = await attempt();
  sessionStorage.clear();
  const second = await attempt();
  expect(second.id).toBe(first.id);
  expect((await attempt('buyer')).id).not.toBe(first.id);
  expect(claim).toHaveBeenCalled();
  expect(JSON.stringify(localStorage)).not.toContain(form.email);
  expect(await completeCheckoutAttempt(scope, second)).toBe(true);
  sessionStorage.clear();
  expect((await attempt()).id).not.toBe(first.id);
});

it('does not bypass a still-owned fallback lock on timeout', async () => {
  vi.stubGlobal('indexedDB', undefined);
  vi.stubGlobal('navigator', {
    locks: { request: () => Promise.reject(new DOMException('timeout', 'TimeoutError')) },
  });
  await expect(attempt()).rejects.toMatchObject({ name: 'TimeoutError' });
  expect(localStorage.length).toBe(0);
});

it('expires and scopes the recovery journal and handoff', async () => {
  const pending = await attempt();
  vi.useFakeTimers();
  rememberCashAttempt(pending, items, 110, 0);
  expect(readJournal(scope)).toHaveLength(1);
  vi.advanceTimersByTime(1800001);
  expect(await recover()).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
  const key = 'lha-checkout-sign-in';
  sessionStorage.setItem(key, JSON.stringify({ userId: 'member' }));
  releaseCheckoutClaim('other');
  expect(sessionStorage.getItem(key)).not.toBeNull();
  releaseCheckoutClaim('member');
  expect(sessionStorage.getItem(key)).toBeNull();
});

it('distinguishes permanent rejection from ambiguous failure and gates manual retries until the deadline', async () => {
  const pending = await attempt();
  vi.useFakeTimers({ toFake: ['Date'] });
  expect(checkoutFailure(scope, new TypeError('offline'))).toBe('uncertain');
  expect(checkoutFailure(scope, { retryable: false })).toBe('rejected');
  expect(checkoutFailure(scope, { retryable: false, retryAfterMs: 9000 })).toBe('busy');
  expect(checkoutPaused(scope)).toBe(true);
  expect(checkoutPaused('member')).toBe(false);
  vi.setSystemTime(Date.now() + 8999);
  expect(checkoutPaused(scope)).toBe(true);
  vi.setSystemTime(Date.now() + 1);
  expect(checkoutPaused(scope)).toBe(false);
  expect((await attempt()).id).toBe(pending.id);
});

it('can retire an expired hosted attempt even after its tab-local retry index is evicted', async () => {
  const request = { method: 'online', lines: [['gear', 1]] };
  const pending = await checkoutAttempt(request, scope);
  sessionStorage.clear();
  await retireInactiveOrder(scope, pending.id, pending);
  expect((await checkoutAttempt(request, scope)).id).not.toBe(pending.id);
});

const options = () => ({
  idempotencyKey: webcrypto.randomUUID(),
  locale: 'ar',
  method: 'libyan_card',
  country: 'LY',
  currency: 'USD',
  displayCurrency: 'USD',
  customer: { name: '', phone: '' },
  accountScope: scope,
  expectedSubtotal: 40,
  shippingTotal: 0,
  quotedTotal: 40,
  items: [training],
});
const cash = (terms) => ({
  customerName: 'Sample Buyer',
  orderNumber: 'LHA-0001',
  message: 'order',
  paymentMethod: 'Cash on Delivery',
  canonicalSubtotal: 40,
  canonicalShippingTotal: 0,
  syncPayload: {
    accountScope: scope,
    idempotencyKey: webcrypto.randomUUID(),
    email: form.email,
    shipping: { locale: 'ar', country: 'LY', city: form.city, line1: form.address },
    items: [{ ...training, productId: training.id }],
    checkoutTerms: terms,
  },
});

it('binds acceptance to the exact published source, without marketing consent, tracking or client time', async () => {
  const hash = createHash('sha256').update(readFileSync('src/data/legal.js')).digest('hex');
  expect(checkoutTermsVersion).toBe('sha256:' + hash);
  expect(() => checkoutTerms(false, 'ar')).toThrow();
  const terms = checkoutTerms(true, 'ar');
  expect(terms).toEqual({ version: checkoutTermsVersion, locale: 'ar', accepted: true });
  const hosted = hostedPayment({ ...options(), checkoutTerms: terms }, [training], form.email);
  expect(hosted.checkoutTerms).toEqual(terms);
  await serve(cash(terms));
  const posted = JSON.parse(center.mock.calls[0][1].body);
  expect(posted.checkoutTerms).toEqual(terms);
  expect(posted.locale).toBe('ar');
});

it.each([
  null,
  { accepted: false },
  { version: 'older' },
  { locale: 'en' },
  { tracking: true },
  { acceptedAt: 'client' },
])('both payment routes reject an invalid terms claim %j', async (patch) => {
  const terms = patch && { ...checkoutTerms(true, 'ar'), ...patch };
  expect((await serve(cash(terms))).status).toBe(400);
  expect(hostedPayment({ ...options(), checkoutTerms: terms }, [training], form.email)).toBeNull();
  expect(center).not.toHaveBeenCalled();
});

it('demands a complete balanced receipt on gear-only recovery and never accepts a legacy ID alone', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const data = { ...payload, items: [gear] };
  const pending = await checkoutAttempt(data, scope, null, null, cashOrderIdentity(data));
  rememberCashAttempt(pending, [gear], 70, 0);
  center
    .mockResolvedValueOnce(Response.json({ publicId: number, duplicate: true }))
    .mockResolvedValueOnce(Response.json({ ...receipt, subtotal: '70', total: '70' }));
  expect(await recover()).toBeUndefined();
  expect(hasPendingCashAttempt(scope)).toBe(true);
  expect(await recover()).toMatchObject({ number, attempt: { id: pending.id } });
});

it('uses the updated receipt from tab storage if a quota error leaves an older shared record', async () => {
  const pending = await attempt();
  rememberCashAttempt(pending, items, 110, 0);
  const original = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (this === localStorage && key === 'lha-cash-pending:guest') throw new Error('quota');
    original.call(this, key, value);
  });
  rememberCashAttempt(pending, items, 110, 0, number);
  expect(JSON.parse(localStorage.getItem('lha-cash-pending:guest'))[0].number).toBeUndefined();
  expect(readJournal(scope)).toHaveLength(1);
  expect(await recover({ blocked: false })).toMatchObject({ number, attempt: { id: pending.id } });
});

it.each(['preflight', 'response', 'read'])(
  'discards recovery after an owner switch during %s',
  async (stage) => {
    const pending = await attempt();
    rememberCashAttempt(pending, items, 110, 0);
    const controller = new AbortController();
    if (stage === 'preflight') controller.abort();
    transport.mockImplementationOnce(async () => {
      if (stage === 'response') controller.abort();
      return {
        status: 200,
        json: async () => {
          controller.abort();
          return {
            ok: true,
            provider: 'center-vision',
            centerVision: 'synced',
            duplicate: true,
            orderNumber: number,
            centerVisionOrderPublicId: number,
          };
        },
      };
    });
    expect(await recover({ signal: controller.signal })).toBeUndefined();
    expect(transport).toHaveBeenCalledTimes(stage === 'preflight' ? 0 : 1);
    expect(hasPendingCashAttempt(scope)).toBe(true);
    expect((await attempt()).id).toBe(pending.id);
  },
);

it('does not retire an order for an unrelated terminal receipt', async () => {
  const pending = await attempt();
  rememberCashAttempt(pending, items, 110, 0);
  transport.mockResolvedValueOnce(
    Response.json(
      {
        ok: false,
        retryable: false,
        error: 'inactive_order',
        retiredAttempt: webcrypto.randomUUID(),
      },
      { status: 409 },
    ),
  );
  expect(await recover()).toBeUndefined();
  expect((await attempt()).id).toBe(pending.id);
  expect(hasPendingCashAttempt(scope)).toBe(true);
});

it('rejects malformed lines, limits independent attempts and keeps the latest confirmed row ahead of uncertain ones', async () => {
  const pending = await attempt();
  rememberCashAttempt(pending, [{ ...gear, quantity: 0 }], 110, 0);
  expect(hasPendingCashAttempt(scope)).toBe(false);
  for (let i = 0; i < 11; i++)
    rememberCashAttempt({ ...pending, id: webcrypto.randomUUID() }, items, 110, 0);
  rememberCashAttempt(pending, items, 110, 0, number);
  rememberCashAttempt(pending, items, 110, 0);
  expect(readJournal(scope)).toHaveLength(8);
  expect(readJournal(scope)[0].number).toBe(number);
  expect(await recover({ blocked: false })).toMatchObject({ number, attempt: { id: pending.id } });
});
it('releases only the original in-memory checkout claim after a denied handoff write', async () => {
  sessionStorage.setItem(
    'lha-checkout-form:guest',
    JSON.stringify({ form, expires: Date.now() + 15000 }),
  );
  prepareCheckoutSignIn();
  const block = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new Error('quota');
  });
  readCheckoutCart('member');
  block.mockRestore();
  releaseCheckoutClaim(undefined);
  releaseCheckoutClaim('member');
  readCheckoutCart('member');
  expect(sessionStorage.getItem('lha-checkout-form:guest')).not.toBeNull();
});
it('exhausts the shared ID only after its expiry, including when Web Locks are unavailable in private mode', async () => {
  vi.stubGlobal('indexedDB', undefined);
  vi.stubGlobal('navigator', {
    locks: { request: () => Promise.reject(new DOMException('not supported', 'SecurityError')) },
  });
  const first = await attempt();
  sessionStorage.clear();
  expect((await attempt()).id).toBe(first.id);
  sessionStorage.clear();
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86400001);
  expect((await attempt()).id).not.toBe(first.id);
});
it('matches a shared hosted checkout by exact signature only, separately from cash IDs', async () => {
  vi.stubGlobal('indexedDB', undefined);
  const request = { method: 'online', lines: [['gear', 1]] };
  const first = await checkoutAttempt(request, scope);
  sessionStorage.clear();
  expect((await checkoutAttempt(request, scope)).id).toBe(first.id);
  sessionStorage.clear();
  const key = 'lha-checkout-shared:guest:' + first.signature;
  localStorage.setItem(
    key,
    JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), signature: '1'.repeat(64) }),
  );
  expect((await checkoutAttempt(request, scope)).id).not.toBe(first.id);
});
it('rejects another session email before issuing a central order even when the account ID is unchanged', async () => {
  const owner = 'member';
  const body = cash(checkoutTerms(true, 'ar'));
  body.syncPayload.accountScope = owner;
  const cookie = '__Host-lha-session=lha_' + 'a'.repeat(43);
  center.mockResolvedValueOnce(Response.json({ id: owner, email: 'other@example.invalid' }));
  expect((await serve(body, undefined, cookie)).status).toBe(409);
  expect(center).toHaveBeenCalledOnce();
  expect(center.mock.calls[0][0]).toMatch(/customer\/session$/);
  center.mockResolvedValueOnce(Response.json({ id: owner, email: form.email }));
  expect((await serve(body, undefined, cookie)).status).toBe(200);
});

it('shares an ID renewed by another tab while this tab observed the prior mirror expire', async () => {
  vi.stubGlobal('indexedDB', undefined);
  const pending = await attempt();
  sessionStorage.clear();
  const key = 'lha-checkout-shared:guest:' + pending.intent;
  const read = Storage.prototype.getItem;
  let stale = true;
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (name) {
    const current = read.call(this, name);
    if (this === localStorage && name === key && stale) {
      stale = false;
      return JSON.stringify({ ...JSON.parse(current), expires: Date.now() - 1 });
    }
    return current;
  });
  expect((await attempt()).id).toBe(pending.id);
  expect(stale).toBe(false);
});

it('sends a scoped notification to subscribers only after the original tab has finished or another tab has a numbered receipt', async () => {
  const pending = await attempt();
  const local = vi.fn(),
    other = vi.fn();
  const close = watchCashSubmission(scope, local);
  const unwatch = watchCashSubmission('other', other);
  const done = beginCashSubmission(pending);
  expect(beginCashSubmission(pending)).toBeUndefined();
  rememberCashAttempt(pending, items, 110, 0);
  const signal = (key = 'lha-cash-pending:guest', newValue = '[]') =>
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  signal();
  expect(await recover()).toBeUndefined();
  expect(local).not.toHaveBeenCalled();
  done();
  expect(local).toHaveBeenCalledOnce();
  rememberCashAttempt(pending, items, 110, 0, number);
  signal('different');
  signal(undefined, null);
  signal();
  expect(local).toHaveBeenCalledTimes(2);
  expect(other).not.toHaveBeenCalled();
  close();
  unwatch();
  signal();
  expect(local).toHaveBeenCalledTimes(2);
});
it('compares draft generations rather than contents before deferred deletion', () => {
  const first = saveCheckoutDraft(null, form);
  const next = saveCheckoutDraft(null, form);
  expect(currentCheckoutDraft(null, null)).toBe(false);
  expect(currentCheckoutDraft(null, next)).toBe(true);
  clearCheckoutDraft(null, first);
  expect(readCheckoutDraft(null)).toEqual(form);
  clearCheckoutDraft(null, next);
  expect(readCheckoutDraft(null)).toBeNull();
});
it('keeps the original insertion on duplicate recovery, strips its marker from the gateway and handles a confirmed new insertion separately', async () => {
  const original = items.map((item) => ({ ...item, cartGeneration: 'first:1' }));
  const updated = items.map((item) => ({ ...item, cartGeneration: 'second-2' }));
  const pending = await checkoutAttempt(
    payload,
    scope,
    null,
    null,
    cashOrderIdentity(payload),
    original,
  );
  rememberCashAttempt(pending, original, 110, 0);
  rememberCashAttempt(pending, updated, 110, 0);
  const duplicate = rememberCashAttempt(pending, updated, 110, 0, number, true);
  expect(duplicate[0].cartGeneration).toBe('first:1');
  const saved = await recover();
  expect(saved.lines[0].cartGeneration).toBe('first:1');
  expect(transport.mock.calls[0][1].body).not.toContain('cartGeneration');
  expect(rememberCashAttempt(pending, updated, 110, 0, number, false)[0].cartGeneration).toBe(
    'second-2',
  );
  expect(readJournal(scope)[0].lines[0].cartGeneration).toBe('second-2');
});

it.each(['database', 'shared mirror', 'session'])(
  'preserves a re-added line when an older duplicate outlives its journal via %s',
  async (source) => {
    if (source !== 'database') vi.stubGlobal('indexedDB', undefined);
    const claim = (lines) =>
      checkoutAttempt(payload, scope, null, null, cashOrderIdentity(payload), lines);
    const original = [
      { ...training, cartGeneration: 'original' },
      { ...gear, cartGeneration: 'retained' },
    ];
    const pending = await claim(original);
    rememberCashAttempt(pending, original, 110, 0);
    if (source === 'session') {
      for (let i = 0; i < 8; i++)
        rememberCashAttempt({ ...pending, id: webcrypto.randomUUID() }, original, 110, 0);
    } else {
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1800001);
      sessionStorage.clear();
    }
    if (source !== 'shared mirror')
      localStorage.removeItem('lha-checkout-shared:guest:' + pending.intent);
    expect(readJournal(scope).some((row) => row.attempt.id === pending.id)).toBe(false);
    const readded = { ...training, cartGeneration: 'new' };
    const updated = [original[1], readded];
    const retry = await claim(updated);
    expect(retry.id).toBe(pending.id);
    rememberCashAttempt(retry, updated, 110, 0);
    const duplicate = rememberCashAttempt(retry, updated, 110, 0, number, true);
    expect(duplicate.map((line) => line.cartGeneration)).toEqual(['retained', 'original']);
    expect(deductPurchase(duplicate, updated)).toEqual([readded]);
    const saved = await recover();
    expect(deductPurchase(saved.lines, updated)).toEqual([readded]);
    expect(transport.mock.calls[0][1].body).not.toContain('cartGeneration');
    expect(transport.mock.calls[0][1].body).not.toContain('generations');
    expect(
      deductPurchase(rememberCashAttempt(retry, updated, 110, 0, number, false), updated),
    ).toEqual([]);
  },
);

it('never grants an unmarked legacy identity ownership of a newer insertion', async () => {
  const pending = await attempt();
  const updated = [{ ...training, cartGeneration: 'new' }, gear];
  const retry = await checkoutAttempt(
    payload,
    scope,
    null,
    null,
    cashOrderIdentity(payload),
    updated,
  );
  expect(retry.id).toBe(pending.id);
  const duplicate = rememberCashAttempt(retry, updated, 110, 0, number, true);
  expect(deductPurchase(duplicate, updated)).toEqual([updated[0]]);
});
it('locks claim selection through both fallback publication and database recovery across tabs', async () => {
  const firstOpen = {};
  const db = new IDBFactory();
  const open = vi
    .fn()
    .mockReturnValueOnce(firstOpen)
    .mockImplementation((...args) => db.open(...args));
  vi.stubGlobal('indexedDB', { open });
  let tail = Promise.resolve();
  const request = vi.fn((_key, _options, callback) => {
    const current = tail.then(callback);
    tail = current.then(() => sessionStorage.clear());
    return current;
  });
  vi.stubGlobal('navigator', { locks: { request } });
  const a = attempt();
  await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
  const b = attempt();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(open).toHaveBeenCalledOnce();
  firstOpen.onblocked();
  const [left, right] = await Promise.all([a, b]);
  expect(open).toHaveBeenCalledTimes(2);
  expect(left.id).toBe(right.id);
  expect(left.createdWithoutDb).toBe(true);
  expect(right.createdWithoutDb).not.toBe(true);
});

it('relays only the original policy version from a #85 checkout while issuing the current policy to new clients', async () => {
  const previous = 'sha256:35d3e34808be1dde134cf0e3c239e6a99344bcb0ce747574f8726480c8de0f88';
  const current = checkoutTerms(true, 'ar');
  expect(current.version).not.toBe(previous);
  const terms = { ...current, version: previous };
  await serve(cash(terms));
  expect(JSON.parse(center.mock.calls[0][1].body).checkoutTerms).toEqual(terms);
  expect(
    hostedPayment({ ...options(), checkoutTerms: terms }, [training], form.email).checkoutTerms,
  ).toEqual(terms);
  const unknown = { ...terms, version: 'sha256:' + 'f'.repeat(64) };
  expect((await serve(cash(unknown))).status).toBe(400);
  expect(
    hostedPayment({ ...options(), checkoutTerms: unknown }, [training], form.email),
  ).toBeNull();
  expect(center).toHaveBeenCalledOnce();
});
