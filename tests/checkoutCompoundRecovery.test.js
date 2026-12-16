import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  cashOrderIdentity,
  checkoutAttempt,
  completeCheckoutAttempt,
  retireInactiveOrder,
} from '../src/services/checkoutSession.js';
import { rememberCashAttempt } from '../src/services/cashJournal.js';
import { recoverCashAttempt } from '../src/services/cashRecovery.js';
import {
  rememberHostedCheckout,
  resumeHostedCheckout,
  watchHostedCheckout,
} from '../src/services/hostedCheckout.js';

const scope = 'guest';
const form = {
  firstName: 'Example',
  lastName: 'Shopper',
  email: 'owner@example.invalid',
  address: 'Sample street',
  city: 'Tripoli',
  country: 'LY',
};
const product = {
  key: 'product:example:blue',
  cartGeneration: 'first',
  type: 'product',
  sku: 'EXAMPLE-BLUE',
  quantity: 1,
};
const readded = { ...product, cartGeneration: 'second' };
function request(item, method = 'cash', email = form.email) {
  return {
    method,
    customer: { name: 'Example Shopper', email },
    shipping: { ...form, line1: form.address },
    items: [{ type: item.type, sku: item.sku, quantity: item.quantity }],
  };
}
const claim = (item = product, session = { checkoutAttempt }) => {
  const data = request(item);
  return session.checkoutAttempt(data, scope, null, null, cashOrderIdentity(data), [item]);
};
const order = 'LH-ORD-0000242';
const transport = vi.fn();
const removePurchased = vi.fn();
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('fetch', transport.mockReset());
  removePurchased.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});
it.each(['confirmed', 'inactive'])(
  'does not resurrect the %s ID when a database outage at settlement spans a tab close',
  async (state) => {
    const db = indexedDB;
    const first = await claim();
    const other = await claim({ ...product, quantity: 2 });
    vi.stubGlobal('indexedDB', undefined);
    if (state === 'confirmed') await completeCheckoutAttempt(scope, first);
    else await retireInactiveOrder(scope, first.id);
    sessionStorage.clear();
    vi.stubGlobal('indexedDB', db);
    vi.resetModules();
    const restarted = await import('../src/services/checkoutSession.js');
    expect((await claim({ ...product, quantity: 2 }, restarted)).id).toBe(other.id);
    const fresh = await claim(readded, restarted);
    expect(fresh.id).not.toBe(first.id);
    expect(fresh.generations).toEqual(['second']);
    expect((await claim(readded, restarted)).id).toBe(fresh.id);
    expect(JSON.stringify(localStorage)).not.toContain(form.address);
  },
);

it('keeps the same COD ID when only the scoped journal survives a lost response', async () => {
  const first = await claim();
  rememberCashAttempt(first, [product], 10, 0);
  sessionStorage.clear();
  localStorage.removeItem('lha-checkout-shared:guest:' + first.intent);
  vi.stubGlobal('indexedDB', undefined);
  const changed = await claim({ ...product, quantity: 2 });
  expect(changed.id).not.toBe(first.id);
  const retry = await claim(readded);
  expect(retry.id).toBe(first.id);
  expect(retry.generations).toEqual(['first']);
});

it('checks an earlier unnumbered order after a later cart is definitely absent', async () => {
  const first = await claim();
  rememberCashAttempt(first, [product], 10, 0);
  const later = { ...product, quantity: 2 };
  const second = await claim(later);
  rememberCashAttempt(second, [later], 20, 0);
  transport.mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(
    Response.json({
      ok: true,
      provider: 'center-vision',
      centerVision: 'synced',
      orderNumber: order,
      centerVisionOrderPublicId: order,
      duplicate: true,
    }),
  );
  const result = await recoverCashAttempt({
    scope,
    form,
    locale: 'en',
    blocked: true,
    signal: new AbortController().signal,
  });
  expect(result?.attempt.id).toBe(first.id);
  expect(transport.mock.calls[0][1].signal).toBe(transport.mock.calls[1][1].signal);
  expect(
    transport.mock.calls.map(([url, options]) => {
      expect(url).toBe('/api/order-notification?action=recover');
      return JSON.parse(options.body).syncPayload.idempotencyKey;
    }),
  ).toEqual([second.id, first.id]);
});

