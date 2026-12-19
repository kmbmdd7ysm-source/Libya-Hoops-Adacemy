import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import * as payments from '../src/utils/payments.js';
import * as hosted from '../src/services/hostedCheckout.js';
import * as attempts from '../src/services/checkoutSession.js';
import { trackCommerceSetting } from '../src/services/commerceSettings';
import CheckoutPage from '../src/pages/CheckoutPage.jsx';
import {
  saveCheckoutDraft,
  readCheckoutDraft,
  hasPendingCashAttempt,
} from '../src/services/checkoutSession.js';
import { readJournal } from '../src/services/cashJournal.js';
import { checkoutTermsVersion } from '../src/utils/checkoutTerms.js';

const buyer = {
  email: 'buyer@example.invalid',
  firstName: 'Test',
  lastName: 'User',
  phone: '0910000000',
  country: 'LY',
  city: 'Tripoli',
  address: 'Example 1',
};
const number = 'LH-ORD-0000701';
const receipt = {
  ok: true,
  provider: 'center-vision',
  centerVision: 'synced',
  orderNumber: number,
  centerVisionOrderPublicId: number,
};
const training = {
  type: 'training',
  id: 'ot12',
  key: 'training:ot12:three-months',
  purchaseOption: 'three-months',
  name: { en: 'Training' },
  fulfillmentType: 'digital_training',
  quantity: 1,
  price: 40,
};
const offers = new Map([
  [
    'LHA-ONLINE-OT12',
    {
      publicId: 'LHA-ONLINE-OT12',
      currency: 'USD',
      price: 15,
      tiers: { 'one-month': 15, 'three-months': 40, 'six-months': 65 },
    },
  ],
]);
let enabled, auth, mismatch, empty, cartItem, locale;
const removePurchased = vi.fn();
const transport = vi.fn();
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/context/CartContext', () => ({
  useCart: () => ({
    items: empty ? [] : [cartItem],
    subtotal: 40,
    digitalOnly: true,
    hasPhysical: false,
    inventoryMismatch: mismatch,
    removePurchased,
  }),
}));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({
    currency: 'USD',
    countryCode: 'LY',
    setCountryCode: vi.fn(),
    convert: (n) => n,
    usdToLydRate: 9,
    rateReady: true,
  }),
}));
vi.mock('../src/context/LanguageContext', async () => {
  const { translations } = await import('../src/data/translations');
  return { useLanguage: () => ({ t: translations[locale], lang: locale, pick: (o) => o[locale] }) };
});
vi.mock('../src/services/account/addressService', () => ({ listAddresses: async () => [] }));
vi.mock('../src/services/trainingOffers', async (original) => ({
  ...(await original()),
  useTrainingOffers: () => (enabled ? offers : null),
}));
vi.mock('../src/utils/payments', async (original) => ({
  ...(await original()),
  usePaymentSettings: () => ({ methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] }),
}));
vi.mock('../src/hooks/usePageTracking', () => ({ useStorefrontView: vi.fn() }));
vi.mock('../src/components/checkout/CheckoutSummary', () => ({ default: () => null }));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('fetch', transport.mockReset());
  removePurchased.mockReset();
  enabled = true;
  locale = 'en';
  mismatch = false;
  empty = false;
  cartItem = training;
  auth = { user: null, sessionConfirmed: true };
  saveCheckoutDraft(null, buyer);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});
const show = () =>
  render(
    <MemoryRouter initialEntries={['/checkout']}>
      <CheckoutPage />
    </MemoryRouter>,
  );
