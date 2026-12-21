import { useEffect } from 'react';
import { useCatalogInventory } from '../src/hooks/useCatalogInventory';
import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import {
  act,
  renderHook,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AddressesSection from '../src/components/account/AddressesSection';
import CheckoutPage from '../src/pages/CheckoutPage';
import { customerRequest } from '../src/services/customer';
import { translations } from '../src/data/translations';
import * as attempts from '../src/services/checkoutSession';
import * as recovery from '../src/services/cashRecovery';
import * as hosted from '../src/services/hostedCheckout';
import * as payments from '../src/utils/payments';

const state = vi.hoisted(() => ({}));
vi.mock('../src/services/customer', () => ({ customerRequest: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => state.auth }));
vi.mock('../src/context/CartContext', () => ({ useCart: () => state.bag }));
vi.mock('../src/context/CommerceContext', () => ({ useCommerce: () => state.commerce }));
vi.mock('../src/context/LanguageContext', () => ({ useLanguage: () => state.language }));
vi.mock('../src/hooks/usePageTracking', () => ({ useStorefrontView: vi.fn() }));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));
vi.mock('../src/components/checkout/CheckoutSummary', () => ({ default: () => null }));
vi.mock('../src/utils/payments', async (original) => ({
  ...(await original()),
  usePaymentSettings: () => state.grant,
}));
vi.mock('../src/services/trainingOffers', async (original) => ({
  ...(await original()),
  useTrainingOffers(enabled, setPending) {
    useEffect(() => setPending?.(false), [setPending]);
    return state.offers;
  },
}));

const buyer = { id: 'buyer', email: 'buyer@example.test' };
const order = 'LH-ORD-1000123';
const home = {
  id: 'home',
  label: 'Home',
  first_name: 'Example',
  last_name: 'Player',
  address_line_1: 'Test street',
  address_line_2: 'Floor 1',
  phone: '0910000000',
  city: 'Tripoli',
  country: 'LY',
  is_default: true,
  updated_at: '2026-12-10T10:00:00.000Z',
};
const other = {
  ...home,
  id: 'work',
  label: 'Work',
  address_line_1: 'Work street',
  city: 'Benghazi',
  is_default: false,
};
const draft = {
  email: buyer.email,
  firstName: home.first_name,
  lastName: home.last_name,
  address: home.address_line_1,
  city: home.city,
  country: home.country,
  phone: home.phone,
};
const gear = {
  id: 'test-shirt',
  type: 'product',
  sku: 'LHA-TEST-M',
  key: 'gear:shirt:M',
  size: 'M',
  color: 'blue',
  name: { en: 'Shirt', ar: 'قميص' },
  price: 80,
  quantity: 1,
};
const course = {
  id: 'ot01',
  type: 'training',
  fulfillmentType: 'digital_training',
  key: 'training:ot01:default',
  name: { en: 'Training', ar: 'تدريب' },
  price: 20,
  quantity: 1,
};
const conflict = Object.assign(new Error('changed'), { status: 409 });
const offline = new Error('failed to fetch');
const button = (name) => screen.getByRole('button', { name });
const click = async (name) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const change = (field, value) => fireEvent.change(field, { target: { value } });
const field = (name) => document.getElementById('address-' + name);
const submit = async () =>
  act(async () => {
    fireEvent.submit(document.querySelector('form'));
  });
const preference = () => screen.getByRole('checkbox');
const record = (i) => customerRequest.mock.calls[i][1];
const language = (lang) => {
  state.language = {
    lang,
    dir: lang === 'ar' ? 'rtl' : 'ltr',
    pick: (value) => value?.[lang],
    t: translations[lang],
  };
};
function addresses(userId = buyer.id) {
  return (
    <AddressesSection
      initialCountry="LY"
      userId={userId}
      language={state.language.lang}
      pick={state.language.pick}
    />
  );
}
const choose = (id, country) => {
  fireEvent.click(document.getElementById(id));
  fireEvent.click(document.getElementById(id + '-option-' + country));
};
function Route() {
  state.location = useLocation();
  return state.location.pathname === '/checkout' ? <CheckoutPage /> : null;
}
function checkout(receipt) {
  const route = () => (
    <MemoryRouter initialEntries={[{ pathname: '/checkout', state: { receipt } }]}>
      <Route />
    </MemoryRouter>
  );
  const ui = render(route());
  return () => ui.rerender(route());
}
const readDraft = () => attempts.readCheckoutDraft(state.auth.user?.id);
const paidTraining = () => {
  state.bag = {
    ...state.bag,
    items: [course],
    subtotal: 20,
    digitalOnly: true,
    hasPhysical: false,
  };
  state.grant = { methods: ['international_card'] };
  attempts.saveCheckoutDraft(null, draft);
};
beforeEach(() => {
  language('en');
  state.auth = { user: null, sessionConfirmed: true };
  state.commerce = {
    countryCode: 'LY',
    currency: 'USD',
    convert: (n) => n,
    setCountryCode: vi.fn(),
    rateReady: true,
    usdToLydRate: 9,
  };
  state.bag = {
    items: [gear],
    subtotal: 80,
    digitalOnly: false,
    hasPhysical: true,
    removePurchased: vi.fn(),
  };
  state.grant = { methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] };
  state.offers = new Map([
    [
      'LHA-ONLINE-OT01',
      { publicId: 'LHA-ONLINE-OT01', currency: 'USD', price: 20, tiers: { standard: 20 } },
    ],
  ]);
  customerRequest.mockReset().mockResolvedValue([]);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(offline));
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

