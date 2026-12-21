import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import * as payments from '../src/utils/payments';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CartDrawer from '../src/components/layout/CartDrawer';
import CartPage from '../src/pages/CartPage';
import CheckoutPage from '../src/pages/CheckoutPage';
import OrderTrackingPage from '../src/pages/OrderTrackingPage';
import OrderDetailPage from '../src/pages/OrderDetailPage';
import { translations } from '../src/data/translations';
import { SHIPPING_MESSAGES } from '../src/config/shipping';
import { formatMoney } from '../src/services/money';
import { getMyOrders, getOrderDetails, lookupGuestOrder } from '../src/services/orders';
import {
  trackingEmail,
  forgetTrackingEmail,
  rememberTrackingEmail,
} from '../src/services/orderVerification';

const state = vi.hoisted(() => ({}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => state.auth }));
vi.mock('../src/context/CartContext', () => ({ useCart: () => state.bag }));
vi.mock('../src/context/CommerceContext', () => ({ useCommerce: () => state.commerce }));
vi.mock('../src/context/LanguageContext', () => ({ useLanguage: () => state.language }));
vi.mock('../src/hooks/usePageTracking', () => ({ useStorefrontView: vi.fn() }));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));
vi.mock('../src/services/orders', () => ({
  getMyOrders: vi.fn(),
  getOrderDetails: vi.fn(),
  lookupGuestOrder: vi.fn(),
}));
vi.mock('../src/utils/payments', async (original) => ({
  ...(await original()),
  usePaymentSettings: () => state.grant,
}));
vi.mock('../src/services/trainingOffers', async (original) => ({
  ...(await original()),
  useTrainingOffers: () => state.offers,
}));

const tee = {
  type: 'product',
  id: 'tee',
  sku: 'TEST-TEE-M',
  size: 'M',
  key: 'tee:M',
  name: { en: 'Jersey', ar: 'قميص' },
  quantity: 1,
  maxStock: 2,
  price: 35,
};
const course = {
  type: 'training',
  id: 'ot01',
  key: 'ot01:standard',
  name: { en: 'Strength', ar: 'قوة' },
  quantity: 1,
  price: 20,
  fulfillmentType: 'digital_training',
};
const event = {
  type: 'event',
  id: 'ev01',
  key: 'event:ev01',
  registrationId: 'LHA-EVR-1234567',
  eventPublicId: 'LHA-EVENT-EV01',
  name: { en: 'Clinic', ar: 'معسكر' },
  quantity: 1,
  price: 30,
};
const orderNumber = 'LH-ORD-1000001';
const email = 'guest@example.test';
const details = '/order-tracking/' + orderNumber;
const t = translations.en;
const button = (name) => screen.getByRole('button', { name });
const link = (name) => screen.getByRole('link', { name });
function setItems(...items) {
  const hasPhysical = items.some((item) => item.type === 'product');
  Object.assign(state.bag, {
    items,
    hasPhysical,
    digitalOnly: !hasPhysical,
    count: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
  });
}
function language(lang) {
  state.language = {
    lang,
    t: translations[lang],
    dir: lang === 'ar' ? 'rtl' : 'ltr',
    pick: (value) => (typeof value === 'string' ? value : value?.[lang]),
  };
}
function ObserveRoute() {
  state.location = useLocation();
  return null;
}
function mount(path) {
  const tree = () => (
    <MemoryRouter initialEntries={[path]}>
      <ObserveRoute />
      <main>
        <Routes>
          <Route path="/" element={<CartDrawer />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/order-tracking" element={<OrderTrackingPage />} />
          <Route path="/order-tracking/:orderNumber" element={<OrderDetailPage />} />
          <Route path="*" element={null} />
        </Routes>
      </main>
    </MemoryRouter>
  );
  const ui = render(tree());
  return () => ui.rerender(tree());
}
beforeEach(() => {
  language('en');
  state.bag = {
    drawerOpen: true,
    closeDrawer: vi.fn(),
    removeItem: vi.fn(),
    updateQuantity: vi.fn(),
  };
  state.auth = { user: null, sessionConfirmed: true };
  state.commerce = {
    countryCode: 'LY',
    currency: 'USD',
    usdToLydRate: 9,
    rateReady: true,
    convert: (amount, source = 'USD') => (source === 'USD' ? amount : amount / 9),
    format: (amount, lang) => formatMoney(amount, 'USD', lang),
    setCountryCode: vi.fn(),
  };
  state.grant = { methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] };
  state.offers = new Map([
    [
      'LHA-ONLINE-OT01',
      { publicId: 'LHA-ONLINE-OT01', currency: 'USD', price: 20, tiers: { standard: 20 } },
    ],
  ]);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network disabled')));
  setItems(tee);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  forgetTrackingEmail(undefined, orderNumber);
  localStorage.clear();
  sessionStorage.clear();
});

