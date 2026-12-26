import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CheckoutPage from '../src/pages/CheckoutPage';
import { saveCheckoutDraft, checkoutAttempt } from '../src/services/checkoutSession';
import {
  pendingTransfers,
  startTransfer,
  settleTransfer,
  transferQuote,
} from '../src/services/bankTransfer';
import { translations } from '../src/data/translations';
import { convertPrice } from '../src/services/money';

const buyer = {
  email: 'test@example.invalid',
  firstName: 'Test',
  lastName: 'Buyer',
  phone: '0910000000',
  city: 'Tripoli',
  country: 'LY',
  address: 'TEST STREET',
};
const training = {
  key: 'training:ot12:three-months',
  type: 'training',
  id: 'ot12',
  purchaseOption: 'three-months',
  fulfillmentType: 'digital_training',
  name: { en: 'Training' },
  quantity: 1,
  price: 40,
  cartGeneration: 'orig-training',
};
const gear = {
  key: 'test-shirt',
  id: 'shirt',
  sku: 'TEST-SHIRT',
  type: 'product',
  price: 11.5,
  quantity: 2,
  name: { en: 'Shirt' },
  cartGeneration: 'orig-product',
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
const instructions = {
  bankName: 'TEST BANK',
  beneficiary: 'TEST BENEFICIARY',
  accountNumber: 'TEST-ACCOUNT',
};
const orderNumber = 'LH-ORD-0000810';
function reply(status = 'pending', amountLyd = '360', patch = {}) {
  return Response.json({
    ok: true,
    orderNumber,
    reference: orderNumber,
    status,
    amountLyd,
    currency: 'LYD',
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    instructions,
    ...patch,
  });
}

const removePurchased = vi.fn();
const transport = vi.fn();
let auth, items, grant, lang, rateStatus;
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/context/LanguageContext', () => ({
  useLanguage: () => ({ lang, t: translations[lang], pick: (obj) => obj[lang] }),
}));
vi.mock('../src/context/CartContext', () => ({
  useCart: () => ({
    items,
    subtotal: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    digitalOnly: !items.includes(gear),
    hasPhysical: items.includes(gear),
    removePurchased,
  }),
}));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({
    currency: 'USD',
    countryCode: 'LY',
    setCountryCode: vi.fn(),
    rateReady: true,
    rateStatus,
    usdToLydRate: 9,
    convert: (n, from = 'USD') => convertPrice(n, from, 'USD', 9),
  }),
}));
vi.mock('../src/services/trainingOffers', async (original) => ({
  ...(await original()),
  useTrainingOffers: (enabled) => (enabled ? offers : null),
}));
vi.mock('../src/utils/payments', async (original) => ({
  ...(await original()),
  usePaymentSettings: () => grant,
}));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));
vi.mock('../src/components/checkout/CheckoutSummary', () => ({ default: () => null }));
vi.mock('../src/hooks/usePageTracking', () => ({ useStorefrontView: vi.fn() }));
vi.mock('../src/services/account/addressService', () => ({ listAddresses: async () => [] }));

beforeEach(() => {
  auth = { user: null, sessionConfirmed: true };
  grant = { methods: ['bank_transfer'] };
  items = [training];
  lang = 'en';
  rateStatus = 'ready';
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('fetch', transport.mockReset());
  removePurchased.mockReset();
  saveCheckoutDraft(null, buyer);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});
const show = () =>
  render(
    <MemoryRouter initialEntries={['/checkout']}>
      <CheckoutPage />
    </MemoryRouter>,
  );
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const call = (index) => JSON.parse(transport.mock.calls[index][1].body);
const approve = () => {
  fireEvent.click(screen.getByRole('checkbox'));
  click(/View transfer instructions/);
};
const proof = (amount, reference) => {
  fireEvent.change(screen.getByLabelText(/Bank transaction reference/), {
    target: { value: reference },
  });
  fireEvent.change(screen.getByLabelText(/Amount sent/), { target: { value: amount } });
  click(/Submit transfer proof/);
};