it('reloads an interrupted address read and ignores an abandoned owner’s failure', async () => {
  const pending = Promise.withResolvers();
  customerRequest
    .mockReturnValueOnce(pending.promise)
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce([home]);
  const ui = render(addresses('first'));
  ui.rerender(addresses('second'));
  await screen.findByRole('alert');
  expect(record(0).signal.aborted).toBe(true);
  await click('Retry');
  expect(record(2).userId).toBe('second');
  await act(async () => pending.reject(offline));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('article')).toHaveTextContent('Floor 1');
});

it('focuses the first invalid address field, keeps unrelated errors and enforces the chosen country', async () => {
  render(addresses());
  await screen.findByText('No saved addresses');
  await click('Add address');
  expect(preference()).toBeChecked();
  await submit();
  await waitFor(() => expect(field('firstName')).toHaveFocus());
  expect(field('firstName')).toHaveAccessibleDescription('Required');
  change(field('firstName'), ' Test ');
  expect(field('firstName')).toHaveAttribute('aria-invalid', 'false');
  expect(field('lastName')).toHaveAccessibleDescription('Required');
  for (const [key, value] of [
    ['lastName', 'Buyer'],
    ['addressLine1', 'Sample'],
    ['city', 'Test city'],
  ])
    change(field(key), value);
  choose('address-country', 'US');
  await submit();
  expect(field('region')).toHaveAccessibleDescription('Required');
  expect(field('postalCode')).toHaveAccessibleDescription('Required');
  change(field('region'), 'NY');
  change(field('postalCode'), 'invalid');
  await submit();
  expect(field('postalCode')).toHaveAccessibleDescription('Check this value.');
  expect(customerRequest).toHaveBeenCalledOnce();
  choose('address-country', 'LY');
  expect(field('postalCode')).toBeNull();
  await click('Cancel');
  await waitFor(() => expect(button('Add address')).toHaveFocus());
  expect(screen.getByText('No saved addresses')).toBeVisible();
});

it('sends an explicit default selection against the visible revision and prevents a queued duplicate save', async () => {
  const gate = Promise.withResolvers();
  customerRequest.mockResolvedValueOnce([home]).mockReturnValueOnce(gate.promise);
  render(addresses());
  expect((await screen.findByText('Home')).closest('strong')).toHaveTextContent(/^Home · Default$/);
  await click('Add address');
  expect(preference()).not.toBeChecked();
  fireEvent.click(preference());
  for (const key of ['firstName', 'lastName', 'addressLine1', 'city'])
    change(field(key), 'Example');
  await submit();
  await submit();
  expect(customerRequest).toHaveBeenCalledTimes(2);
  const { body } = record(1);
  expect(body).toMatchObject({
    create: true,
    op: 'save',
    expectedDefaultId: home.id,
    value: { is_default: true, country: 'LY' },
  });
  const saved = { ...body.value, id: body.id };
  customerRequest.mockResolvedValueOnce([saved, { ...home, is_default: false }]);
  await act(async () => gate.resolve(saved));
  expect(screen.getByText('Address saved.')).toBeVisible();
  expect(screen.getAllByRole('article')[0]).toHaveTextContent('Home · Default');
  expect(button('Add address')).toHaveAttribute('aria-expanded', 'false');
});

