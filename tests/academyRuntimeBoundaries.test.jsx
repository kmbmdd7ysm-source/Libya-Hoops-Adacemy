import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider, useLanguage } from '../src/context/LanguageContext';
import { CookieProvider, useCookies } from '../src/context/CookieContext';
import { withTrainingOffer } from '../src/services/trainingOffers';
import { createEventRegistration } from '../src/services/eventRegistrations';
import orderGateway from '../api/order-notification';
import Newsletter from '../src/components/common/Newsletter';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState({}, '', '/');
});
let language, cookies;
function Current() {
  language = useLanguage();
  cookies = useCookies();
  return null;
}
it('uses a valid language and switches direction even when browser storage is blocked', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error('storage disabled');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('storage disabled');
  });
  render(
    <LanguageProvider>
      <Current />
    </LanguageProvider>,
  );
  expect(language.lang).toBe('en');
  act(() => language.setLang('ar'));
  expect(document.documentElement.dir).toBe('rtl');
  expect(language.t.a11y.skip).toBeTruthy();
});
it('recovers from an unrecognized stored language and rejects a non-boolean analytics choice', () => {
  localStorage.setItem('lha-language', 'old-setting');
  localStorage.setItem('lha-cookie-consent', JSON.stringify({ analytics: 'false' }));
  render(
    <LanguageProvider>
      <CookieProvider>
        <Current />
      </CookieProvider>
    </LanguageProvider>,
  );
  expect(language.lang).toBe('en');
  expect(cookies.analyticsAllowed).toBe(false);
  act(() => cookies.save(true));
  expect(cookies.analyticsAllowed).toBe(true);
  localStorage.removeItem('lha-cookie-consent');
  act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'lha-cookie-consent' })));
  expect(cookies.analyticsAllowed).toBe(false);
});
it('lets a newsletter confirmation recover from a temporary outage on remount', async () => {
  history.replaceState({}, '', '/#newsletter_action=INQ-0000001.confirm.' + 'f'.repeat(43));
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ok: true, state: 'ACTIVE' }));
  vi.stubGlobal('fetch', fetch);
  const form = () => (
    <LanguageProvider>
      <Newsletter />
    </LanguageProvider>
  );
  const first = render(form());
  await first.findByRole('alert');
  first.unmount();
  const next = render(form());
  await next.findByRole('status');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(location.hash).toBe('');
});
it('requires valid central prices for the program and every available tier', () => {
  const program = { id: 'ot12', price: 10, purchaseOptions: [{ id: 'one-month' }] };
  const offer = (price, tier) =>
    new Map([['LHA-ONLINE-OT12', { price, currency: 'USD', tiers: { 'one-month': tier } }]]);
  expect(withTrainingOffer(program, offer(-1, 10)).centralOffer).toBe(false);
  expect(withTrainingOffer(program, offer(10, -4)).centralOffer).toBe(false);
  expect(withTrainingOffer(program, offer(10, 15))).toMatchObject({
    centralOffer: true,
    purchaseOptions: [{ id: 'one-month', price: 15 }],
  });
});
it('requires a confirmed central registration contract before offering a paid event in the cart', async () => {
  const valid = {
    ok: true,
    registrationPublicId: 'LHA-EVR-0000001',
    orderPublicId: 'LH-ORD-0000001',
    status: 'PENDING',
    currencyCode: 'USD',
    price: '25.00',
  };
  const input = { customerName: 'Fixture', email: 'fixture@example.invalid' };
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  for (const patch of [
    { price: 'Infinity' },
    { currencyCode: 'LYD' },
    { registrationPublicId: 'pending' },
    { status: 'UNKNOWN' },
    { ok: 'true' },
  ]) {
    fetch.mockResolvedValueOnce(Response.json({ ...valid, ...patch }));
    await expect(createEventRegistration('ev01', input)).rejects.toThrow(
      'registration_service_unavailable',
    );
  }
  fetch.mockResolvedValueOnce(Response.json(valid));
  await expect(createEventRegistration('ev01', input)).resolves.toMatchObject({
    registration_id: valid.registrationPublicId,
    trusted_price: valid.price,
  });
});
const token = 'lha_' + 'a'.repeat(43);
function submit(scope, signedIn) {
  const req = {
    method: 'POST',
    headers: {
      origin: 'https://shop.test',
      host: 'shop.test',
      cookie: signedIn ? '__Host-lha-session=' + token : '',
    },
    body: {
      orderNumber: 'fixture',
      message: 'fixture order',
      paymentMethod: 'Cash on Delivery',
      syncPayload: {
        accountScope: scope,
        idempotencyKey: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        email: 'order@example.invalid',
        shipping: { country: 'LY' },
        items: [{ sku: 'LHA-TEE', quantity: 1 }],
      },
    },
  };
  const res = {
    code: 200,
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
  return orderGateway(req, res).then(() => res);
}
it('stops an order if the customer session changes between checkout and retry', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  expect((await submit('guest', true)).code).toBe(409);
  expect((await submit('customer-one', false)).code).toBe(409);
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(Response.json({ id: 'customer-two' }));
  expect((await submit('customer-one', true)).code).toBe(409);
  expect(fetch).toHaveBeenCalledTimes(1);
  fetch
    .mockResolvedValueOnce(Response.json({ id: 'customer-one' }))
    .mockResolvedValueOnce(Response.json({ publicId: 'LH-ORD-0000002' }));
  expect((await submit('customer-one', true)).body.orderNumber).toBe('LH-ORD-0000002');
  expect(fetch.mock.calls[2][1].headers.authorization).toBe('Bearer ' + token);
});

it('does not overwrite a newer language preference on mount and saves explicit changes immediately', () => {
  const write = vi.spyOn(Storage.prototype, 'setItem');
  render(
    <LanguageProvider>
      <Current />
    </LanguageProvider>,
  );
  expect(write.mock.calls.filter(([k]) => k === 'lha-language')).toHaveLength(0);
  act(() => {
    language.setLang('ar');
    expect(localStorage.getItem('lha-language')).toBe('ar');
  });
  expect(document.documentElement.dir).toBe('rtl');
});

it.each(['blocked', 'newer'])(
  'consumes early Arabic once with %s storage without a second toggle',
  (mode) => {
    const root = document.createElement('div');
    root.id = 'root';
    root.setAttribute('data-home-language', 'ar');
    document.body.append(root);
    try {
      if (mode === 'newer') localStorage.setItem('lha-language', 'en');
      else
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
          throw Error('blocked');
        });
      const write = vi.spyOn(Storage.prototype, 'setItem');
      render(
        <LanguageProvider>
          <Current />
        </LanguageProvider>,
      );
      expect(language.lang).toBe(mode === 'newer' ? 'en' : 'ar');
      expect(root.hasAttribute('data-home-language')).toBe(false);
      expect(write.mock.calls.filter(([key]) => key === 'lha-language')).toHaveLength(0);
    } finally {
      root.remove();
    }
  },
);