it.each(['/', '/cart'])('keeps quantity controls and Libyan shipping in sync on %s', (path) => {
  const refresh = mount(path);
  const { increase, decrease } = t.a11y;
  expect(button(decrease)).toBeDisabled();
  expect(screen.getByText(new RegExp(SHIPPING_MESSAGES.progress.en))).toHaveTextContent('$35.00');
  expect(document.querySelector('.freeship-track span')).toHaveStyle({ width: '50%' });
  expect(screen.getByText('$2.22', { exact: false })).toBeVisible();
  fireEvent.click(button(increase));
  expect(state.bag.updateQuantity).toHaveBeenCalledWith(tee.key, 2);
  setItems({ ...tee, quantity: 2 });
  refresh();
  expect(button(increase)).toBeDisabled();
  expect(screen.getByText(SHIPPING_MESSAGES.unlocked.en)).toBeVisible();
  expect(screen.getByRole('listitem')).toHaveTextContent('$70.00');
  fireEvent.click(button(decrease));
  expect(state.bag.updateQuantity).toHaveBeenLastCalledWith(tee.key, 1);
  state.commerce.countryCode = 'TN';
  refresh();
  expect(screen.queryByText(SHIPPING_MESSAGES.unlocked.en)).toBeNull();
  expect(screen.getByText('Quote required')).toBeVisible();
  if (path === '/cart') {
    expect(document.querySelector('.cart-summary .total')).toBeNull();
    fireEvent.click(link(t.cart.checkout));
  } else {
    expect(button(t.a11y.closeCart)).toHaveFocus();
    fireEvent.click(button(t.cart.checkout));
    expect(state.bag.closeDrawer).toHaveBeenCalledOnce();
  }
  expect(state.location.pathname).toBe('/checkout');
  const summary = screen.getByRole('complementary', { name: t.checkout.summary });
  expect(summary).toHaveTextContent(t.cart.subtotal);
  expect(summary.querySelector('.summary-row.total')).toBeNull();
});

it.each(['en', 'ar'])(
  'shows digital fulfilment without physical delivery or quantity changes in %s',
  (lang) => {
    language(lang);
    setItems(course, event);
    const refresh = mount('/');
    const drawer = screen.getByRole('dialog');
    expect(drawer).toHaveTextContent(
      lang === 'en'
        ? 'Digital training delivery and event registration confirmation'
        : 'توصيل التدريب رقمياً وتأكيد تسجيل الفعالية',
    );
    expect(within(drawer).queryByRole('group')).toBeNull();
    expect(screen.getByText(course.name[lang]).closest('a')).toHaveAttribute(
      'href',
      '/online-training',
    );
    expect(screen.getByText(event.name[lang]).closest('a')).toHaveAttribute('href', '/events');
    setItems(event);
    refresh();
    expect(drawer).toHaveTextContent(
      lang === 'en' ? 'Event registration confirmation' : 'تأكيد تسجيل الفعالية',
    );
    setItems(course);
    refresh();
    expect(drawer).toHaveTextContent(SHIPPING_MESSAGES.digitalDelivery[lang]);
    fireEvent.click(link(translations[lang].cart.viewBag));
    expect(state.bag.closeDrawer).toHaveBeenCalledOnce();
    expect(state.location.pathname).toBe('/cart');
    const totals = screen.getByRole('complementary').querySelector('.bag-totals');
    expect(totals).not.toHaveTextContent(translations[lang].cart.shipping);
    expect(totals.querySelectorAll('.summary-row')).toHaveLength(2);
    expect(totals.querySelector('.total')).toHaveTextContent(/\d/);
  },
);