it.each([offline, conflict])(
  'never promotes a stale or unconfirmed default and rebinds a retry after failure %#',
  async (error) => {
    const next = { ...other, updated_at: '2026-12-12T10:24:00.000Z' };
    const records = error === conflict ? [home, next] : [home, other];
    customerRequest.mockResolvedValueOnce([home, other]).mockRejectedValueOnce(error);
    if (error === conflict) customerRequest.mockResolvedValueOnce(records);
    customerRequest.mockResolvedValueOnce([
      { ...home, is_default: false },
      { ...records[1], is_default: true },
    ]);
    render(addresses());
    await screen.findByText('Work');
    await click('Set default');
    expect(screen.getByText('Home').closest('strong')).toHaveTextContent(/^Home · Default$/);
    expect(screen.getByText('Home')).toBeVisible();
    expect(screen.queryByText('Default address updated.')).toBeNull();
    expect(record(1).body).toEqual({
      op: 'default',
      id: 'work',
      expectedUpdatedAt: other.updated_at,
      expectedDefaultId: home.id,
    });
    await click('Set default');
    expect(screen.getByText('Work').closest('strong')).toHaveTextContent(/^Work · Default$/);
    expect(screen.getByText('Work')).toBeVisible();
    expect(screen.getByText('Default address updated.')).toBeVisible();
    expect(customerRequest.mock.lastCall[1].body.expectedUpdatedAt).toBe(records[1].updated_at);
  },
);

it('requires confirmation before deletion, reloads a conflict and closes an edited address only once deleted', async () => {
  const updated = { ...home, updated_at: '2026-12-11T00:11:12.000Z' };
  customerRequest
    .mockResolvedValueOnce([home])
    .mockRejectedValueOnce(conflict)
    .mockResolvedValueOnce([updated])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([]);
  render(addresses());
  await screen.findByText('Edit');
  await click('Edit');
  fireEvent.click(preference());
  change(field('city'), 'Unsaved');
  await click('Delete');
  const dialog = screen.getByRole('dialog', { name: 'Delete this address?' });
  expect(dialog).toHaveTextContent('Home · Test street · Tripoli');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(customerRequest).toHaveBeenCalledOnce();
  await click('Delete');
  await click('Delete address');
  expect(record(1).body).toEqual({
    op: 'delete',
    id: home.id,
    expectedUpdatedAt: home.updated_at,
    expectedDefaultId: home.id,
  });
  expect(field('city')).toHaveValue('Unsaved');
  expect(screen.queryByText('Address deleted.')).toBeNull();
  await click('Delete');
  await click('Delete address');
  expect(record(3).body.expectedUpdatedAt).toBe(updated.updated_at);
  expect(field('city')).toBeNull();
  expect(screen.getByText('Address deleted.')).toBeVisible();
  expect(button('Add address')).toHaveFocus();
});

it('retains a partially saved address ID on a default assignment error and retries as an edit', async () => {
  customerRequest
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(Object.assign(new Error('default failed'), { savedId: 'saved' }));
  render(addresses());
  await screen.findByText('No saved addresses');
  await click('Add address');
  for (const key of ['firstName', 'lastName', 'addressLine1', 'city'])
    change(field(key), 'Example');
  await submit();
  expect(screen.getByText(/Address saved. Try setting it as default again./)).toBeVisible();
  customerRequest.mockImplementationOnce(async (_, options) => ({
    ...options.body.value,
    id: options.body.id,
  }));
  await submit();
  expect(record(2).body).toMatchObject({ op: 'save', id: 'saved', create: false });
  expect(screen.getByText('Address saved.')).toBeVisible();
});

it.each([
  ['Sign In', '?returnTo=%2Fcheckout'],
  ['Create Account', '?mode=signup&returnTo=%2Fcheckout'],
])(
  'starts an explicit guest cart handoff from %s without any private checkout state in the URL',
  (name, search) => {
    checkout();
    fireEvent.click(screen.getByRole('link', { name }));
    expect(state.location).toMatchObject({ pathname: '/account', search, hash: '' });
    expect(JSON.parse(sessionStorage.getItem('lha-checkout-sign-in'))).toBeGreaterThan(Date.now());
    expect(fetch).not.toHaveBeenCalled();
  },
);

it('offers an empty-bag destination and reopens only the confirmed receipt belonging to this scope', () => {
  state.bag = { ...state.bag, items: [], subtotal: 0, hasPhysical: false };
  const refresh = checkout({ number: order, scope: buyer.id });
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(document.querySelector('a[href="/shop"]')).toBeInTheDocument();
  expect(state.location.pathname).toBe('/checkout');
  state.auth.user = buyer;
  refresh();
  expect(state.location.pathname).toBe('/order-tracking/' + order);
  expect(fetch).not.toHaveBeenCalled();
});

