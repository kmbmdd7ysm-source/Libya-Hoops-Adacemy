import { expect, it, vi, afterEach } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CheckoutPage from '../src/pages/CheckoutPage';
import { listAddresses } from '../src/services/account/addressService';
import { saveCheckoutDraft, readCheckoutDraft } from '../src/services/checkoutSession';

vi.mock('../src/services/account/addressService', () => ({ listAddresses: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'test-user', email: 'test@example.invalid' } }),
}));
vi.mock('../src/context/CartContext', () => ({
  useCart: () => ({
    items: [{ type: 'product', sku: 'GEAR', price: 15, quantity: 1 }],
    subtotal: 15,
    hasPhysical: true,
    digitalOnly: false,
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
  return { useLanguage: () => ({ t: translations.en, lang: 'en', pick: (o) => o.en }) };
});
vi.mock('../src/utils/payments', () => ({
  bankTransferEnabled: () => false,
  hostedPaymentMethod: () => null,
  isTrainingCashConfigured: () => false,
  usePaymentSettings: () => ({ methods: ['cash_on_delivery'] }),
}));
vi.mock('../src/hooks/usePageTracking', () => ({ useStorefrontView: vi.fn() }));
vi.mock('../src/components/checkout/CheckoutSummary', () => ({ default: () => null }));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));

const saved = {
  id: 'default-ly',
  country: 'LY',
  first_name: 'Default',
  phone: '0910000000',
  city: 'Tripoli',
  address_line_1: 'Default address',
  is_default: true,
};

function checkout() {
  let resolve;
  listAddresses.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { container } = render(
    <MemoryRouter>
      <CheckoutPage />
    </MemoryRouter>,
  );
  return {
    input: container.querySelector('input[type=tel]'),
    street: container.querySelector('[autocomplete=address-line1]'),
    submit: container.querySelector('[type=submit]'),
    resolve: () =>
      act(async () => {
        resolve([saved]);
      }),
  };
}
afterEach(() => sessionStorage.clear());

it('keeps a contact phone entered before the default address arrives', async () => {
  const form = checkout();
  fireEvent.change(form.input, { target: { value: '0920000000' } });
  await form.resolve();
  expect(form.input.value).toBe('0920000000');
  expect(form.street.value).toBe(saved.address_line_1);
});
it('keeps a partially restored foreign address outside Libya cash eligibility', async () => {
  saveCheckoutDraft('test-user', { country: 'TN', firstName: 'Guest', address: '' });
  const form = checkout();
  await form.resolve();
  expect(readCheckoutDraft('test-user')).toMatchObject({ country: 'TN', firstName: 'Guest' });
  expect(form.submit).not.toHaveTextContent('Place Cash Order');
});
it('fills the default address on a fresh checkout', async () => {
  const form = checkout();
  await form.resolve();
  expect(form.input.value).toBe(saved.phone);
  expect(form.street.value).toBe(saved.address_line_1);
});

it('retains a cleared phone until the shopper explicitly picks a saved address', async () => {
  saveCheckoutDraft('test-user', { phone: '0920000000' });
  const form = checkout();
  fireEvent.change(form.input, { target: { value: '' } });
  await form.resolve();
  expect(form.input.value).toBe('');
  const picker = document.getElementById('checkout-saved-address');
  fireEvent.change(picker, { target: { value: '' } });
  fireEvent.change(picker, { target: { value: saved.id } });
  expect(form.input.value).toBe(saved.phone);
});

it('keeps a restored contact while filling the default address', async () => {
  saveCheckoutDraft('test-user', { phone: '0920000000' });
  const form = checkout();
  await form.resolve();
  expect(form.input.value).toBe('0920000000');
  expect(form.street.value).toBe(saved.address_line_1);
});

it('replaces a stale saved email from the signed-in identity and rejects a subsequent mismatch before sending', async () => {
  saveCheckoutDraft('test-user', { email: 'previous@example.invalid' });
  const form = checkout();
  await form.resolve();
  const email = document.querySelector('[type=email]');
  expect(email.value).toBe('test@example.invalid');
  expect(readCheckoutDraft('test-user').email).toBe(email.value);
  fireEvent.change(email, { target: { value: 'other@example.invalid' } });
  fireEvent.click(form.submit);
  expect(email.getAttribute('aria-invalid')).toBe('true');
});