it.each(['/', '/cart'])(
  'moves focus after a deferred removal then provides a working empty-bag exit on %s',
  async (path) => {
    setItems(tee, course);
    const refresh = mount(path);
    const remove = (name) => button(t.cart.remove + ' · ' + name);
    await act(async () => {
      fireEvent.click(remove('Jersey'));
    });
    expect(state.bag.removeItem).toHaveBeenCalledWith(tee.key);
    // Another tab changes an unrelated row before this removal commits.
    setItems(tee, course, event);
    await act(async () => refresh());
    expect(remove('Strength')).not.toHaveFocus();
    setItems(course);
    await act(async () => refresh());
    expect(remove('Strength')).toHaveFocus();
    const saved = Promise.withResolvers();
    state.bag.removeItem.mockReturnValueOnce(saved.promise);
    fireEvent.click(remove('Strength'));
    setItems();
    refresh();
    await act(async () => saved.resolve());
    expect(link(t.cart.startShopping)).toHaveFocus();
    fireEvent.click(link(t.cart.startShopping));
    expect(state.location.pathname).toBe('/shop');
  },
);

it('stops watching a failed removal before another tab later clears the bag', async () => {
  vi.useFakeTimers();
  const refresh = mount('/cart');
  state.bag.removeItem.mockResolvedValueOnce(false);
  await act(async () => {
    fireEvent.click(button(t.cart.remove + ' · Jersey'));
  });
  expect(state.bag.removeItem).toHaveBeenCalledWith(tee.key);
  await act(async () => vi.advanceTimersByTimeAsync(2100));
  setItems();
  await act(async () => refresh());
  expect(link(t.cart.startShopping)).not.toHaveFocus();
});

it('preserves a missing-price warning and follows the exact product route when leaving the drawer', () => {
  const href = '/products/jersey?color=blue';
  setItems({ ...tee, price: null, href });
  state.bag.drawerOpen = false;
  const refresh = mount('/');
  expect(screen.queryByRole('dialog')).toBeNull();
  state.bag.drawerOpen = true;
  refresh();
  expect(screen.getByRole('listitem')).toHaveTextContent('Price unavailable');
  expect(screen.getByText('Quote required')).toBeVisible();
  fireEvent.click(screen.getByText('Jersey'));
  expect(state.bag.closeDrawer).toHaveBeenCalledOnce();
  expect(state.location.pathname + state.location.search).toBe(href);
});

it('discloses the exact line amounts and quantities in the expandable order summary before returning to edit', () => {
  setItems({ ...tee, quantity: 2 }, course);
  mount('/checkout');
  const summary = within(screen.getByRole('complementary', { name: t.checkout.summary }));
  const toggle = summary.getByRole('button');
  expect(toggle).toHaveTextContent('(3)');
  expect(toggle).toHaveTextContent('$90.00');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const review = document.getElementById(toggle.getAttribute('aria-controls'));
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(review).toHaveClass('review-expanded');
  const [product, training] = summary.getAllByRole('listitem');
  expect(product).toHaveTextContent('Jersey');
  expect(product).toHaveTextContent('$70.00');
  expect(product).toHaveTextContent(t.common.size + ': M');
  expect(training).toHaveTextContent(t.cart.digital);
  expect(training).toHaveTextContent('$20.00');
  fireEvent.click(toggle);
  expect(review).not.toHaveClass('review-expanded');
  const edits = summary.getAllByRole('link', { name: 'Edit bag' });
  expect(edits).toHaveLength(2);
  for (const edit of edits) expect(edit).toHaveAttribute('href', '/cart');
  fireEvent.click(edits[0]);
  expect(state.location.pathname).toBe('/cart');
  expect(screen.getByRole('complementary')).toHaveTextContent('$90.00');
});