it('starts a transfer-only training reservation, verifies the exact bank proof and debits only after payment', async () => {
  transport
    .mockResolvedValueOnce(reply())
    .mockResolvedValueOnce(reply('review'))
    .mockResolvedValueOnce(reply('paid'));
  show();
  expect(screen.getByRole('radio', { name: /Bank Transfer/ })).toBeChecked();
  expect(screen.queryByRole('radio', { name: /Online payment/ })).toBeNull();
  approve();
  await screen.findByText(instructions.accountNumber);
  const writeText = vi
    .fn()
    .mockRejectedValueOnce(new Error('Clipboard blocked'))
    .mockResolvedValue(undefined);
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    click('Copy transfer instructions');
    await screen.findByText('Select and copy the details above.');
    click('Copy transfer instructions');
    await screen.findByText('Copied');
    const copied = writeText.mock.lastCall[0];
    for (const value of [...Object.values(instructions), orderNumber, '360 LYD'])
      expect(copied).toContain(value);
    expect(copied).not.toContain(buyer.email);
    expect(transport).toHaveBeenCalledOnce();
  } finally {
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
    else delete navigator.clipboard;
  }
  expect(call(0)).toMatchObject({
    accountScope: 'guest',
    expectedSubtotal: 40,
    expectedCashTotalLyd: '360',
    shippingTotal: 0,
    shippingAddress: { line1: buyer.address, city: buyer.city, country: 'LY' },
    items: [{ type: 'training', productId: 'ot12', purchaseOption: 'three-months', unitPrice: 40 }],
  });
  expect(call(0)).not.toHaveProperty('method');
  expect(transport.mock.calls[0][1]).toMatchObject({
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
  });
  expect(removePurchased).not.toHaveBeenCalled();
  proof('360.001', 'R123456');
  expect(screen.getByRole('alert')).toHaveTextContent('exact amount');
  proof('360', '12');
  expect(transport).toHaveBeenCalledTimes(1);
  proof('360.000', 'R-123456');
  await screen.findByText('Transfer under review');
  expect(screen.queryByRole('button', { name: 'Copy transfer instructions' })).toBeNull();
  expect(call(1)).toEqual({
    orderNumber,
    accountScope: 'guest',
    bankReference: 'R-123456',
    amountLyd: '360.000',
  });
  expect(screen.queryByText(instructions.accountNumber)).toBeNull();
  expect(screen.queryByRole('button', { name: /Cancel/ })).toBeNull();
  expect(removePurchased).not.toHaveBeenCalled();
  expect(JSON.stringify(localStorage)).not.toMatch(
    /TEST BANK|TEST-ACCOUNT|test@example|R-123456|TEST STREET/,
  );
  click(/Check transfer status/);
  await screen.findByText('Payment confirmed');
  await waitFor(() => expect(pendingTransfers('guest')).toHaveLength(0));
  expect(removePurchased).toHaveBeenCalledWith(
    [{ key: training.key, quantity: 1, cartGeneration: training.cartGeneration }],
    orderNumber,
  );
  expect(screen.getByRole('link', { name: 'Track order' })).toHaveAttribute(
    'href',
    '/order-tracking/' + orderNumber,
  );
  expect(transport.mock.calls.map(([url]) => url)).toEqual(
    ['start', 'proof', 'status'].map((action) => '/api/storefront?action=transfer-' + action),
  );
});

it('keeps physical cash as default, rounds LYD per unit, and retires cancelled reservations without debiting', async () => {
  items = [gear];
  transport
    .mockResolvedValueOnce(reply('pending', '230'))
    .mockResolvedValueOnce(reply('cancelled', '230'));
  show();
  expect(screen.getByRole('radio', { name: /Cash on Delivery/ })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: /Bank Transfer/ }));
  expect(screen.getByRole('button', { name: /View transfer instructions/ })).toHaveTextContent(
    '230 LYD',
  );
  approve();
  await screen.findByText('Bank transfer pending');
  expect(call(0)).toMatchObject({
    items: [{ sku: gear.sku, quantity: 2 }],
    expectedSubtotal: 23,
    shippingTotal: 2.22,
    expectedCashTotalLyd: '230',
  });
  click(/Cancel unpaid order/);
  await screen.findByText('Order cancelled');
  expect(call(1)).toEqual({ accountScope: 'guest', orderNumber });
  await waitFor(() => expect(pendingTransfers('guest')).toHaveLength(0));
  expect(removePurchased).not.toHaveBeenCalled();
  click(/Back to checkout/);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
});

it('replays a lost response under one key despite bag reordering and another tab’s shared claim', async () => {
  items = [gear, training];
  transport
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(reply('pending', '590'));
  const first = show();
  approve();
  await screen.findByText(/could not verify the transfer request/);
  expect(call(0)).toMatchObject({
    expectedSubtotal: 63,
    shippingTotal: 2.22,
    expectedCashTotalLyd: '590',
  });
  first.unmount();
  sessionStorage.clear();
  saveCheckoutDraft(null, buyer);
  items = [training, gear];
  show();
  approve();
  await screen.findByText(instructions.bankName);
  expect(call(0).idempotencyKey).toBe(call(1).idempotencyKey);
  expect(pendingTransfers('guest')).toHaveLength(1);
  expect(removePurchased).not.toHaveBeenCalled();
});