function submit() {
  fireEvent.click(screen.getByRole('checkbox'));
  const button = screen.getByRole('button', { name: /Place Cash Order/ });
  fireEvent.click(button);
  return button;
}
const request = (i) => JSON.parse(JSON.parse(transport.mock.calls[i][1].body).syncPayload);
it('resumes a receipt received after leaving checkout even after the original offer was withdrawn', async () => {
  const pending = Promise.withResolvers();
  transport
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(Response.json({ ...receipt, duplicate: true }));
  const page = show();
  submit();
  await waitFor(() => expect(transport).toHaveBeenCalledOnce());
  const { idempotencyKey, checkoutTerms } = request(0);
  expect(checkoutTerms).toEqual({ accepted: true, locale: 'en', version: checkoutTermsVersion });
  page.unmount();
  pending.resolve(Response.json(receipt));
  await waitFor(() => expect(readJournal('guest')[0]?.number).toBe(number));
  expect(removePurchased).not.toHaveBeenCalled();
  enabled = false;
  show();
  await screen.findByText(number);
  await waitFor(() => expect(hasPendingCashAttempt('guest')).toBe(false));
  expect(readCheckoutDraft(null)).toBeNull();
  expect(transport.mock.calls.map(([path]) => path)).toEqual([
    '/api/order-notification',
    '/api/order-notification?action=recover',
  ]);
  const retry = JSON.parse(transport.mock.calls[1][1].body);
  expect(retry.syncPayload).toMatchObject({ idempotencyKey, accountScope: 'guest' });
  expect(removePurchased).toHaveBeenCalledExactlyOnceWith(
    [expect.objectContaining({ key: training.key, quantity: 1 })],
    number,
  );
});
it('gates manual clicks after a busy response, then reuses the exact request identity', async () => {
  const clock = vi.spyOn(Date, 'now');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  transport
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '7' } }))
    .mockResolvedValueOnce(Response.json(receipt));
  show();
  const button = submit();
  await screen.findByRole('alert');
  expect(transport).toHaveBeenCalledOnce();
  fireEvent.click(button);
  await act(async () => {});
  expect(transport).toHaveBeenCalledOnce();
  expect(removePurchased).not.toHaveBeenCalled();
  clock.mockReturnValue(Date.now() + 7100);
  fireEvent.click(button);
  await screen.findByText(number);
  expect(transport).toHaveBeenCalledTimes(2);
  expect(request(1).idempotencyKey).toBe(request(0).idempotencyKey);
  expect(removePurchased).toHaveBeenCalledOnce();
});
it.each(['inventory', 'recovering', 'unconfirmed'])(
  'does not send an order with unresolved %s',
  async (block) => {
    if (block === 'inventory') mismatch = true;
    if (block === 'recovering') auth.recovering = true;
    if (block === 'unconfirmed') auth.sessionConfirmed = false;
    show();
    submit();
    await act(async () => {});
    expect(transport).not.toHaveBeenCalled();
    expect(removePurchased).not.toHaveBeenCalled();
    expect(hasPendingCashAttempt('guest')).toBe(false);
  },
);