it.each(['en', 'ar'])(
  'keeps a guest event checkout digital and separate from cash delivery in %s',
  (lang) => {
    language(lang);
    setItems(event);
    state.grant = { methods: ['international_card'] };
    mount('/checkout');
    fireEvent.click(button(lang === 'ar' ? 'المتابعة كضيف' : 'Continue as guest'));
    expect(
      screen.getByText(
        lang === 'ar'
          ? 'تحقق من حالة التسجيل للتأكد من حجزك.'
          : 'Check your registration status for confirmation.',
      ),
    ).toBeVisible();
    expect(document.getElementById('checkout-country')).toBeNull();
    const totals = screen.getByRole('complementary').querySelector('.bag-totals');
    expect(totals).not.toHaveTextContent(translations[lang].cart.shipping);
    expect(totals.querySelectorAll('.summary-row')).toHaveLength(2);
    expect(totals.querySelector('.total')).toHaveTextContent(/\d/);
    expect(fetch).not.toHaveBeenCalled();
  },
);

it('shows activation requirements for Arabic hosted training without shipping fields', () => {
  language('ar');
  setItems(course);
  state.grant = { methods: ['international_card'] };
  mount('/checkout');
  fireEvent.click(button('المتابعة كضيف'));
  expect(screen.getByText('يتطلب الوصول للتدريب تأكيد الدفع وتفعيل الاشتراك.')).toBeVisible();
  expect(document.getElementById('checkout-country')).toBeNull();
});

const order = {
  id: 'central-1',
  orderNumber,
  createdAt: '2026-10-15T12:00:00Z',
  orderStatus: 'confirmed',
  paymentStatus: 'pending',
  fulfillmentStatus: 'pending',
  paymentMethod: 'cash_on_delivery',
  currency: 'USD',
  displayCurrency: 'USD',
  subtotal: 35,
  shippingTotal: 2.2222,
  total: 37.2222,
  items: [
    {
      id: 'tee',
      type: 'product',
      variant: 'Blue / M',
      name: 'Jersey',
      quantity: 1,
      unitPrice: 35,
      lineTotal: 35,
    },
  ],
};
const receipt = { state: 'success', source: 'center-vision', order, verifiedEmail: email };
const verify = { state: 'verification-required', order: null };
const reconnect = () => fireEvent(window, new Event('online'));

it('distinguishes unavailable lookup from mismatched credentials and sends only the order number to support', async () => {
  lookupGuestOrder
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ state: 'not-found', order: null });
  mount('/order-tracking');
  const [numberField, emailField] = screen.getAllByRole('textbox');
  fireEvent.change(numberField, { target: { value: ' ' + orderNumber + ' ' } });
  fireEvent.change(emailField, { target: { value: email } });
  fireEvent.click(button(t.orderTracking.track));
  expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable');
  fireEvent.click(button(t.orderTracking.track));
  expect(await screen.findByRole('alert')).toHaveTextContent('No matching order');
  expect(trackingEmail(undefined, orderNumber)).toBe('');
  fireEvent.click(link(t.orderTracking.contact));
  expect(state.location).toMatchObject({ pathname: '/contact', search: '?type=order' });
  expect(state.location.state).toEqual({ orderNumber });
});

it('allows retrying a failed signed-in history independently of guest lookup', async () => {
  state.auth.user = { id: 'player' };
  getMyOrders
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ state: 'success', orders: [order] });
  mount('/order-tracking');
  expect(await screen.findByRole('alert')).toHaveTextContent('could not load');
  fireEvent.click(button('Retry'));
  expect(await screen.findByRole('article')).toHaveTextContent(orderNumber);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(lookupGuestOrder).not.toHaveBeenCalled();
});