it('restores the original physical address for the matching owner and filters unsupported destinations', async () => {
  state.auth.user = buyer;
  const previous = Promise.withResolvers();
  customerRequest.mockReturnValueOnce(previous.promise).mockResolvedValueOnce([
    { ...home, country: 'unknown' },
    {
      ...other,
      address_line_1: null,
      address_line_2: null,
      line1: 'Other street',
      line2: 'Unit 2',
      region: 'Region',
      postal_code: '123',
      country: 'US',
    },
  ]);
  const refresh = checkout();
  state.auth.user = { id: 'new-owner', email: 'new@example.test' };
  refresh();
  const picker = await screen.findByLabelText('Saved address');
  expect(picker.options).toHaveLength(2);
  expect(readDraft()).toMatchObject({
    address: 'Other street',
    apartment: 'Unit 2',
    email: 'new@example.test',
    country: 'US',
  });
  await act(async () => previous.resolve([home]));
  expect(picker).toHaveValue(other.id);
  expect(readDraft().address).toBe('Other street');
  change(picker, '');
  expect(readDraft()).toMatchObject({
    address: '',
    apartment: '',
    state: '',
    postal: '',
    city: '',
  });
  expect(screen.getByRole('link', { name: 'Change or add address' })).toHaveAttribute(
    'href',
    '/account?section=addresses&returnTo=%2Fcheckout',
  );
});

it('keeps manual checkout usable if address loading fails, including failure after switching owners', async () => {
  state.auth.user = buyer;
  const pending = Promise.withResolvers();
  customerRequest.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(offline);
  const refresh = checkout();
  state.auth.user = { id: 'second', email: 'second@example.test' };
  refresh();
  await act(async () => pending.reject(offline));
  expect(screen.queryByLabelText('Saved address')).toBeNull();
  change(document.querySelector('[autocomplete=address-line1]'), 'New destination');
  expect(readDraft()).toMatchObject({ email: 'second@example.test', address: 'New destination' });
  expect(attempts.readCheckoutDraft(buyer.id).address).toBe('');
  expect(fetch).not.toHaveBeenCalled();
});

it('focuses invalid guest contact, flags foreign requirements and disallows a shipping quote outside Libya', async () => {
  state.grant = { methods: ['cash_on_delivery', 'international_card'] };
  checkout();
  await click('Continue as guest');
  const email = document.querySelector('[type=email]');
  await waitFor(() => expect(email).toHaveFocus());
  await submit();
  expect(email).toHaveAttribute('aria-invalid', 'true');
  expect(preference()).toHaveAttribute('aria-invalid', 'true');
  change(email, buyer.email);
  choose('checkout-country', 'US');
  expect(screen.getByText(/cannot deliver outside Libya/i)).toBeVisible();
  expect(document.querySelectorAll('a[href="/contact"]')).toHaveLength(1);
  expect(screen.queryByRole('radio', { name: /Online payment/ })).toBeNull();
  expect(document.querySelector('button[type=submit]')).toBeDisabled();
  expect(screen.queryByRole('radio', { name: /Cash on Delivery/ })).toBeNull();
  await submit();
  for (const name of ['address-level1', 'postal-code']) {
    const input = document.querySelector('[autocomplete=' + name + ']');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toBeRequired();
  }
  choose('checkout-country', 'TN');
  expect(screen.queryByText(/Cash payment was removed/i)).toBeNull();
  expect(readDraft().country).toBe('TN');
  expect(fetch).not.toHaveBeenCalled();
});

it.each(['en', 'ar'])(
  'removes foreign postal fields when entering Libya and sends only the current destination to Center (%s)',
  async (lang) => {
    language(lang);
    state.bag.items = [gear, course];
    state.bag.subtotal = 100;
    attempts.saveCheckoutDraft(null, { ...draft, country: 'US', state: 'NY', postal: '12345' });
    fetch.mockResolvedValueOnce(
      Response.json({
        ok: true,
        provider: 'center-vision',
        centerVision: 'synced',
        orderNumber: order,
        centerVisionOrderPublicId: order,
      }),
    );
    checkout();
    expect(document.querySelector('[autocomplete=postal-code]')).toHaveValue('12345');
    choose('checkout-country', 'LY');
    expect(document.querySelector('[autocomplete=postal-code]')).toBeNull();
    expect(readDraft()).toMatchObject({
      country: 'LY',
      state: '',
      postal: '',
      address: draft.address,
      phone: draft.phone,
    });
    fireEvent.click(preference());
    await submit();
    await screen.findByText(order);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toBe('/api/order-notification');
    const payload = JSON.parse(JSON.parse(fetch.mock.calls[0][1].body).syncPayload);
    expect(payload).toMatchObject({
      accountScope: 'guest',
      currency: 'USD',
      paymentMethod: 'cash_on_delivery',
      shipping: { country: 'LY', state: '', postal: '', locale: lang },
      items: [
        { type: 'product', sku: gear.sku, quantity: 1 },
        { type: 'training', unitPrice: 20, purchaseOption: null },
      ],
    });
    await waitFor(() => expect(state.bag.removePurchased).toHaveBeenCalledOnce());
  },
);