it('keeps the journal after a lost response and changed cookie, then reads the saved order when the owner returns', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  transport
    .mockRejectedValueOnce(new TypeError('lost confirmation'))
    .mockResolvedValueOnce(
      Response.json({ ok: false, error: 'order_rejected', retryable: false }, { status: 409 }),
    )
    .mockResolvedValueOnce(Response.json({ ...receipt, duplicate: true }));
  const page = show();
  submit();
  await screen.findByRole('alert', {}, { timeout: 4000 });
  const id = request(0).idempotencyKey;
  expect(request(1).idempotencyKey).toBe(id);
  expect(readJournal('guest')[0].attempt.id).toBe(id);
  expect(removePurchased).not.toHaveBeenCalled();
  page.unmount();
  show();
  await screen.findByText(number);
  expect(transport).toHaveBeenCalledTimes(3);
  expect(transport.mock.calls[2][0]).toBe('/api/order-notification?action=recover');
  expect(JSON.parse(transport.mock.calls[2][1].body).syncPayload.idempotencyKey).toBe(id);
  await waitFor(() => expect(hasPendingCashAttempt('guest')).toBe(false));
  expect(removePurchased).toHaveBeenCalledOnce();
});
it('removes only an exactly matched inactive receipt on the original submission', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  transport.mockImplementationOnce(async () =>
    Response.json(
      {
        ok: false,
        error: 'inactive_order',
        retryable: false,
        retiredAttempt: request(0).idempotencyKey,
      },
      { status: 409 },
    ),
  );
  show();
  submit();
  await screen.findByRole('alert');
  expect(hasPendingCashAttempt('guest')).toBe(false);
  expect(removePurchased).not.toHaveBeenCalled();
});
it('keeps a re-added training plan after a lost response and a retry beyond journal expiry', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  transport
    .mockRejectedValueOnce(new TypeError('lost confirmation'))
    .mockResolvedValueOnce(Response.json({ ok: false }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ ...receipt, duplicate: true }));
  cartItem = { ...training, cartGeneration: 'initial' };
  const page = show();
  submit();
  await screen.findByRole('alert', {}, { timeout: 4000 });
  const id = request(0).idempotencyKey;
  expect(request(1).idempotencyKey).toBe(id);
  page.unmount();
  sessionStorage.clear();
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1800001);
  expect(hasPendingCashAttempt('guest')).toBe(false);
  cartItem = { ...training, cartGeneration: 'readded' };
  saveCheckoutDraft(null, buyer);
  show();
  submit();
  await screen.findByText(number);
  expect(request(2).idempotencyKey).toBe(id);
  expect(transport.mock.calls[2][1].body).not.toContain('readded');
  expect(removePurchased).toHaveBeenCalledExactlyOnceWith(
    [expect.objectContaining({ key: training.key, cartGeneration: 'initial' })],
    number,
  );
  await waitFor(() => expect(hasPendingCashAttempt('guest')).toBe(false));
});
it('receives the local sender completion after the signed-in owner returns before the receipt arrives', async () => {
  auth.user = { id: 'buyer', email: buyer.email };
  saveCheckoutDraft('buyer', buyer);
  const pending = Promise.withResolvers();
  transport
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(Response.json({ ...receipt, duplicate: true }));
  const page = show();
  submit();
  await waitFor(() => expect(transport).toHaveBeenCalledOnce());
  page.unmount();
  const returned = show();
  await act(async () => {});
  expect(transport).toHaveBeenCalledOnce();
  pending.resolve(Response.json(receipt));
  await screen.findByText(number);
  expect(transport).toHaveBeenCalledTimes(2);
  expect(transport.mock.calls[1][0]).toBe('/api/order-notification?action=recover');
  expect(JSON.parse(transport.mock.calls[1][1].body).syncPayload.accountScope).toBe('buyer');
  await waitFor(() => expect(hasPendingCashAttempt('buyer')).toBe(false));
  expect(removePurchased).toHaveBeenCalledOnce();
  returned.unmount();
});
it('preserves a newer contact entered while a successful cash write is in flight without stale navigation', async () => {
  const pending = Promise.withResolvers();
  transport.mockReturnValueOnce(pending.promise);
  show();
  submit();
  await waitFor(() => expect(transport).toHaveBeenCalledOnce());
  fireEvent.change(document.querySelector('[autocomplete=address-line1]'), {
    target: { value: 'New destination' },
  });
  pending.resolve(Response.json(receipt));
  await waitFor(() => expect(hasPendingCashAttempt('guest')).toBe(false));
  expect(screen.queryByText(number)).toBeNull();
  expect(readCheckoutDraft(null)?.address).toBe('New destination');
  expect(removePurchased).toHaveBeenCalledOnce();
});
it.each([false, true])(
  'does not erase a new saved draft during a slow debit, recovered=%s',
  async (recovered) => {
    const debit = Promise.withResolvers();
    removePurchased.mockReturnValueOnce(debit.promise);
    const pending = Promise.withResolvers();
    transport
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(Response.json({ ...receipt, duplicate: true }));
    const page = show();
    submit();
    await waitFor(() => expect(transport).toHaveBeenCalledOnce());
    if (recovered) page.unmount();
    pending.resolve(Response.json(receipt));
    if (recovered) {
      await waitFor(() => expect(readJournal('guest')[0]?.number).toBe(number));
      show();
    }
    await waitFor(() => expect(removePurchased).toHaveBeenCalledOnce());
    saveCheckoutDraft(null, { ...buyer, city: 'New city' });
    debit.resolve(true);
    await waitFor(() => expect(hasPendingCashAttempt('guest')).toBe(false));
    expect(readCheckoutDraft(null)?.city).toBe('New city');
  },
);
it('abandons an in-flight receipt read on an intervening draft edit', async () => {
  const first = Promise.withResolvers(),
    pending = Promise.withResolvers();
  transport.mockReturnValueOnce(first.promise).mockReturnValueOnce(pending.promise);
  const page = show();
  submit();
  await waitFor(() => expect(transport).toHaveBeenCalledOnce());
  page.unmount();
  first.resolve(Response.json(receipt));
  await waitFor(() => expect(readJournal('guest')[0]?.number).toBe(number));
  show();
  await waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
  fireEvent.change(document.querySelector('[autocomplete=address-line1]'), {
    target: { value: 'Different recipient' },
  });
  await act(async () => {
    pending.resolve(Response.json({ ...receipt, duplicate: true }));
  });
  expect(transport.mock.calls[1][1].signal.aborted).toBe(true);
  expect(removePurchased).not.toHaveBeenCalled();
  expect(screen.queryByText(number)).toBeNull();
  expect(readCheckoutDraft(null)?.address).toBe('Different recipient');
  expect(hasPendingCashAttempt('guest')).toBe(true);
});