it('prevents concurrent refreshes and shows exact historic delivery, adjustment and refund amounts before removing an unavailable order', async () => {
  rememberTrackingEmail(undefined, orderNumber, email);
  const pending = Promise.withResolvers();
  getOrderDetails
    .mockResolvedValueOnce(receipt)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ state: 'not-found', order: null });
  mount(details);
  const article = await screen.findByRole('article');
  expect(article).toHaveTextContent('Cash on Delivery');
  expect(article).toHaveTextContent('Blue / M');
  expect(screen.getByText('Shipping').nextElementSibling).toHaveTextContent('2.2222 USD');
  expect(screen.getByText('Total').nextElementSibling).toHaveTextContent('37.2222 USD');
  reconnect();
  reconnect();
  expect(getOrderDetails).toHaveBeenCalledTimes(2);
  await act(async () =>
    pending.resolve({
      ...receipt,
      order: {
        ...order,
        shipment: { status: 'delivered', trackingNumber: 'TEST-SHIP-02' },
        paymentStatus: 'partially_refunded',
        refundTotal: 7.1234,
        discountTotal: 2.5,
        taxTotal: 0.5,
        total: 35.2222,
      },
    }),
  );
  expect(screen.getByText('Tracking number').nextElementSibling).toHaveTextContent('TEST-SHIP-02');
  expect(screen.getByText('Shipping status').nextElementSibling).toHaveTextContent('Delivered');
  expect(screen.getByText('Payment status').nextElementSibling).toHaveTextContent('7.1234 USD');
  expect(screen.getByText('Subtotal').nextElementSibling).toHaveTextContent(/^35\.00 USD$/);
  expect(screen.getByText('Discount').nextElementSibling).toHaveTextContent(/^2\.50 USD$/);
  expect(screen.getByText('Tax').nextElementSibling).toHaveTextContent(/^0\.50 USD$/);
  expect(screen.getByText('Total').nextElementSibling).toHaveTextContent('35.2222 USD');
  reconnect();
  expect(await screen.findByRole('alert')).toHaveTextContent('No order matched');
  expect(screen.queryByRole('article')).toBeNull();
  expect(trackingEmail(undefined, orderNumber)).toBe('');
});

it('expires a saved email and clears the receipt without waiting for a new navigation', async () => {
  vi.useFakeTimers();
  rememberTrackingEmail(undefined, orderNumber, email);
  await vi.advanceTimersByTimeAsync(30 * 60 * 1000 - 1000);
  getOrderDetails.mockResolvedValueOnce(receipt).mockResolvedValueOnce(verify);
  await act(async () => {
    mount(details);
  });
  expect(screen.getByRole('article')).toHaveTextContent(orderNumber);
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(getOrderDetails).toHaveBeenLastCalledWith(
    expect.objectContaining({ orderNumber, email: '' }),
  );
  expect(trackingEmail(undefined, orderNumber)).toBe('');
});

it('respects hidden tabs and discards a late shipment after guest verification is cleared', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  rememberTrackingEmail(undefined, orderNumber, email);
  const pending = Promise.withResolvers();
  getOrderDetails
    .mockResolvedValueOnce(receipt)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(verify);
  mount(details);
  await screen.findByRole('article');
  reconnect();
  expect(getOrderDetails).toHaveBeenCalledOnce();
  visibility.mockReturnValue('visible');
  fireEvent(document, new Event('visibilitychange'));
  expect(getOrderDetails).toHaveBeenCalledTimes(2);
  forgetTrackingEmail(undefined, orderNumber);
  await act(async () =>
    pending.resolve({
      ...receipt,
      order: { ...order, shipment: { status: 'shipped', trackingNumber: 'WITHDRAWN' } },
    }),
  );
  expect(getOrderDetails).toHaveBeenCalledTimes(3);
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(screen.queryByRole('article')).toBeNull();
});