it.each(['en', 'ar'])(
  'guards both cash checkout and the draft after a coordination failure (%s)',
  async (lang) => {
    language(lang);
    attempts.saveCheckoutDraft(null, draft);
    const reserve = vi
      .spyOn(attempts, 'checkoutAttempt')
      .mockResolvedValueOnce({ uncoordinated: true });
    checkout();
    fireEvent.click(preference());
    await submit();
    expect(reserve).toHaveBeenCalledOnce();
    expect(screen.getByRole('alert')).toHaveTextContent(
      lang === 'en' ? /could not save your cash/i : /تعذر حفظ طلب الدفع/,
    );
    expect(readDraft()).toMatchObject(draft);
    expect(fetch).not.toHaveBeenCalled();
    expect(state.bag.removePurchased).not.toHaveBeenCalled();
  },
);

it('removes a mixed checkout when training is unquoted without silently substituting a physical-only order', () => {
  state.bag.items = [gear, course];
  state.bag.subtotal = 100;
  state.offers = null;
  checkout();
  expect(screen.getByText(/to order gear separately/i)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Edit your bag' })).toHaveAttribute('href', '/cart');
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(state.bag.removePurchased).not.toHaveBeenCalled();
});

it.each([
  ['cancelled', '/checkout/cancelled'],
  ['expired', '/checkout/cancelled'],
  ['paid', '/order-tracking/' + order],
])('resumes a %s hosted order instead of authorizing a duplicate payment', async (status, path) => {
  paidTraining();
  const resume = vi.spyOn(hosted, 'resumeHostedCheckout').mockResolvedValueOnce({ order, status });
  const start = vi.spyOn(payments, 'createCheckoutSession');
  checkout();
  fireEvent.click(preference());
  await submit();
  await waitFor(() => expect(state.location.pathname).toBe(path));
  expect(state.location.search).toBe(status === 'paid' ? '' : '?ref=' + order);
  expect(resume).toHaveBeenCalledOnce();
  expect(start).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it.each(['failed', 'unconfirmed', 'changed draft', 'ready'])(
  'opens only a durably recoverable hosted session for the original checkout (%s)',
  async (scenario) => {
    paidTraining();
    // Same-document fragment stands in for the merchant navigation. No
    // browser or request leaves this isolated checkout.
    const start = vi.spyOn(payments, 'createCheckoutSession');
    const pending = Promise.withResolvers();
    start.mockReturnValueOnce(pending.promise);
    checkout();
    fireEvent.click(preference());
    await submit();
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    const payload = start.mock.calls[0][0];
    expect(payload).toMatchObject({
      method: 'international_card',
      country: 'LY',
      expectedSubtotal: 20,
      quotedTotal: 20,
      shippingTotal: 0,
      shipping: null,
      accountScope: 'guest',
      items: [{ id: 'ot01', quantity: 1, unitPrice: 20 }],
      checkoutTerms: { accepted: true },
    });
    if (scenario === 'changed draft')
      change(document.querySelector('input[type=email]'), 'edited@example.test');
    await act(async () => {
      if (scenario === 'failed') pending.reject(offline);
      else
        pending.resolve({
          url: '#simulated-merchant',
          sessionId: scenario === 'unconfirmed' ? 'invalid' : order,
        });
    });
    const stored = sessionStorage.getItem('lha-hosted-checkout:guest:' + order);
    if (scenario === 'ready') {
      expect(window.location.hash).toBe('#simulated-merchant');
      expect(JSON.parse(stored)).toMatchObject({
        order,
        amountMinor: 2000,
        attempt: { id: payload.idempotencyKey },
      });
      expect(stored).not.toContain(buyer.email);
      expect(stored).not.toContain('simulated-merchant');
    } else {
      expect(stored).toBeNull();
      expect(window.location.hash).toBe('');
      if (scenario === 'changed draft') expect(readDraft().email).toBe('edited@example.test');
      else expect(screen.getByRole('alert')).toHaveTextContent(/could not open secure payment/i);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(state.bag.removePurchased).not.toHaveBeenCalled();
  },
);

it('does not run a queued address deletion while an edit is awaiting its receipt', async () => {
  const gate = Promise.withResolvers();
  customerRequest.mockResolvedValueOnce([home]).mockReturnValueOnce(gate.promise);
  render(addresses());
  await screen.findByText('Edit');
  await click('Edit');
  await click('Delete');
  await submit();
  expect(record(1).body).toMatchObject({ op: 'save', create: false, id: home.id });
  await click('Delete address');
  expect(customerRequest).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('dialog')).toBeVisible();
  await act(async () => gate.reject(offline));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(field('city')).toHaveValue(home.city);
  expect(screen.getByRole('status')).toHaveTextContent(/could not be reached/);
});

it('does not guess a country while editing an incomplete legacy address', async () => {
  customerRequest.mockResolvedValueOnce([{ id: 'legacy', country: 'ZZ' }]);
  render(addresses());
  await screen.findByText('Edit');
  await click('Edit');
  expect(field('label')).toHaveValue('Home');
  await submit();
  expect(screen.getByText('Select a valid country.')).toBeVisible();
  expect(field('country')).toHaveAttribute('aria-describedby', 'address-country-error');
  for (const name of ['firstName', 'lastName', 'city', 'addressLine1'])
    expect(field(name)).toHaveAccessibleDescription('Required');
  expect(customerRequest).toHaveBeenCalledOnce();
});
it('shows Arabic address values and avoids success on an unacknowledged delete', async () => {
  language('ar');
  customerRequest
    .mockResolvedValueOnce([{ ...home, region: 'منطقة', city: 'طرابلس' }])
    .mockRejectedValueOnce(offline);
  render(addresses());
  await screen.findByText('تعديل');
  expect(screen.getByRole('article')).toHaveTextContent('طرابلس، منطقة');
  await click('إضافة عنوان');
  expect(field('label')).toHaveValue('المنزل');
  await click('إلغاء');
  await click('حذف');
  await click('حذف العنوان');
  expect(screen.queryByText('تم حذف العنوان.')).toBeNull();
  expect(screen.getByRole('article')).toHaveTextContent('طرابلس');
  expect(customerRequest).toHaveBeenCalledTimes(2);
});

it('leaves an unrelated address edit open after deleting another destination', async () => {
  customerRequest
    .mockResolvedValueOnce([home, other])
    .mockResolvedValueOnce([home])
    .mockResolvedValueOnce([home]);
  render(addresses());
  await screen.findByText('Work');
  const [first, second] = screen.getAllByRole('article');
  fireEvent.click(within(first).getByText('Edit'));
  change(field('city'), 'New Tripoli');
  fireEvent.click(within(second).getByText('Delete'));
  await click('Delete address');
  expect(screen.getByRole('article')).toHaveTextContent('Home · Default');
  expect(field('city')).toHaveValue('New Tripoli');
  expect(record(1).body).toMatchObject({ id: other.id, op: 'delete', expectedDefaultId: home.id });
});

it('preserves an already saved Libyan address when reselecting the same country', async () => {
  state.auth.user = buyer;
  customerRequest.mockResolvedValueOnce([{ ...home, region: 'Tripoli', postal_code: '00000' }]);
  checkout();
  await screen.findByLabelText('Saved address');
  choose('checkout-country', 'LY');
  expect(readDraft()).toMatchObject({ country: 'LY', state: 'Tripoli', postal: '00000' });
});
it('revokes Arabic cash eligibility when switching away from the default Libyan country', async () => {
  language('ar');
  attempts.saveCheckoutDraft(null, { ...draft, country: '' });
  checkout();
  choose('checkout-country', 'TN');
  expect(
    screen.getByText('التوصيل غير متاح خارج ليبيا. تواصل مع الأكاديمية للمساعدة.'),
  ).toBeVisible();
  expect(readDraft().country).toBe('TN');
  expect(document.querySelector('button[type=submit]')).toBeDisabled();
});

it.each(['missing', 'offline'])(
  'does not create an order from an empty-bag recovery with %s central confirmation',
  async (reason) => {
    state.bag = { ...state.bag, items: [], subtotal: 0, hasPhysical: false };
    vi.spyOn(attempts, 'hasPendingCashAttempt').mockReturnValue(true);
    const verify = vi.spyOn(recovery, 'recoverCashAttempt');
    if (reason === 'offline') verify.mockRejectedValue(offline);
    else verify.mockResolvedValue(null);
    checkout();
    await click('Continue as guest');
    await submit();
    expect(screen.getByRole('alert')).toHaveTextContent(/could not verify this order/i);
    change(document.querySelector('input[type=email]'), buyer.email);
    expect(verify).not.toHaveBeenCalled();
    await submit();
    expect(verify).toHaveBeenCalledOnce();
    expect(screen.getByRole('alert')).toHaveTextContent(/could not verify this order/i);
    expect(fetch).not.toHaveBeenCalled();
    expect(state.bag.removePurchased).not.toHaveBeenCalled();
  },
);

it.each(['address-change', 'other-submitter'])(
  'stops a delayed COD attempt before transport after %s',
  async (reason) => {
    const gate = Promise.withResolvers();
    const reserve = vi.spyOn(attempts, 'checkoutAttempt').mockReturnValueOnce(gate.promise);
    const begin = vi.spyOn(recovery, 'beginCashSubmission').mockReturnValue(null);
    attempts.saveCheckoutDraft(null, draft);
    checkout();
    fireEvent.click(preference());
    await submit();
    expect(reserve).toHaveBeenCalledOnce();
    if (reason === 'address-change')
      change(document.querySelector('[autocomplete=address-line1]'), 'Address changed');
    await act(async () => gate.resolve({ scope: 'guest', id: crypto.randomUUID() }));
    expect(begin).toHaveBeenCalledTimes(reason === 'address-change' ? 0 : 1);
    expect(readDraft().address).toBe(
      reason === 'address-change' ? 'Address changed' : draft.address,
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(state.bag.removePurchased).not.toHaveBeenCalled();
  },
);

it('keeps a confirmed receipt pending for its original owner when session verification lapses mid-submit', async () => {
  state.auth.user = buyer;
  attempts.saveCheckoutDraft(buyer.id, draft);
  const pending = Promise.withResolvers();
  fetch.mockReturnValueOnce(pending.promise);
  const refresh = checkout();
  fireEvent.click(preference());
  await submit();
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  state.auth.sessionConfirmed = false;
  refresh();
  await act(async () =>
    pending.resolve(
      Response.json({
        ok: true,
        provider: 'center-vision',
        centerVision: 'synced',
        orderNumber: order,
        centerVisionOrderPublicId: order,
      }),
    ),
  );
  await waitFor(() =>
    expect(document.querySelector('button[type=submit]')).toHaveAttribute('aria-busy', 'false'),
  );
  expect(attempts.hasPendingCashAttempt(buyer.id)).toBe(true);
  expect(attempts.hasPendingCashAttempt('guest')).toBe(false);
  expect(screen.queryByText(order)).toBeNull();
  expect(state.bag.removePurchased).not.toHaveBeenCalled();
  expect(readDraft()).toMatchObject(draft);
});

it('switches explicitly between cash and hosted checkout without submitting a payment', () => {
  state.grant = { methods: ['cash_on_delivery', 'international_card'] };
  attempts.saveCheckoutDraft(null, draft);
  checkout();
  const cash = screen.getByRole('radio', { name: /Cash on Delivery/ });
  const card = screen.getByRole('radio', { name: /Online payment/ });
  expect(cash).toBeChecked();
  fireEvent.click(card);
  expect(card).toBeChecked();
  expect(cash).not.toBeChecked();
  expect(button(/Pay Now/)).toBeEnabled();
  fireEvent.click(cash);
  expect(cash).toBeChecked();
  expect(card).not.toBeChecked();
  expect(button(/Place Cash Order/)).toBeEnabled();
  expect(fetch).not.toHaveBeenCalled();
});

it('prevents an earlier hosted status check from navigating after the owner edits the draft', async () => {
  paidTraining();
  const gate = Promise.withResolvers();
  const resume = vi.spyOn(hosted, 'resumeHostedCheckout').mockReturnValueOnce(gate.promise);
  const start = vi.spyOn(payments, 'createCheckoutSession');
  checkout();
  fireEvent.click(preference());
  await submit();
  await waitFor(() => expect(resume).toHaveBeenCalledOnce());
  const { active } = resume.mock.calls[0][0];
  expect(active()).toBe(true);
  change(document.querySelector('input[type=email]'), 'replacement@example.test');
  expect(active()).toBe(false);
  await act(async () => gate.resolve({ order, status: 'paid' }));
  expect(state.location.pathname).toBe('/checkout');
  expect(readDraft().email).toBe('replacement@example.test');
  expect(start).not.toHaveBeenCalled();
  expect(state.bag.removePurchased).not.toHaveBeenCalled();
});

it('ignores stale refresh and submit events after an external draft revision', async () => {
  const watch = vi.spyOn(recovery, 'watchCashSubmission');
  const verify = vi.spyOn(recovery, 'recoverCashAttempt').mockResolvedValue(null);
  const reserve = vi.spyOn(attempts, 'checkoutAttempt');
  attempts.saveCheckoutDraft(null, draft);
  checkout();
  fireEvent.click(preference());
  expect(verify).toHaveBeenCalledOnce();
  attempts.saveCheckoutDraft(null, { ...draft, city: 'Updated' });
  await act(async () => watch.mock.lastCall[1]());
  await submit();
  expect(verify).toHaveBeenCalledOnce();
  expect(readDraft().city).toBe('Updated');
  expect(reserve).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it('discards a late submission rejection after a newer shipping draft replaces it', async () => {
  attempts.saveCheckoutDraft(null, draft);
  const pending = Promise.withResolvers();
  fetch.mockReturnValueOnce(pending.promise);
  checkout();
  fireEvent.click(preference());
  await submit();
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  change(document.querySelector('[autocomplete=address-line1]'), 'New address');
  await act(async () =>
    pending.resolve(
      Response.json({ ok: false, error: 'order_rejected', retryable: false }, { status: 409 }),
    ),
  );
  await waitFor(() => expect(button(/Place Cash Order/)).toBeEnabled());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(readDraft().address).toBe('New address');
  expect(state.bag.removePurchased).not.toHaveBeenCalled();
});

it.each(['bag', 'rate', 'language', 'consent', 'cash-country', 'same-price-sku'])(
  'rejects a stale cash approval when %s changes while acquiring the attempt',
  async (reason) => {
    const lock = Promise.withResolvers();
    const reserve = vi.spyOn(attempts, 'checkoutAttempt').mockReturnValueOnce(lock.promise);
    const begin = vi.spyOn(recovery, 'beginCashSubmission').mockReturnValue(null);
    if (reason === 'cash-country') {
      state.bag.items = [course];
      state.bag.subtotal = course.price;
      state.bag.hasPhysical = false;
      state.bag.digitalOnly = true;
    }
    attempts.saveCheckoutDraft(null, draft);
    const refresh = checkout();
    fireEvent.click(preference());
    await submit();
    expect(reserve).toHaveBeenCalledOnce();
    if (reason === 'bag') {
      state.bag.items = [{ ...gear, quantity: 2 }];
      state.bag.subtotal = gear.price * 2;
    }
    if (reason === 'same-price-sku') state.bag.items = [{ ...gear, sku: 'LHA-TEST-S', size: 'S' }];
    if (reason === 'rate') state.commerce.rateReady = false;
    if (reason === 'language') language('ar');
    if (reason === 'consent') fireEvent.click(preference());
    if (reason === 'cash-country')
      state.grant = { methods: ['cash_on_delivery'], trainingCashCountries: [] };
    refresh();
    await act(async () => lock.resolve({ scope: 'guest', id: crypto.randomUUID() }));
    expect(begin).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(state.bag.removePurchased).not.toHaveBeenCalled();
    expect(readDraft()).toMatchObject(draft);
  },
);

it.each(['revoke', 'currency', 'session', 'no-change'])(
  'revalidates the approved hosted quote after receipt lookup (%s)',
  async (reason) => {
    paidTraining();
    const lookup = Promise.withResolvers();
    const resume = vi.spyOn(hosted, 'resumeHostedCheckout').mockReturnValueOnce(lookup.promise);
    const start = vi.spyOn(payments, 'createCheckoutSession').mockRejectedValueOnce(offline);
    const refresh = checkout();
    fireEvent.click(preference());
    await submit();
    await waitFor(() => expect(resume).toHaveBeenCalledOnce());
    if (reason === 'revoke') state.grant = { methods: [] };
    if (reason === 'currency') state.commerce.currency = 'LYD';
    if (reason === 'session') state.auth.sessionConfirmed = false;
    refresh();
    await act(async () => lookup.resolve(null));
    expect(start).toHaveBeenCalledTimes(reason === 'no-change' ? 1 : 0);
    expect(state.bag.removePurchased).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  },
);

it.each(['expired', 'backward'])(
  'rejects a stale inventory snapshot (%s clock) during suspended cash checkout before React receives a timer',
  async (reason) => {
    const start = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    fetch.mockResolvedValueOnce(
      Response.json({
        authority: 'center-vision',
        variants: [{ sku: gear.sku, available: 4, price: gear.price }],
      }),
    );
    const inventory = renderHook(() => useCatalogInventory());
    await waitFor(() => expect(inventory.result.current?.[gear.sku]).toBe(4));
    state.bag.inventorySnapshot = inventory.result.current;
    fetch.mockClear();
    attempts.saveCheckoutDraft(null, draft);
    const gate = Promise.withResolvers();
    const lock = vi.spyOn(attempts, 'checkoutAttempt').mockReturnValueOnce(gate.promise);
    const begin = vi.spyOn(recovery, 'beginCashSubmission').mockReturnValue(null);
    checkout();
    fireEvent.click(preference());
    await submit();
    expect(lock).toHaveBeenCalledOnce();
    clock.mockReturnValue(reason === 'expired' ? start + 135001 : start - 60000);
    await act(async () => gate.resolve({ id: 'paused' }));
    expect(begin).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(state.bag.removePurchased).not.toHaveBeenCalled();
    clock.mockReturnValue(start);
    expect(readDraft()).toMatchObject(draft);
  },
);

it('will not pass a changed delivery country from attempt storage to cash transport', async () => {
  attempts.saveCheckoutDraft(null, draft);
  const lock = vi.spyOn(attempts, 'checkoutAttempt').mockImplementationOnce(async (request) => {
    request.shipping.country = 'TN';
    return { id: 'changed' };
  });
  const begin = vi.spyOn(recovery, 'beginCashSubmission').mockReturnValue(null);
  checkout();
  fireEvent.click(preference());
  await submit();
  expect(lock).toHaveBeenCalledOnce();
  expect(begin).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByText(/only for deliveries in Libya/i)).toBeVisible();
  expect(readDraft()).toMatchObject(draft);
});