it('recovers an outstanding receipt after restart between an emptying debit and final ID retirement', async () => {
  const interrupted = Promise.withResolvers();
  removePurchased.mockReturnValueOnce(interrupted.promise).mockResolvedValueOnce(undefined);
  transport
    .mockResolvedValueOnce(Response.json(receipt))
    .mockResolvedValueOnce(Response.json({ ...receipt, duplicate: true }));
  const page = show();
  submit();
  await waitFor(() => expect(removePurchased).toHaveBeenCalledOnce());
  page.unmount();
  // The prior cart write is durable but its acknowledgement never arrived.
  empty = true;
  show();
  await screen.findByText(number);
  await waitFor(() => expect(hasPendingCashAttempt('guest')).toBe(false));
  expect(removePurchased.mock.calls.map(([, reference]) => reference)).toEqual([number, number]);
  expect(transport.mock.calls.map(([path]) => path)).toEqual([
    '/api/order-notification',
    '/api/order-notification?action=recover',
  ]);
  expect(readCheckoutDraft(null)).toBeNull();
  interrupted.resolve(false);
});

it.each([false, true])(
  'verifies the owner through the real form after tab loss with an empty bag (offline on return %s)',
  async (offline) => {
    const interrupted = Promise.withResolvers();
    removePurchased.mockReturnValueOnce(interrupted.promise).mockResolvedValueOnce(undefined);
    transport.mockResolvedValueOnce(Response.json(receipt));
    if (offline) transport.mockRejectedValueOnce(new TypeError('offline'));
    transport.mockResolvedValueOnce(Response.json({ ...receipt, duplicate: true }));
    const page = show();
    submit();
    await waitFor(() => expect(removePurchased).toHaveBeenCalledOnce());
    const original = request(0).idempotencyKey;
    page.unmount();
    empty = true;
    sessionStorage.clear();
    show();
    expect(transport).toHaveBeenCalledOnce();
    expect(screen.queryByText(number)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Checkout as Guest' }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Place Cash Order/ })).toBeNull();
    const update = (name, value) =>
      fireEvent.change(document.querySelector('[autocomplete=' + name + ']'), {
        target: { value },
      });
    for (const [name, value] of Object.entries({
      email: buyer.email,
      tel: buyer.phone,
      'given-name': buyer.firstName,
      'family-name': buyer.lastName,
      'address-level2': buyer.city,
      'address-line1': 'Wrong address',
    }))
      update(name, value);
    const check = () => fireEvent.click(screen.getByRole('button', { name: 'Track Order' }));
    check();
    await screen.findByRole('alert');
    expect(transport).toHaveBeenCalledOnce();
    expect(screen.queryByText(number)).toBeNull();
    update('address-line1', buyer.address);
    check();
    if (offline) {
      await waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
      await screen.findByRole('alert');
      expect(hasPendingCashAttempt('guest')).toBe(true);
      check();
    }
    await screen.findByText(number);
    await waitFor(() => expect(hasPendingCashAttempt('guest')).toBe(false));
    expect(removePurchased.mock.calls.map(([, reference]) => reference)).toEqual([number, number]);
    for (const [url, options] of transport.mock.calls.slice(1)) {
      expect(url).toBe('/api/order-notification?action=recover');
      expect(JSON.parse(options.body).syncPayload.idempotencyKey).toBe(original);
    }
    expect(transport).toHaveBeenCalledTimes(offline ? 3 : 2);
    expect(readCheckoutDraft(null)).toBeNull();
    interrupted.resolve(false);
  },
);

it.each(['no locks', 'no storage'])(
  'blocks an irreversible order when the database and shared claim fail (%s)',
  async (mode) => {
    vi.stubGlobal('indexedDB', undefined);
    if (mode === 'no storage') {
      vi.stubGlobal('navigator', { locks: { request: async (_, __, f) => f() } });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw Error('storage denied');
      });
    }
    show();
    submit();
    await screen.findByRole('alert');
    expect(transport).not.toHaveBeenCalled();
    expect(removePurchased).not.toHaveBeenCalled();
  },
);

