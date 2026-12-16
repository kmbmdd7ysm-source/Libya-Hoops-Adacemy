import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import {
  rememberHostedCheckout,
  watchHostedCheckout,
  resumeHostedCheckout,
} from '../src/services/hostedCheckout.js';
import { completeCheckoutAttempt, retireInactiveOrder } from '../src/services/checkoutSession.js';
import CheckoutStatusPage from '../src/pages/CheckoutStatusPage.jsx';
import { initAnalytics, revokeAnalyticsConsent } from '../src/utils/analytics.js';

vi.mock('../src/services/checkoutSession.js', () => ({
  completeCheckoutAttempt: vi.fn(),
  retireInactiveOrder: vi.fn(),
}));
vi.mock('../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({ sessionConfirmed: true, ...auth }),
}));
vi.mock('../src/context/CartContext.jsx', () => ({
  useCart: () => ({ hydratedFor: null, items, removePurchased, ...bag }),
}));
vi.mock('../src/context/LanguageContext.jsx', () => ({
  useLanguage: () => ({
    pick: (value) => value.en,
    t: {
      checkoutStatus: {
        pendingTitle: 'Pending',
        cancelledTitle: 'Cancelled',
        unverifiedTitle: 'Unverified',
      },
      orderTracking: {},
    },
  }),
}));
vi.mock('../src/components/common/Seo.jsx', () => ({ default: () => null }));

const order = 'LH-ORD-0000037';
const scope = 'guest';
const key = 'lha-hosted-checkout:guest:' + order;
const email = 'guest@example.invalid';
const attempt = {
  scope,
  signature: 'f'.repeat(64),
  id: '1592d7d5-b95d-4434-858d-123456789abc',
};
const items = [{ key: 'ot12:one-month', quantity: 1, name: 'Private' }];
const session = {
  sessionId: order,
  url: 'https://merchant.example/private',
  amount: 15,
  currency: 'USD',
  email,
};
const paid = {
  ok: true,
  orderNumber: order,
  status: 'paid',
  currencyCode: 'USD',
  amountMinor: 1500,
};
const transport = vi.fn();
let auth, bag;
const removePurchased = vi.fn();
const onResult = vi.fn();
const watch = (args = {}) => watchHostedCheckout({ order, removePurchased, onResult, ...args });
const store = () => rememberHostedCheckout(session, attempt, items);

beforeEach(() => {
  auth = {};
  bag = {};
  vi.stubGlobal('fetch', transport.mockReset());
  completeCheckoutAttempt.mockReset().mockResolvedValue(true);
  retireInactiveOrder.mockReset().mockResolvedValue(undefined);
  removePurchased.mockReset();
  onResult.mockReset();
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  revokeAnalyticsConsent();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps only an order, scope, opaque attempt, quote and the purchased keys and quantities', () => {
  expect(store()).toBe(true);
  const record = JSON.parse(sessionStorage.getItem(key));
  expect(record).toEqual({
    order,
    attempt: { ...attempt, createdWithoutDb: false },
    reportable: false,
    amountMinor: 1500,
    expires: expect.any(Number),
    lines: [{ key: items[0].key, quantity: 1 }],
  });
  expect(rememberHostedCheckout({ ...session, currency: 'LYD' }, attempt, items)).toBe(false);
  expect(rememberHostedCheckout({ ...session, sessionId: null }, attempt, items)).toBe(false);
  expect(rememberHostedCheckout(session, attempt, [{ ...items[0], quantity: 0 }])).toBe(false);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw Error('full');
  });
  expect(store()).toBe(false);
});
it('ignores bare returns, a changed account, another order and corrupt, expired or blocked storage', () => {
  expect(watch()).toBeUndefined();
  store();
  expect(watch({ userId: 'member' })).toBeUndefined();
  expect(watch({ order: 'LH-ORD-0000038' })).toBeUndefined();
  const original = JSON.parse(sessionStorage.getItem(key));
  for (const value of [
    'bad',
    JSON.stringify({ ...original, expires: 0 }),
    JSON.stringify({ ...original, lines: [{}] }),
  ]) {
    sessionStorage.setItem(key, value);
    expect(watch()).toBeUndefined();
  }
  expect(transport).not.toHaveBeenCalled();
  expect(removePurchased).not.toHaveBeenCalled();
});

