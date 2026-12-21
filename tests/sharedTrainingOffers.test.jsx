import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useCommerceSetting } from '../src/hooks/useCommerceSetting';
import { trainingPrice } from '../src/utils/cartLines';
import { isTrainingCashConfigured, usePaymentSettings } from '../src/utils/payments';
import { useTrainingOffers, withTrainingOffer } from '../src/services/trainingOffers';

const program = { id: 'ot01', available: true, price: 10 };
const offers = (price) =>
  Response.json({ offers: [{ publicId: 'LHA-ONLINE-OT01', price, currency: 'USD' }] });
const busy = () => new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
const read = () => renderHook(useTrainingOffers);
const advance = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const reconnect = () => act(async () => window.dispatchEvent(new Event('online')));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shares an unfinished price read and refreshes both readers with a single poll', async () => {
  const delayed = Promise.withResolvers();
  fetch.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(offers(29));
  const bag = read();
  const page = read();
  await reconnect();
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toBe('/api/commerce-settings?view=training-offers');
  await act(async () => delayed.resolve(offers(25)));
  for (const reader of [bag, page]) {
    expect(withTrainingOffer(program, reader.result.current)).toMatchObject({
      price: 25,
      centralOffer: true,
    });
  }
  const late = read();
  expect(late.result.current).toBe(bag.result.current);
  await advance(120000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(page.result.current).toBe(bag.result.current);
  expect(withTrainingOffer(program, page.result.current).price).toBe(29);
  act(() => window.dispatchEvent(new Event('offline')));
  for (const reader of [bag, page, late]) expect(reader.result.current).toBeNull();
});