it('requires fresh acceptance before submitting checkout in a different policy language', async () => {
  const rerender = show().rerender;
  const change = (lang) => {
    locale = lang;
    rerender(
      <MemoryRouter initialEntries={['/checkout']}>
        <CheckoutPage />
      </MemoryRouter>,
    );
  };
  const agree = () => fireEvent.click(screen.getByRole('checkbox'));
  agree();
  change('ar');
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  change('en');
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  change('ar');
  transport.mockResolvedValueOnce(Response.json(receipt));
  const submitCash = () =>
    fireEvent.click(screen.getByRole('button', { name: /تأكيد الطلب نقداً/ }));
  submitCash();
  expect(screen.getByRole('checkbox')).toHaveAttribute('aria-invalid', 'true');
  expect(transport).not.toHaveBeenCalled();
  agree();
  submitCash();
  await screen.findByText(number);
  expect(request(0).checkoutTerms).toEqual({
    version: checkoutTermsVersion,
    accepted: true,
    locale: 'ar',
  });
  await waitFor(() => expect(hasPendingCashAttempt('guest')).toBe(false));
});

it('does not place a training order when its quote expires during the attempt lock', async () => {
  const started = Promise.withResolvers(),
    release = Promise.withResolvers();
  const claim = attempts.checkoutAttempt;
  vi.spyOn(attempts, 'checkoutAttempt').mockImplementationOnce(async (...args) => {
    const attempt = await claim(...args);
    started.resolve();
    await release.promise;
    return attempt;
  });
  transport.mockResolvedValueOnce(Response.json(receipt));
  trackCommerceSetting(offers, 300000);
  try {
    show();
    submit();
    await started.promise;
    trackCommerceSetting(offers, 0);
    await act(async () => release.resolve());
    expect(transport).not.toHaveBeenCalled();
    expect(removePurchased).not.toHaveBeenCalled();
    expect(hasPendingCashAttempt('guest')).toBe(false);
  } finally {
    trackCommerceSetting(offers, 300000);
  }
});

it('rechecks the hosted payment grant after resolving an earlier attempt', async () => {
  const grant = { methods: ['international_card'] };
  trackCommerceSetting(grant, 300000);
  vi.spyOn(payments, 'usePaymentSettings').mockReturnValue(grant);
  const checked = Promise.withResolvers();
  const resume = vi.spyOn(hosted, 'resumeHostedCheckout').mockImplementationOnce(async () => {
    trackCommerceSetting(grant, 0);
    checked.resolve();
    return null;
  });
  show();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: /Pay Now/ }));
  await act(async () => checked.promise);
  expect(resume).toHaveBeenCalledOnce();
  expect(transport).not.toHaveBeenCalled();
  expect(removePurchased).not.toHaveBeenCalled();
});