it('discards a delayed lookup after switching customers and never treats an account receipt as guest verification', async () => {
  state.auth.user = { id: 'first', email };
  const pending = Promise.withResolvers();
  getOrderDetails.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({
    ...receipt,
    verifiedEmail: undefined,
    order: {
      ...order,
      paymentMethod: 'unknown',
      items: [{ ...order.items[0], name: 'Second jersey' }],
    },
  });
  const refresh = mount(details);
  state.auth.user = { id: 'second', email: 'second@example.test' };
  refresh();
  const article = await screen.findByRole('article');
  expect(article).toHaveTextContent('Not recorded');
  expect(article).toHaveTextContent('Second jersey');
  await act(async () => pending.resolve(receipt));
  expect(screen.queryByText('Jersey')).toBeNull();
  expect(trackingEmail('second', orderNumber)).toBe('');
  expect(getOrderDetails).toHaveBeenLastCalledWith({
    userId: 'second',
    orderNumber,
    email: state.auth.user.email,
  });
});

it('does not promise access for cancelled training, including after a renewed status read', async () => {
  language('ar');
  state.auth.user = { id: 'buyer', email };
  const trainingOrder = {
    ...order,
    paymentStatus: 'paid',
    orderStatus: 'cancelled',
    shippingTotal: 0,
    total: 35,
    items: [
      {
        type: 'digital_training',
        name: 'قوة',
        quantity: 1,
        unitPrice: 35,
        lineTotal: 35,
        durationDays: 30,
      },
    ],
  };
  getOrderDetails
    .mockResolvedValueOnce({ ...receipt, order: trainingOrder })
    .mockResolvedValueOnce({
      ...receipt,
      verifiedEmail: undefined,
      order: { ...trainingOrder, paymentStatus: 'refunded', orderStatus: 'refunded' },
    });
  mount(details);
  expect(await screen.findByRole('article')).toHaveTextContent(
    'الوصول إلى التدريب يحتاج إلى دفع مؤكّد.',
  );
  expect(screen.queryByText('الشحن')).toBeNull();
  expect(trackingEmail('buyer', orderNumber)).toBe(email);
  await act(async () => {
    reconnect();
  });
  expect(screen.getByRole('article')).toHaveTextContent('الوصول إلى التدريب يحتاج إلى دفع مؤكّد.');
  expect(trackingEmail('buyer', orderNumber)).toBe('');
  fireEvent.click(link('استفسر عن هذا الطلب'));
  expect(state.location.state).toEqual({ orderNumber });
});

it('restores only a matching guest receipt when browser history returns to checkout', async () => {
  getOrderDetails.mockResolvedValueOnce(verify);
  mount(details);
  await screen.findByRole('textbox');
  const initial = state.location.key;
  const browserUrl = window.location.href;
  const back = (receipt) =>
    fireEvent(window, new PopStateEvent('popstate', { state: { usr: { receipt } } }));
  try {
    back({ number: orderNumber, scope: 'guest' });
    expect(state.location.key).toBe(initial);
    window.history.replaceState(null, '', '/checkout');
    back({ number: 'LH-ORD-9999999', scope: 'guest' });
    back({ number: orderNumber, scope: 'buyer' });
    expect(state.location.key).toBe(initial);
    back({ number: orderNumber, scope: 'guest' });
    expect(state.location.key).not.toBe(initial);
    expect(state.location.pathname).toBe(details);
    expect(getOrderDetails).toHaveBeenCalledOnce();
  } finally {
    window.history.replaceState(null, '', browserUrl);
  }
});

it('waits for identity before polling, keeps the last receipt through a timeout, and stops polling on unmount', async () => {
  state.auth = { loading: true };
  const pending = Promise.withResolvers();
  getOrderDetails
    .mockResolvedValueOnce({ ...receipt, verifiedEmail: undefined })
    .mockRejectedValueOnce(new Error('timeout'))
    .mockReturnValueOnce(pending.promise);
  const refresh = mount(details);
  expect(screen.getByRole('status')).toHaveTextContent('Loading order');
  expect(getOrderDetails).not.toHaveBeenCalled();
  state.auth = { loading: false, user: { id: 'buyer', email } };
  refresh();
  await screen.findByRole('article');
  await act(async () => {
    reconnect();
  });
  expect(screen.getByRole('article')).toHaveTextContent(orderNumber);
  expect(getOrderDetails).toHaveBeenCalledTimes(2);
  reconnect();
  expect(getOrderDetails).toHaveBeenCalledTimes(3);
  fireEvent.click(link('Ask about this order'));
  expect(state.location.state).toEqual({ orderNumber });
  await act(async () => pending.resolve(receipt));
  reconnect();
  expect(getOrderDetails).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole('article')).toBeNull();
  expect(trackingEmail('buyer', orderNumber)).toBe('');
});