it('checks only the opaque order reference and account scope and retires a paid basket exactly once', async () => {
  store();
  transport.mockResolvedValueOnce(Response.json(paid));
  const stop = watch();
  await waitFor(() => expect(onResult).toHaveBeenCalledWith('paid'));
  stop();
  expect(transport).toHaveBeenCalledWith(
    '/api/storefront?action=payment-status',
    expect.objectContaining({
      cache: 'no-store',
      redirect: 'error',
      method: 'POST',
      credentials: 'same-origin',
      body: JSON.stringify({ orderNumber: order, accountScope: scope }),
    }),
  );
  expect(completeCheckoutAttempt).toHaveBeenCalledWith(undefined, expect.objectContaining(attempt));
  expect(removePurchased).toHaveBeenCalledWith([{ key: items[0].key, quantity: 1 }], order);
  expect(watch()).toBeUndefined();
  expect(transport).toHaveBeenCalledTimes(1);
});

it('does not consume another tab’s additions if this purchase already completed', async () => {
  const userId = 'member';
  rememberHostedCheckout(session, { ...attempt, scope: userId }, items);
  transport.mockResolvedValueOnce(Response.json(paid));
  completeCheckoutAttempt.mockResolvedValueOnce(false);
  const stop = watch({ userId });
  await waitFor(() => expect(onResult).toHaveBeenCalledWith('paid'));
  stop();
  expect(completeCheckoutAttempt).toHaveBeenCalledWith(
    userId,
    expect.objectContaining({ scope: userId }),
  );
  expect(removePurchased).not.toHaveBeenCalled();
});

it.each([
  [true, true, false, true, 1],
  [false, true, false, true, 0],
  [true, false, false, true, 0],
  [true, true, true, true, 0],
  [true, true, false, false, 0],
])(
  'reports a paid order once under continuous consent on submit and return %#',
  async (reportable, returning, revoke, first, count) => {
    rememberHostedCheckout({ ...session, reportable }, attempt, items);
    initAnalytics(returning);
    completeCheckoutAttempt.mockResolvedValueOnce(first);
    transport
      .mockResolvedValueOnce(Response.json(paid))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const stop = watch();
    if (revoke) revokeAnalyticsConsent();
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('paid'));
    stop();
    expect(transport).toHaveBeenCalledTimes(1 + count);
    if (count)
      expect(transport).toHaveBeenLastCalledWith(
        '/api/storefront?action=activity',
        expect.objectContaining({
          body: JSON.stringify({ event: 'order_confirmed' }),
          credentials: 'omit',
        }),
      );
  },
);

it('keeps the bag and suppresses stale navigation when the owner leaves during local commit', async () => {
  vi.useFakeTimers();
  store();
  transport.mockResolvedValueOnce(Response.json(paid));
  let stop;
  completeCheckoutAttempt.mockImplementationOnce(async () => {
    stop();
    return true;
  });
  stop = watch();
  await vi.advanceTimersByTimeAsync(1);
  expect(completeCheckoutAttempt).toHaveBeenCalledTimes(1);
  expect(onResult).not.toHaveBeenCalled();
  expect(removePurchased).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(key)).not.toBeNull();
});

it.each(['cancelled', 'expired', 'refunded', 'partially_refunded'])(
  'preserves the bag for %s',
  async (status) => {
    store();
    transport.mockResolvedValueOnce(Response.json({ ...paid, status }));
    const stop = watch();
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(status));
    stop();
    expect(removePurchased).not.toHaveBeenCalled();
    expect(completeCheckoutAttempt).not.toHaveBeenCalled();
    expect(retireInactiveOrder).toHaveBeenCalledWith(
      scope,
      attempt.id,
      expect.objectContaining(attempt),
    );
  },
);

it('refuses an uncertain return and retains the original identity across reloads', async () => {
  vi.useFakeTimers();
  store();
  const original = sessionStorage.getItem(key);
  for (const patch of [
    { ok: false },
    { amountMinor: 1501 },
    { currencyCode: 'LYD' },
    { orderNumber: 'LH-ORD-0000001' },
    { status: 'unknown' },
  ]) {
    transport.mockResolvedValueOnce(Response.json({ ...paid, ...patch }));
    const stop = watch();
    await vi.advanceTimersByTimeAsync(1);
    stop();
  }
  transport
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  for (let i = 0; i < 2; i++) {
    const stop = watch();
    await vi.advanceTimersByTimeAsync(60000);
    stop();
  }
  expect(sessionStorage.getItem(key)).toBe(original);
  expect(transport).toHaveBeenCalledTimes(7);
  expect(onResult).not.toHaveBeenCalled();
  expect(completeCheckoutAttempt).not.toHaveBeenCalled();
  expect(retireInactiveOrder).not.toHaveBeenCalled();
});