const merchant = {
  sessionId: order,
  amount: 10,
  currency: 'USD',
  email: form.email,
  url: 'https://merchant.invalid/sensitive',
  reportable: true,
};
const payment = (status) =>
  Response.json({ ok: true, orderNumber: order, status, amountMinor: 1000, currencyCode: 'USD' });
const resume = (attempt, items = [readded]) =>
  resumeHostedCheckout({ attempt, items, active: () => true, removePurchased });
it('binds a repeated pending hosted session to the original insertion', async () => {
  const attempt = await checkoutAttempt(request(product, 'online'), scope);
  expect(rememberHostedCheckout(merchant, attempt, [product])).toBe(true);
  transport.mockResolvedValueOnce(payment('pending')).mockResolvedValueOnce(payment('paid'));
  expect(await resume(attempt)).toBeUndefined();
  expect(rememberHostedCheckout(merchant, attempt, [readded])).toBe(true);
  expect(await resume(attempt)).toEqual({ order, status: 'paid' });
  expect(removePurchased).toHaveBeenCalledExactlyOnceWith(
    [{ key: product.key, quantity: 1, cartGeneration: 'first' }],
    order,
  );
});

it('requires matching re-entry and independent payment proof after hosted tab loss', async () => {
  const attempt = await checkoutAttempt(request(product, 'online'), scope);
  expect(rememberHostedCheckout(merchant, attempt, [product])).toBe(true);
  sessionStorage.clear();
  for (const privateValue of [form.address, merchant.email, merchant.url, product.key])
    expect(JSON.stringify(localStorage)).not.toContain(privateValue);
  expect(watchHostedCheckout({ order, removePurchased })).toBeUndefined();
  const different = await checkoutAttempt(
    request(readded, 'online', 'elsewhere@example.invalid'),
    scope,
  );
  expect(await resume(different)).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
  const retry = await checkoutAttempt(request(readded, 'online'), scope);
  transport
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(payment('paid'));
  await expect(resume(retry)).rejects.toThrow('payment_status_unknown');
  expect(removePurchased).not.toHaveBeenCalled();
  expect(await resume(retry)).toEqual({ order, status: 'paid' });
  expect(removePurchased).toHaveBeenCalledExactlyOnceWith(
    [{ key: product.key, quantity: 1, cartGeneration: 'first' }],
    order,
  );
  expect(transport).toHaveBeenCalledTimes(2);
  expect(await resume(retry)).toBeUndefined();
  expect(JSON.stringify(localStorage)).not.toContain(order);
});

it('rejects conflicting session identifiers or amounts on a previously issued hosted order', async () => {
  const attempt = await checkoutAttempt(request(product, 'online'), scope);
  expect(rememberHostedCheckout(merchant, attempt, [product])).toBe(true);
  expect(rememberHostedCheckout({ ...merchant, amount: 12 }, attempt, [product])).toBe(false);
  expect(
    rememberHostedCheckout(merchant, { ...attempt, id: webcrypto.randomUUID() }, [product]),
  ).toBe(false);
  expect(
    rememberHostedCheckout(merchant, { ...attempt, signature: 'a'.repeat(64) }, [product]),
  ).toBe(false);
  await expect(resume({ ...attempt, id: webcrypto.randomUUID() })).rejects.toThrow(
    'payment_status_unknown',
  );
  expect(transport).not.toHaveBeenCalled();
  transport.mockResolvedValueOnce(payment('paid'));
  expect(await resume(attempt)).toEqual({ order, status: 'paid' });
});

it('preserves the original hosted identity and generation when the only surviving evidence is the scoped backup', async () => {
  const pending = await checkoutAttempt(request(product, 'online'), scope, null, null, null, [
    product,
  ]);
  expect(rememberHostedCheckout(merchant, pending, [product])).toBe(true);
  sessionStorage.clear();
  localStorage.removeItem('lha-checkout-shared:guest:' + pending.signature);
  vi.stubGlobal('indexedDB', undefined);
  const resumed = await checkoutAttempt(request(readded, 'online'), scope, null, null, null, [
    readded,
  ]);
  expect(resumed.id).toBe(pending.id);
  expect(resumed.generations).toEqual(['first']);
  transport.mockResolvedValueOnce(payment('pending')).mockResolvedValueOnce(payment('paid'));
  expect(await resume(resumed)).toBeUndefined();
  expect(rememberHostedCheckout(merchant, resumed, [readded])).toBe(true);
  expect(await resume(resumed)).toEqual({ order, status: 'paid' });
  expect(removePurchased).toHaveBeenCalledExactlyOnceWith(
    [{ key: product.key, quantity: 1, cartGeneration: 'first' }],
    order,
  );
});