it('retains a paid event registration and its quoted price when hosted session creation fails', async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  state.grant = { methods: ['international_card'] };
  state.bag.removePurchased = vi.fn();
  setItems(event);
  const create = vi
    .spyOn(payments, 'createCheckoutSession')
    .mockRejectedValueOnce(new Error('offline'));
  mount('/checkout');
  fireEvent.click(button('Continue as guest'));
  fireEvent.change(document.querySelector('input[type=email]'), { target: { value: email } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.submit(document.querySelector('form'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Your order was not confirmed');
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0][0]).toMatchObject({
    method: 'international_card',
    accountScope: 'guest',
    shipping: null,
    shippingTotal: 0,
    quotedTotal: 30,
    items: [
      {
        type: 'event',
        id: 'ev01',
        eventPublicId: event.eventPublicId,
        registrationId: event.registrationId,
        quantity: 1,
        lineTotal: 30,
      },
    ],
  });
  expect(state.bag.removePurchased).not.toHaveBeenCalled();
  expect(state.location.pathname).toBe('/checkout');
  expect(screen.getByRole('complementary')).toHaveTextContent('Clinic');
  expect(fetch).not.toHaveBeenCalled();
});

it('waits for training and payment checks before rendering an unavailable state', () => {
  state.grant = { methods: [] };
  state.offers = null;
  setItems({ ...course, price: null });
  const refresh = mount('/checkout');
  expect(screen.getByRole('status')).toHaveTextContent('Checking payment options');
  expect(screen.queryByTestId('training-payment-unavailable')).toBeNull();
  state.grant = { methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] };
  refresh();
  expect(screen.getByRole('status')).toHaveTextContent('Checking payment options');
  state.offers = new Map();
  refresh();
  expect(screen.getByTestId('training-payment-unavailable')).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
});

it('does not represent pending quotes as a missing price or a delivery threshold', () => {
  state.bag.offersPending = true;
  setItems(tee, { ...course, price: null });
  state.bag.subtotal = null;
  const refresh = mount('/cart');
  expect(document.querySelector('.cart-summary')).toHaveTextContent('Updating…');
  expect(screen.queryByText('Price unavailable')).toBeNull();
  expect(document.querySelector('.freeship-track')).toBeNull();
  state.bag.offersPending = false;
  setItems(tee, course);
  refresh();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Add $15.00 to qualify for free delivery in Libya.',
  );
  expect(document.querySelector('.summary-row.total')).toHaveTextContent('$57.22');
});

it('flags reduced stock and failed cart updates without overwriting the stored quantity', async () => {
  setItems({ ...tee, quantity: 2, maxStock: 1 });
  state.bag.inventoryMismatch = true;
  state.bag.updateQuantity.mockResolvedValueOnce(false);
  mount('/cart');
  expect(screen.getByRole('status')).toHaveTextContent('Stock has changed');
  expect(screen.getByText('Available quantity: 1')).toBeVisible();
  expect(button(t.a11y.increase)).toBeDisabled();
  fireEvent.click(button(t.a11y.decrease));
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again');
  expect(screen.getByRole('group')).toHaveTextContent('2');
});

it('only offers printing while the verified order is visible', async () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => {});
  getOrderDetails.mockResolvedValueOnce(verify).mockResolvedValueOnce(receipt);
  mount(details);
  const input = await screen.findByRole('textbox');
  expect(screen.queryByRole('button', { name: /print/i })).toBeNull();
  fireEvent.change(input, { target: { value: email } });
  fireEvent.click(button('Verify Order'));
  fireEvent.click(await screen.findByRole('button', { name: 'Print or save PDF' }));
  expect(print).toHaveBeenCalledOnce();
});