it('bounds verification of a pending payment and aborts queued and in-flight work on unmount', async () => {
  vi.useFakeTimers();
  store();
  transport.mockImplementation(async () => Response.json({ ...paid, status: 'pending' }));
  const stop = watch();
  await vi.advanceTimersByTimeAsync(60000);
  expect(transport).toHaveBeenCalledTimes(5);
  stop();
  const stopEarly = watch();
  await vi.advanceTimersByTimeAsync(1);
  stopEarly();
  await vi.advanceTimersByTimeAsync(60000);
  expect(transport).toHaveBeenCalledTimes(6);
  transport.mockResolvedValueOnce(Response.json(paid));
  watch()();
  await vi.advanceTimersByTimeAsync(1);
  expect(onResult).not.toHaveBeenCalled();
  expect(completeCheckoutAttempt).not.toHaveBeenCalled();
});

function Tracker() {
  return <h1>{useParams().number}</h1>;
}

function renderReturn(page, ref = order) {
  return render(
    <MemoryRouter initialEntries={['/checkout/' + page + '?ref=' + ref]}>
      <Routes>
        <Route path="/checkout/success" element={<CheckoutStatusPage status="success" />} />
        <Route path="/checkout/cancelled" element={<CheckoutStatusPage status="cancelled" />} />
        <Route path="/order-tracking/:number" element={<Tracker />} />
      </Routes>
    </MemoryRouter>,
  );
}

it('routes a delayed settlement to the existing tracker, even after a cancelled redirect', async () => {
  vi.useFakeTimers();
  store();
  transport
    .mockResolvedValueOnce(Response.json({ ...paid, status: 'pending' }))
    .mockResolvedValueOnce(Response.json(paid));
  renderReturn('cancelled');
  expect(screen.getByRole('heading')).toHaveTextContent('Pending');
  expect(removePurchased).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTimeAsync(2100));
  expect(screen.getByRole('heading')).toHaveTextContent(order);
  expect(removePurchased).toHaveBeenCalledTimes(1);
});
it('shows the existing cancellation path on a centrally expired success return', async () => {
  store();
  transport.mockResolvedValueOnce(Response.json({ ...paid, status: 'expired' }));
  renderReturn('success');
  await waitFor(() => expect(screen.getByRole('heading')).toHaveTextContent('Cancelled'));
  expect(removePurchased).not.toHaveBeenCalled();
});
it('does not treat a query reference on its own as proof of a purchase', () => {
  renderReturn('success');
  expect(screen.getByRole('heading')).toHaveTextContent('Pending');
  expect(transport).not.toHaveBeenCalled();
  expect(removePurchased).not.toHaveBeenCalled();
});
it('keeps a return without an order unverified', () => {
  renderReturn('success', '');
  expect(screen.getByRole('heading')).toHaveTextContent('Unverified');
  expect(transport).not.toHaveBeenCalled();
});
it('does not reconcile while an account switch is still resolving', () => {
  store();
  auth = { loading: true };
  renderReturn('success');
  expect(transport).not.toHaveBeenCalled();
  expect(removePurchased).not.toHaveBeenCalled();
});
it('keeps the existing empty bag path after an independently verified cancellation', async () => {
  store();
  bag = { items: [] };
  transport.mockResolvedValueOnce(Response.json({ ...paid, status: 'cancelled' }));
  renderReturn('cancelled');
  await waitFor(() => expect(screen.getByRole('heading')).toHaveTextContent('Cancelled'));
  expect(screen.getByRole('link')).toHaveAttribute('href', '/shop');
  expect(retireInactiveOrder).toHaveBeenCalledWith(
    scope,
    attempt.id,
    expect.objectContaining(attempt),
  );
  expect(removePurchased).not.toHaveBeenCalled();
});

it('resumes an interrupted status read once on reconnect without replaying checkout', async () => {
  vi.useFakeTimers();
  store();
  transport
    .mockRejectedValueOnce(new TypeError('network unavailable'))
    .mockResolvedValueOnce(Response.json(paid));
  const stop = watch();
  await vi.advanceTimersByTimeAsync(50);
  expect(removePurchased).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(transport).toHaveBeenCalledTimes(2);
  for (const call of transport.mock.calls)
    expect(call[0]).toBe('/api/storefront?action=payment-status');
  expect(removePurchased).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenCalledWith('paid');
  stop();
});