it('uses a new, independent status check if a hosted cart write and then the entire tab disappear', async () => {
  const first = await checkoutAttempt(request(product, 'online'), scope);
  expect(rememberHostedCheckout(merchant, first, [product])).toBe(true);
  transport.mockResolvedValueOnce(payment('paid')).mockResolvedValueOnce(payment('paid'));
  removePurchased.mockResolvedValueOnce(false);
  await expect(resume(first)).rejects.toThrow('payment_status_unknown');
  expect(rememberHostedCheckout(merchant, first, [readded])).toBe(false);
  sessionStorage.clear();
  const next = await checkoutAttempt(request(readded, 'online'), scope);
  expect(next.id).not.toBe(first.id);
  expect(await resume(next)).toEqual({ order, status: 'paid' });
  expect(removePurchased).toHaveBeenCalledTimes(2);
  expect(removePurchased.mock.calls[1]).toEqual(removePurchased.mock.calls[0]);
  expect(transport).toHaveBeenCalledTimes(2);
  expect((await checkoutAttempt(request(readded, 'online'), scope)).id).toBe(next.id);
});

it('skips malformed indices and stops on damaged matching hosted evidence', async () => {
  const key = 'lha-hosted-retry:guest';
  localStorage.setItem('lha-checkout-retired:guest', '{}');
  localStorage.setItem(key, '{}');
  const attempt = await checkoutAttempt(request(product, 'online'), scope);
  expect(rememberHostedCheckout(merchant, attempt, [product])).toBe(true);
  const original = JSON.parse(localStorage.getItem(key))[0];
  sessionStorage.setItem('lha-hosted-checkout:guest:' + order, '{');
  await expect(resume(attempt)).rejects.toThrow('payment_status_unknown');
  sessionStorage.clear();
  for (const patch of [
    { generations: null },
    { generations: [] },
    { generations: ['!'] },
    { amountMinor: 0 },
  ]) {
    localStorage.setItem(key, JSON.stringify([{ ...original, ...patch }]));
    await expect(resume(attempt)).rejects.toThrow('payment_status_unknown');
  }
  localStorage.setItem(key, JSON.stringify([{ ...original, expires: Date.now() - 1 }]));
  expect(await resume(attempt)).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
  expect(removePurchased).not.toHaveBeenCalled();
});

it('restores a legacy hosted payment without borrowing a newer cart generation', async () => {
  const legacy = { ...product, cartGeneration: undefined };
  const attempt = await checkoutAttempt(request(legacy, 'online'), scope, null, null, null, [
    legacy,
  ]);
  expect(rememberHostedCheckout(merchant, attempt, [legacy])).toBe(true);
  sessionStorage.clear();
  transport.mockResolvedValueOnce(payment('paid'));
  expect(await resume(attempt)).toEqual({ order, status: 'paid' });
  expect(removePurchased).toHaveBeenCalledExactlyOnceWith(
    [{ key: product.key, quantity: 1 }],
    order,
  );
});