it('recovers from a fresh status read even with an empty bag and withdrawn grant, without crossing accounts', async () => {
  transport
    .mockResolvedValueOnce(reply())
    .mockResolvedValueOnce(reply('pending', '361'))
    .mockResolvedValueOnce(reply('expired'));
  const first = show();
  approve();
  await screen.findByText('Bank transfer pending');
  first.unmount();
  grant = { methods: [] };
  items = [];
  auth = { user: { id: 'different', email: buyer.email }, sessionConfirmed: true };
  const other = show();
  expect(screen.queryByText(orderNumber)).toBeNull();
  expect(pendingTransfers('different')).toHaveLength(0);
  other.unmount();
  auth = { user: null, sessionConfirmed: true };
  show();
  click(/Check bank transfer/);
  await screen.findByText(/could not verify this transfer/);
  expect(screen.queryByText(instructions.bankName)).toBeNull();
  click(/Check transfer status/);
  await screen.findByText('Transfer window expired');
  await waitFor(() => expect(pendingTransfers('guest')).toHaveLength(0));
  expect(removePurchased).not.toHaveBeenCalled();
});

it('closes instructions after a lost proof response and refuses a stale paid receipt for another order', async () => {
  transport
    .mockResolvedValueOnce(reply())
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(
      reply('paid', '360', { orderNumber: 'LH-ORD-0000811', reference: 'LH-ORD-0000811' }),
    )
    .mockResolvedValueOnce(
      reply('pending', '360', { expiresAt: new Date(Date.now() - 1000).toISOString() }),
    );
  show();
  approve();
  await screen.findByText(instructions.accountNumber);
  proof('360', 'ABC123');
  await screen.findByText(/could not verify this transfer/);
  expect(screen.queryByText(instructions.accountNumber)).toBeNull();
  await act(async () => click(/Check transfer status/));
  expect(screen.queryByText('Payment confirmed')).toBeNull();
  click(/Check transfer status/);
  await screen.findByText(/payment window has closed/);
  expect(screen.queryByRole('button', { name: /Submit transfer proof/ })).toBeNull();
  expect(removePurchased).not.toHaveBeenCalled();
});

it('never advertises bank transfer for a foreign address, withdrawn grant or fallback rate', () => {
  items = [gear];
  for (const [country, methods, status] of [
    ['GB', ['bank_transfer'], 'ready'],
    ['LY', [], 'ready'],
    ['LY', ['bank_transfer'], 'fallback'],
  ]) {
    grant = { methods };
    rateStatus = status;
    saveCheckoutDraft(null, { ...buyer, country });
    const view = show();
    expect(screen.queryByRole('radio', { name: /Bank Transfer/ })).toBeNull();
    view.unmount();
  }
  expect(transport).not.toHaveBeenCalled();
  expect(transferQuote([gear], 0, 0)).toBeNull();
  expect(transferQuote([], 0, 9)).toBeNull();
});

it('preserves cash as default for eligible mixed carts and renders transfer instructions in Arabic', async () => {
  lang = 'ar';
  items = [gear, training];
  grant = { methods: ['cash_on_delivery', 'bank_transfer'], trainingCashCountries: ['LY'] };
  transport.mockResolvedValueOnce(reply('pending', '590'));
  show();
  expect(screen.getByRole('radio', { name: /الدفع نقدًا/ })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: /التحويل المصرفي/ }));
  fireEvent.click(screen.getByRole('checkbox'));
  click(/عرض تعليمات التحويل/);
  await screen.findByText('بانتظار التحويل المصرفي');
  expect(screen.getByLabelText(/رقم العملية الصادر عن المصرف/)).toBeInTheDocument();
  expect(call(0).checkoutTerms).toMatchObject({ locale: 'ar', accepted: true });
});

it('coordinates tabs, retains failed cleanup for another verified debit and discards expired local rows', async () => {
  const claim = () =>
    checkoutAttempt({ method: 'bank_transfer', cart: 1 }, 'owner', null, undefined, undefined, [
      training,
    ]);
  const [a, b] = await Promise.all([claim(), claim()]);
  expect(a.id).toBe(b.id);
  transport.mockResolvedValueOnce(reply('paid'));
  const { record, receipt } = await startTransfer({ expectedCashTotalLyd: '360' }, a, [training]);
  await settleTransfer(record, receipt, () => false, removePurchased);
  await settleTransfer(record, { ...receipt, status: 'review' }, () => true, removePurchased);
  expect(removePurchased).not.toHaveBeenCalled();
  removePurchased.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await settleTransfer(record, receipt, () => true, removePurchased);
  expect(pendingTransfers('owner')).toHaveLength(1);
  await settleTransfer(record, receipt, () => true, removePurchased);
  expect(pendingTransfers('owner')).toHaveLength(0);
  const key = 'lha-bank-transfer:owner:' + orderNumber;
  localStorage.setItem(key, JSON.stringify({ ...record, until: Date.now() - 1 }));
  expect(pendingTransfers('owner')).toHaveLength(0);
  expect(localStorage.getItem(key)).toBeNull();
  localStorage.setItem(
    key,
    JSON.stringify({ ...record, attempt: a, lines: [{ key: 'x', quantity: -1 }] }),
  );
  expect(pendingTransfers('owner')).toHaveLength(0);
});