it.each([429, 503])(
  'respects the status retry deadline after %i even if the browser comes online',
  async (status) => {
    vi.useFakeTimers();
    store();
    transport
      .mockResolvedValueOnce(new Response(null, { status, headers: { 'Retry-After': '9' } }))
      .mockResolvedValueOnce(Response.json(paid));
    const stop = watch();
    await vi.advanceTimersByTimeAsync(100);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(8899);
    expect(transport).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1001);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(onResult).toHaveBeenCalledWith('paid');
    stop();
  },
);

it('shares a single retry budget across pending replies, timeout and lost connectivity', async () => {
  vi.useFakeTimers();
  store();
  transport
    .mockResolvedValueOnce(Response.json({ ...paid, status: 'pending' }))
    .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
    .mockRejectedValueOnce(new TypeError('network'))
    .mockResolvedValue(new Response(null, { status: 503, headers: { 'Retry-After': '2' } }));
  const stop = watch();
  await vi.advanceTimersByTimeAsync(120000);
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(transport).toHaveBeenCalledTimes(5);
  expect(onResult).not.toHaveBeenCalled();
  expect(removePurchased).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(key)).not.toBeNull();
  stop();
});

it('does not take a 202 or 201 status receipt as evidence of payment', async () => {
  vi.useFakeTimers();
  store();
  for (const status of [201, 202]) {
    transport.mockResolvedValueOnce(Response.json(paid, { status }));
    const stop = watch();
    await vi.advanceTimersByTimeAsync(60000);
    stop();
  }
  expect(completeCheckoutAttempt).not.toHaveBeenCalled();
  expect(removePurchased).not.toHaveBeenCalled();
  expect(onResult).not.toHaveBeenCalled();
});

it('discards offline listeners and timers when the return is closed or its saved record is gone', async () => {
  vi.useFakeTimers();
  store();
  transport.mockRejectedValue(new TypeError('offline'));
  const stop = watch();
  await vi.advanceTimersByTimeAsync(50);
  stop();
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(transport).toHaveBeenCalledTimes(1);
  const close = watch();
  await vi.advanceTimersByTimeAsync(50);
  sessionStorage.removeItem(key);
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(transport).toHaveBeenCalledTimes(2);
  expect(onResult).not.toHaveBeenCalled();
  close();
});

it('rechecks a paid return after interruption during commit and removes only the original lines', async () => {
  vi.useFakeTimers();
  store();
  transport.mockResolvedValueOnce(Response.json(paid)).mockResolvedValueOnce(Response.json(paid));
  let stop;
  completeCheckoutAttempt
    .mockImplementationOnce(async () => {
      stop();
      return true;
    })
    .mockResolvedValueOnce(false);
  stop = watch();
  await vi.advanceTimersByTimeAsync(1);
  expect(removePurchased).not.toHaveBeenCalled();
  expect(JSON.parse(sessionStorage.getItem(key)).cleanupPending).toBe(true);
  const resume = watch();
  await vi.advanceTimersByTimeAsync(1);
  expect(transport).toHaveBeenCalledTimes(2);
  expect(removePurchased).toHaveBeenCalledExactlyOnceWith(
    [{ key: items[0].key, quantity: 1 }],
    order,
  );
  expect(onResult).toHaveBeenCalledExactlyOnceWith('paid');
  expect(sessionStorage.getItem(key)).toBeNull();
  resume();
});

it('does not treat a paid return journal as authority after the processor reports a refund', async () => {
  vi.useFakeTimers();
  store();
  transport
    .mockResolvedValueOnce(Response.json(paid))
    .mockResolvedValueOnce(Response.json({ ...paid, status: 'partially_refunded' }));
  removePurchased.mockResolvedValueOnce(false);
  const stop = watch();
  await vi.advanceTimersByTimeAsync(1);
  stop();
  expect(onResult).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(key)).not.toBeNull();
  const resume = watch();
  await vi.advanceTimersByTimeAsync(1);
  expect(removePurchased).toHaveBeenCalledOnce();
  expect(retireInactiveOrder).toHaveBeenCalledExactlyOnceWith(
    scope,
    attempt.id,
    expect.objectContaining(attempt),
  );
  expect(onResult).toHaveBeenCalledExactlyOnceWith('partially_refunded');
  expect(sessionStorage.getItem(key)).toBeNull();
  resume();
});

const resume = (args = {}) =>
  resumeHostedCheckout({
    attempt,
    active: () => true,
    removePurchased,
    ...args,
  });