it.each(['return', 'resubmit', 'rolled-over claim'])(
  'retries an interrupted debit from a stale second tab on %s, only after fresh proof',
  async (path) => {
    const first = await checkoutAttempt(request(product, 'online'), scope);
    expect(rememberHostedCheckout(merchant, first, [product])).toBe(true);
    const snapshot = { ...sessionStorage };
    transport.mockResolvedValueOnce(payment('paid')).mockResolvedValueOnce(payment('paid'));
    removePurchased.mockResolvedValueOnce(false);
    await expect(resume(first)).rejects.toThrow('payment_status_unknown');

    // The cloned tab has independent memory and an older sessionStorage but
    // shares the completed IndexedDB attempt and unfinished localStorage debit.
    vi.resetModules();
    sessionStorage.clear();
    for (const [key, value] of Object.entries(snapshot)) {
      if (path === 'rolled-over claim' && key.startsWith('lha-checkout-attempt:')) continue;
      sessionStorage.setItem(key, value);
    }
    const hosted = await import('../src/services/hostedCheckout.js');
    expect(hosted.rememberHostedCheckout(merchant, first, [readded])).toBe(false);
    if (path === 'return') {
      const done = Promise.withResolvers();
      const stop = hosted.watchHostedCheckout({ order, removePurchased, onResult: done.resolve });
      expect(await done.promise).toBe('paid');
      stop();
    } else {
      const tab = await import('../src/services/checkoutSession.js');
      const attempt = await tab.checkoutAttempt(request(readded, 'online'), scope);
      expect(attempt.id === first.id).toBe(path === 'resubmit');
      expect(
        await hosted.resumeHostedCheckout({
          attempt,
          items: [readded],
          active: () => true,
          removePurchased,
        }),
      ).toEqual({ order, status: 'paid' });
    }
    expect(transport).toHaveBeenCalledTimes(2);
    expect(removePurchased).toHaveBeenCalledTimes(2);
    expect(removePurchased.mock.calls[1]).toEqual([
      [{ key: product.key, quantity: 1, cartGeneration: 'first' }],
      order,
    ]);
    expect(localStorage.getItem('lha-hosted-retry:guest')).toBeNull();
    expect(sessionStorage.getItem('lha-hosted-checkout:guest:' + order)).toBeNull();
  },
);

it.each(['unavailable', 'quota'])(
  'keeps a paid attempt open when shared storage fails before tab loss (%s)',
  async (failure) => {
    const attempt = await checkoutAttempt(request(product, 'online'), scope);
    expect(rememberHostedCheckout(merchant, attempt, [product])).toBe(true);
    const clone = { ...sessionStorage };
    const storage = localStorage;
    const key = 'lha-hosted-retry:guest';
    const before = storage.getItem(key);
    transport.mockResolvedValueOnce(payment('paid')).mockResolvedValueOnce(payment('paid'));
    if (failure === 'unavailable') vi.stubGlobal('localStorage', undefined);
    else {
      const write = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (name, value) {
        if (this === storage) throw new DOMException('full', 'QuotaExceededError');
        write.call(this, name, value);
      });
    }
    await expect(resume(attempt)).rejects.toThrow('payment_status_unknown');
    expect(removePurchased).not.toHaveBeenCalled();
    expect(storage.getItem(key)).toBe(before);

    vi.restoreAllMocks();
    vi.stubGlobal('localStorage', storage);
    vi.resetModules();
    sessionStorage.clear();
    for (const [name, value] of Object.entries(clone)) sessionStorage.setItem(name, value);
    const hosted = await import('../src/services/hostedCheckout.js');
    const done = Promise.withResolvers();
    const stop = hosted.watchHostedCheckout({ order, removePurchased, onResult: done.resolve });
    expect(await done.promise).toBe('paid');
    stop();
    expect(transport.mock.calls.map(([path]) => path)).toEqual(
      Array(2).fill('/api/storefront?action=payment-status'),
    );
    expect(removePurchased).toHaveBeenCalledExactlyOnceWith(
      [{ key: product.key, quantity: 1, cartGeneration: 'first' }],
      order,
    );
    expect(storage.getItem(key)).toBeNull();
    expect(sessionStorage.getItem('lha-hosted-checkout:guest:' + order)).toBeNull();
  },
);

it('leaves the bag untouched on a cloned merchant return after a successful debit', async () => {
  const attempt = await checkoutAttempt(request(product, 'online'), scope);
  expect(rememberHostedCheckout(merchant, attempt, [product])).toBe(true);
  const snapshot = { ...sessionStorage };
  transport.mockResolvedValueOnce(payment('paid')).mockResolvedValueOnce(payment('paid'));
  expect(await resume(attempt)).toEqual({ order, status: 'paid' });
  expect(localStorage.getItem('lha-hosted-retry:guest')).toBeNull();

  vi.resetModules();
  sessionStorage.clear();
  for (const [key, value] of Object.entries(snapshot)) sessionStorage.setItem(key, value);
  const hosted = await import('../src/services/hostedCheckout.js');
  const done = Promise.withResolvers();
  const stop = hosted.watchHostedCheckout({ order, removePurchased, onResult: done.resolve });
  expect(await done.promise).toBe('paid');
  stop();
  expect(transport).toHaveBeenCalledTimes(2);
  expect(removePurchased).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('lha-hosted-retry:guest')).toBeNull();
});