it('preserves the original 429 deadline through a route gap without keeping a timer alive', async () => {
  fetch.mockResolvedValueOnce(busy()).mockResolvedValueOnce(offers(25));
  const first = read();
  const other = read();
  await advance();
  await reconnect();
  expect(first.result.current).toBeNull();
  expect(other.result.current).toBeNull();
  expect(fetch).toHaveBeenCalledOnce();
  first.unmount();
  other.unmount();
  expect(vi.getTimerCount()).toBe(0);
  await advance(35000);
  const resumed = read();
  const sibling = read();
  await reconnect();
  await advance(24999);
  expect(fetch).toHaveBeenCalledOnce();
  await advance(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(withTrainingOffer(program, resumed.result.current).price).toBe(25);
  expect(resumed.result.current).toBe(sibling.result.current);
});

it('does not restore an exhausted retry on remount or retain an old price after the last close', async () => {
  fetch
    .mockResolvedValueOnce(offers(20))
    .mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(busy());
  const first = read();
  await advance();
  expect(withTrainingOffer(program, first.result.current).price).toBe(20);
  first.unmount();
  const second = read();
  expect(second.result.current).toBeNull();
  await advance(60000);
  expect(fetch).toHaveBeenCalledTimes(3);
  second.unmount();
  const third = read();
  await advance(60001);
  expect(fetch).toHaveBeenCalledTimes(3);
  fetch.mockResolvedValueOnce(offers(40));
  await reconnect();
  expect(withTrainingOffer(program, third.result.current).price).toBe(40);
});

it('cancels only on the final unsubscribe and ignores a late busy reply after a fresh mount', async () => {
  const old = Promise.withResolvers();
  fetch.mockReturnValueOnce(old.promise).mockResolvedValueOnce(offers(33));
  const one = read();
  const two = read();
  const signal = fetch.mock.calls[0][1].signal;
  one.unmount();
  expect(signal.aborted).toBe(false);
  two.unmount();
  expect(signal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  const resumed = read();
  await advance();
  await act(async () => old.resolve(busy()));
  await advance(60000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(withTrainingOffer(program, resumed.result.current).price).toBe(33);
});

it('drops every local price after an interrupted read, expiry or clock rollback', async () => {
  const stale = { ...program, price: 99, compareAt: 199 };
  const hidden = { centralOffer: false, price: null, compareAt: null };
  fetch.mockResolvedValueOnce(offers(30));
  const tab = read();
  expect(withTrainingOffer(stale, tab.result.current)).toMatchObject(hidden);
  await advance();
  const snapshot = tab.result.current;
  expect(withTrainingOffer(stale, snapshot)).toMatchObject({ price: 30, compareAt: null });
  const clock = Date.now();
  vi.setSystemTime(clock - 1000);
  expect(withTrainingOffer(stale, snapshot)).toMatchObject(hidden);
  vi.setSystemTime(clock);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await advance(130001);
  expect(fetch).toHaveBeenCalledOnce();
  expect(tab.result.current).toBeNull();
  expect(withTrainingOffer(stale, snapshot)).toMatchObject(hidden);
});

it('keeps published prices independent of seat availability and never shows a stale discount', () => {
  const item = {
    ...program,
    purchaseOptions: [
      { id: 'monthly', price: 20, compareAt: 50 },
      { id: 'annual', price: 100, compareAt: 125 },
    ],
  };
  const offer = {
    currency: 'USD',
    price: 30,
    tiers: { monthly: 30, annual: 100 },
    availablePeriods: ['annual'],
  };
  const view = (quote) => withTrainingOffer(item, new Map([['LHA-ONLINE-OT01', quote]]));
  expect(view(offer).purchaseOptions).toEqual([
    { id: 'monthly', price: 30, compareAt: null },
    { id: 'annual', price: 100, compareAt: 125 },
  ]);
  for (const invalid of [
    { ...offer, price: 0 },
    { ...offer, price: 0.00001 },
    { ...offer, availablePeriods: ['unknown'] },
    { ...offer, tiers: { monthly: 30 } },
  ]) {
    const result = view(invalid);
    expect(result.centralOffer).toBe(false);
    expect(result.price).toBeNull();
    expect(result.purchaseOptions.every((o) => o.price == null && o.compareAt == null)).toBe(true);
  }
  expect(
    withTrainingOffer(
      program,
      new Map([
        ['LHA-ONLINE-OT01', { ...offer, tiers: { standard: 10 }, availablePeriods: ['standard'] }],
      ]),
    ).price,
  ).toBeNull();
});

it('withdraws superseded prices from bag and detail handlers before the original quote expires', async () => {
  const reply = (price) =>
    Response.json({
      offers: [{ publicId: 'LHA-ONLINE-OT01', currency: 'USD', price, tiers: { standard: price } }],
    });
  fetch.mockResolvedValueOnce(reply(19)).mockResolvedValueOnce(reply(21));
  const tab = read();
  await advance();
  const previous = tab.result.current;
  expect(trainingPrice(program, previous)).toBe(19);
  await reconnect();
  const current = tab.result.current;
  expect(trainingPrice(program, current)).toBe(21);
  expect(withTrainingOffer(program, previous).price).toBeNull();
  expect(trainingPrice(program, previous)).toBeNull();
  tab.unmount();
  expect(trainingPrice(program, current)).toBeNull();
});

it('polls one cash grant for multiple views and revokes cached decisions on withdrawal', async () => {
  fetch
    .mockResolvedValueOnce(
      Response.json({ methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] }),
    )
    .mockResolvedValueOnce(Response.json({ methods: ['cash_on_delivery'] }));
  const bag = renderHook(usePaymentSettings),
    detail = renderHook(usePaymentSettings);
  await advance();
  const initial = detail.result.current;
  expect(isTrainingCashConfigured(initial, 'LY')).toBe(true);
  expect(bag.result.current).toBe(initial);
  expect(fetch).toHaveBeenCalledOnce();
  await advance(180000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(isTrainingCashConfigured(initial, 'LY')).toBe(false);
  expect(isTrainingCashConfigured(bag.result.current, 'LY')).toBe(false);
  expect(isTrainingCashConfigured(detail.result.current, 'LY')).toBe(false);
});

it.each([
  { price: 24, tiers: { standard: 20 } },
  { price: 0, tiers: { standard: 20 } },
  { price: 20, tiers: { standard: '20' } },
  { price: 20, tiers: Object.create({ standard: 20 }) },
])('never quotes an inconsistent, coerced or inherited tier in a restored bag %j', (quote) => {
  expect(
    trainingPrice(program, new Map([['LHA-ONLINE-OT01', { currency: 'USD', ...quote }]])),
  ).toBeNull();
});

it('isolates a one-time read without a polling grant and cancels the request when disabled', async () => {
  const parse = (value) => value.price;
  fetch
    .mockResolvedValueOnce(Response.json({ price: 25 }))
    .mockImplementationOnce(() => new Promise(() => {}));
  const read = renderHook(
    (enabled) => useCommerceSetting('training-offers', parse, null, enabled),
    { initialProps: true },
  );
  await advance();
  expect(read.result.current).toBe(25);
  await advance(250000);
  expect(fetch).toHaveBeenCalledTimes(1);
  await reconnect();
  const signal = fetch.mock.calls[1][1].signal;
  read.rerender(false);
  expect(signal.aborted).toBe(true);
  expect(read.result.current).toBeNull();
});

it('reports the actual pending read separately from an unavailable quote, including a late subscriber', async () => {
  const delayed = Promise.withResolvers();
  fetch.mockReturnValueOnce(delayed.promise);
  const pending = vi.fn();
  const early = renderHook(() => useTrainingOffers(true, pending));
  expect(early.result.current).toBeNull();
  expect(pending).toHaveBeenLastCalledWith(true);
  await act(async () => delayed.resolve(new Response(null, { status: 503 })));
  expect(early.result.current).toBeNull();
  expect(pending).toHaveBeenLastCalledWith(false);
  const second = vi.fn();
  const late = renderHook(() => useTrainingOffers(true, second));
  expect(late.result.current).toBeNull();
  expect(second).toHaveBeenLastCalledWith(false);
  expect(fetch).toHaveBeenCalledOnce();
});

it('keeps receipt-only screens off the payment reader and revokes stale grants after checkout', async () => {
  fetch.mockResolvedValueOnce(
    Response.json({ methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] }),
  );
  const hook = renderHook((active) => usePaymentSettings(undefined, active), {
    initialProps: false,
  });
  await advance();
  expect(fetch).not.toHaveBeenCalled();
  hook.rerender(true);
  await advance();
  const active = hook.result.current;
  expect(isTrainingCashConfigured(active, 'LY')).toBe(true);
  hook.rerender(false);
  expect(hook.result.current.methods).toEqual([]);
  expect(isTrainingCashConfigured(active, 'LY')).toBe(false);
  await reconnect();
  await advance(200_000);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('withholds payment methods on a first offline visit and refreshes only on reconnect', async () => {
  const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fetch.mockResolvedValueOnce(Response.json({ methods: ['bank_transfer'] }));
  const hook = renderHook(usePaymentSettings);
  await advance(200_000);
  expect(hook.result.current.methods).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  network.mockReturnValue(true);
  await reconnect();
  await advance();
  expect(hook.result.current.methods).toEqual(['bank_transfer']);
  expect(fetch).toHaveBeenCalledTimes(1);
});