it.each(['cancelled', 'expired', 'refunded', 'partially_refunded'])(
  'retires an abandoned %s session only after a central receipt on the next submission',
  async (status) => {
    store();
    transport.mockResolvedValueOnce(Response.json({ ...paid, status }));
    expect(await resume()).toEqual({ status, order });
    expect(retireInactiveOrder).toHaveBeenCalledExactlyOnceWith(
      scope,
      attempt.id,
      expect.objectContaining(attempt),
    );
    expect(removePurchased).not.toHaveBeenCalled();
    expect(completeCheckoutAttempt).not.toHaveBeenCalled();
    expect(await resume()).toBeUndefined();
    expect(transport).toHaveBeenCalledOnce();
  },
);
it('resolves interrupted bag cleanup on resubmission even if the completed key rolled over', async () => {
  store();
  transport.mockImplementation(async () => Response.json(paid));
  removePurchased.mockResolvedValueOnce(false);
  await expect(resume()).rejects.toThrow('payment_status_unknown');
  expect(JSON.parse(sessionStorage.getItem(key)).cleanupPending).toBe(true);
  completeCheckoutAttempt.mockResolvedValueOnce(false);
  const next = { ...attempt, id: '1592d7d5-b95d-4434-858d-123456789def' };
  expect(await resume({ attempt: next })).toEqual({ status: 'paid', order });
  expect(transport).toHaveBeenCalledTimes(2);
  expect(removePurchased).toHaveBeenLastCalledWith([{ key: items[0].key, quantity: 1 }], order);
  expect(sessionStorage.getItem(key)).toBeNull();
});
it('allows same-key continuation only for a matching pending session', async () => {
  store();
  const original = sessionStorage.getItem(key);
  await expect(resume({ userId: 'member' })).rejects.toThrow('payment_scope_changed');
  expect(await resume({ attempt: { ...attempt, signature: 'a'.repeat(64) } })).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
  transport
    .mockResolvedValueOnce(Response.json(paid, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ ...paid, amountMinor: 100 }))
    .mockResolvedValueOnce(Response.json({ ...paid, status: 'unknown' }))
    .mockResolvedValueOnce(Response.json(paid))
    .mockResolvedValueOnce(Response.json({ ...paid, status: 'pending' }));
  for (let i = 0; i < 3; i++) await expect(resume()).rejects.toThrow('payment_status_unknown');
  await expect(resume({ active: () => false })).rejects.toThrow('payment_status_unknown');
  expect(await resume()).toBeUndefined();
  expect(transport).toHaveBeenCalledTimes(5);
  expect(sessionStorage.getItem(key)).toBe(original);
  expect(removePurchased).not.toHaveBeenCalled();
  expect(retireInactiveOrder).not.toHaveBeenCalled();
  expect(completeCheckoutAttempt).not.toHaveBeenCalled();
});

it('does not report a payment if consent was revoked while resuming an abandoned checkout', async () => {
  rememberHostedCheckout({ ...session, reportable: true }, attempt, items);
  initAnalytics(true);
  transport.mockResolvedValueOnce(Response.json(paid));
  const terminal = resume();
  revokeAnalyticsConsent();
  expect(await terminal).toEqual({ order, status: 'paid' });
  expect(transport).toHaveBeenCalledOnce();
  expect(removePurchased).toHaveBeenCalledOnce();
});

it('retains the original cart insertion on a paid hosted return', async () => {
  const cartGeneration = 'line:1';
  rememberHostedCheckout(session, attempt, [{ ...items[0], cartGeneration }]);
  transport.mockResolvedValueOnce(Response.json(paid));
  await resume();
  expect(removePurchased).toHaveBeenCalledExactlyOnceWith(
    [{ key: items[0].key, quantity: 1, cartGeneration }],
    order,
  );
});

it('does not redirect into a hosted session with no recoverable backup after a closed tab', () => {
  const set = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (name, value) {
    if (name.startsWith('lha-hosted-retry:')) throw Error('quota');
    set.call(this, name, value);
  });
  expect(store()).toBe(false);
  expect(transport).not.toHaveBeenCalled();
});

it.each([408, 502, 504])(
  'rechecks a lost hosted status after an intermittent HTTP %s without resubmission',
  async (status) => {
    vi.useFakeTimers();
    expect(store()).toBe(true);
    transport
      .mockResolvedValueOnce(new Response(null, { status }))
      .mockResolvedValueOnce(Response.json(paid));
    const stop = watch();
    await vi.advanceTimersByTimeAsync(1999);
    expect(removePurchased).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    stop();
    expect(transport.mock.calls.map(([path]) => path)).toEqual(
      Array(2).fill('/api/storefront?action=payment-status'),
    );
    expect(removePurchased).toHaveBeenCalledOnce();
  },
);