it('never offers payment instructions without a durable receipt and never promotes an ambiguous response', async () => {
  transport
    .mockResolvedValueOnce(reply())
    .mockResolvedValueOnce(reply('paid', '360', { ok: false }));
  const attempt = await checkoutAttempt(
    { method: 'bank_transfer' },
    'owner',
    null,
    undefined,
    undefined,
    [training],
  );
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('locked');
  });
  await expect(startTransfer({ expectedCashTotalLyd: '360' }, attempt, [training])).rejects.toThrow(
    'transfer_storage_unavailable',
  );
  await expect(startTransfer({ expectedCashTotalLyd: '360' }, attempt, [training])).rejects.toThrow(
    'transfer_unverified',
  );
});

it('never reassigns an interrupted reservation to a new checkout key or a different order', async () => {
  const attempt = await checkoutAttempt(
    { method: 'bank_transfer' },
    'owner',
    null,
    undefined,
    undefined,
    [training],
  );
  const start = (claim) => startTransfer({ expectedCashTotalLyd: '360' }, claim, [training]);
  const other = 'LH-ORD-0000842';
  transport
    .mockResolvedValueOnce(reply())
    .mockResolvedValueOnce(reply('review'))
    .mockResolvedValueOnce(reply('paid', '360', { orderNumber: other, reference: other }));
  await expect(start({ ...attempt, generations: undefined })).rejects.toThrow(
    'transfer_attempt_changed',
  );
  await expect(start({ ...attempt, generations: [] })).rejects.toThrow('transfer_attempt_changed');
  const original = await start(attempt);
  await expect(start({ ...attempt, id: webcrypto.randomUUID() })).rejects.toThrow(
    'transfer_attempt_changed',
  );
  expect((await start(attempt)).record).toEqual(original.record);
  await expect(start(attempt)).rejects.toThrow('transfer_unverified');
  expect(transport).toHaveBeenCalledTimes(3);
  expect(pendingTransfers('owner')).toEqual([original.record]);
});

it('removes bank details at the server deadline even while the form is open', async () => {
  const expiresAt = Date.now() + 120000;
  transport.mockResolvedValueOnce(
    reply('pending', '360', { expiresAt: new Date(expiresAt).toISOString() }),
  );
  show();
  approve();
  await screen.findByText(instructions.accountNumber);
  // A sleeping device can jump past the deadline before the timer executes.
  vi.spyOn(Date, 'now').mockReturnValue(expiresAt);
  proof('360', 'SYNTH-123');
  expect(screen.getByText(/payment window has closed/)).toBeVisible();
  expect(screen.queryByText(instructions.accountNumber)).toBeNull();
  expect(transport).toHaveBeenCalledTimes(1);
  expect(removePurchased).not.toHaveBeenCalled();
});

it('expires a visible reservation on time without waiting for user interaction', async () => {
  vi.useFakeTimers();
  try {
    const { default: BankTransfer } = await import('../src/components/checkout/BankTransfer');
    const receipt = await reply('pending', '360', {
      expiresAt: new Date(Date.now() + 1500).toISOString(),
    }).json();
    render(
      <MemoryRouter>
        <BankTransfer
          transfer={{ record: { orderNumber }, receipt }}
          removePurchased={removePurchased}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(instructions.accountNumber)).toBeVisible();
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(screen.getByText(/payment window has closed/)).toBeVisible();
    expect(screen.queryByLabelText(/Bank transaction reference/)).toBeNull();
    expect(transport).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('retains the verified receipt if cart storage throws after payment', async () => {
  transport.mockResolvedValueOnce(reply('paid'));
  removePurchased.mockRejectedValueOnce(new Error('Storage failed'));
  show();
  approve();
  await waitFor(() => expect(removePurchased).toHaveBeenCalledTimes(1));
  expect(pendingTransfers('guest').map((row) => row.orderNumber)).toEqual([orderNumber]);
  expect(screen.getByRole('link', { name: 'Track order' })).toBeVisible();
});