it('keeps both journals when a cloned tab cannot reconfirm a paid order', async () => {
  const attempt = await checkoutAttempt(request(product, 'online'), scope);
  expect(rememberHostedCheckout(merchant, attempt, [product])).toBe(true);
  const snapshot = { ...sessionStorage };
  transport.mockResolvedValueOnce(payment('paid')).mockResolvedValueOnce(payment('pending'));
  removePurchased.mockResolvedValueOnce(false);
  await expect(resume(attempt)).rejects.toThrow('payment_status_unknown');
  const backup = localStorage.getItem('lha-hosted-retry:guest');
  expect(JSON.parse(backup)[0].cleanupPending).toBe(true);

  vi.resetModules();
  sessionStorage.clear();
  for (const [key, value] of Object.entries(snapshot)) sessionStorage.setItem(key, value);
  const hosted = await import('../src/services/hostedCheckout.js');
  await expect(
    hosted.resumeHostedCheckout({ attempt, items: [product], active: () => true, removePurchased }),
  ).rejects.toThrow('payment_status_unknown');
  expect(transport).toHaveBeenCalledTimes(2);
  expect(removePurchased).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('lha-hosted-retry:guest')).toBe(backup);
  expect(sessionStorage.getItem('lha-hosted-checkout:guest:' + order)).toBeTruthy();
});

it('refuses a conflicting receipt between the two journals before consulting the payment service', async () => {
  const attempt = await checkoutAttempt(request(product, 'online'), scope);
  expect(rememberHostedCheckout(merchant, attempt, [product])).toBe(true);
  const key = 'lha-hosted-retry:guest';
  const [row] = JSON.parse(localStorage.getItem(key));
  localStorage.setItem(
    key,
    JSON.stringify([{ ...row, amountMinor: row.amountMinor + 1, cleanupPending: true }]),
  );
  await expect(resume(attempt)).rejects.toThrow('payment_status_unknown');
  expect(transport).not.toHaveBeenCalled();
  expect(removePurchased).not.toHaveBeenCalled();
});

it('rejects a late merchant response that would overwrite a different receipt after tab loss', async () => {
  const attempt = await checkoutAttempt(request(product, 'online'), scope);
  expect(rememberHostedCheckout(merchant, attempt, [product])).toBe(true);
  transport.mockResolvedValueOnce(payment('paid')).mockResolvedValueOnce(payment('paid'));
  removePurchased.mockResolvedValueOnce(false);
  await expect(resume(attempt)).rejects.toThrow('payment_status_unknown');
  const backup = localStorage.getItem('lha-hosted-retry:guest');
  sessionStorage.clear();
  expect(rememberHostedCheckout({ ...merchant, amount: 12 }, attempt, [readded])).toBe(false);
  expect(
    rememberHostedCheckout({ ...merchant, sessionId: 'LH-ORD-0000243' }, attempt, [readded]),
  ).toBe(false);
  expect(localStorage.getItem('lha-hosted-retry:guest')).toBe(backup);
  expect(await resume(attempt)).toEqual({ order, status: 'paid' });
  expect(removePurchased.mock.calls[1]).toEqual(removePurchased.mock.calls[0]);
});

it('does not overwrite an unreadable shared claim even if writes appear healthy', async () => {
  vi.stubGlobal('indexedDB', undefined);
  vi.stubGlobal('navigator', { locks: { request: (_key, _options, work) => work() } });
  const first = await claim();
  expect(first.uncoordinated).toBeUndefined();
  sessionStorage.clear();
  const read = Storage.prototype.getItem;
  const denied = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (key) {
    if (this === localStorage && key.startsWith('lha-checkout-shared:')) throw new Error('blocked');
    return read.call(this, key);
  });
  expect((await claim()).uncoordinated).toBe(true);
  denied.mockRestore();
  expect((await claim()).id).toBe(first.id);
});
