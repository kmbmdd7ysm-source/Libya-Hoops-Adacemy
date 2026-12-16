import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import OrderTrackingPage from '../src/pages/OrderTrackingPage';
import OrderDetailPage from '../src/pages/OrderDetailPage';
import CookieBanner from '../src/components/layout/CookieBanner';
import { CookieProvider, useCookies } from '../src/context/CookieContext';
import { STORAGE_KEYS } from '../src/config';
import { translations } from '../src/data/translations';
import { getMyOrders, getOrderDetails, lookupGuestOrder } from '../src/services/orders';
import {
  trackingEmail,
  forgetTrackingEmail,
  rememberTrackingEmail,
} from '../src/services/orderVerification';

const auth = vi.hoisted(() => ({ user: null }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/context/LanguageContext', () => ({
  useLanguage: () => ({ lang: 'en', pick: (value) => value.en, t: translations.en }),
}));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));
vi.mock('../src/services/orders', () => ({
  getMyOrders: vi.fn(),
  getOrderDetails: vi.fn(),
  lookupGuestOrder: vi.fn(),
}));

const email = 'customer@example.com';
const orderNumber = 'LH-ORD-1234567';
const order = {
  id: '1',
  orderNumber,
  createdAt: '2025-01-13T12:00:00Z',
  orderStatus: 'confirmed',
  paymentStatus: 'paid',
  fulfillmentStatus: 'pending',
  currency: 'USD',
  displayCurrency: 'LYD',
  total: 15,
  displayTotal: 82.13,
  receiptDecimals: { displayTotal: '82.1255' },
  displaySubtotal: 82.1255,
  shippingTotal: 0,
  items: [
    {
      type: 'training',
      name: 'Mobility',
      durationDays: 30,
      quantity: 1,
      displayUnitPrice: 82.1255,
      displayLineTotal: 82.1255,
    },
  ],
};
const verified = { state: 'success', order, source: 'cloud', verifiedEmail: email };
const detail = '/order-tracking/' + orderNumber;
function mount(path = '/order-tracking') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/order-tracking" element={<OrderTrackingPage />} />
        <Route path="/order-tracking/:orderNumber" element={<OrderDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}
const edit = (input, value) => fireEvent.change(input, { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
afterEach(() => {
  auth.user = null;
  forgetTrackingEmail(undefined, orderNumber);
  localStorage.removeItem(STORAGE_KEYS.consent);
  vi.resetAllMocks();
});

it('ignores a superseded lookup and carries only the verified email to the historical receipt', async () => {
  const first = Promise.withResolvers();
  lookupGuestOrder.mockReturnValueOnce(first.promise).mockResolvedValueOnce(verified);
  getOrderDetails.mockResolvedValueOnce(verified);
  mount();
  const [number, address] = screen.getAllByRole('textbox');
  const track = () => click(translations.en.orderTracking.track);
  track();
  expect(number).toHaveFocus();
  edit(number, orderNumber);
  track();
  expect(address).toHaveFocus();
  expect(lookupGuestOrder).not.toHaveBeenCalled();
  edit(address, 'old@example.com');
  track();
  edit(address, email.toUpperCase());
  await act(async () => first.resolve(verified));
  expect(trackingEmail(undefined, orderNumber)).toBe('');
  expect(getOrderDetails).not.toHaveBeenCalled();
  track();
  expect(await screen.findByText('Mobility · 30 days')).toBeVisible();
  expect(getOrderDetails).toHaveBeenCalledWith(expect.objectContaining({ orderNumber, email }));
  expect(screen.getByText('Total').nextElementSibling).toHaveTextContent('82.1255 LYD');
  expect(screen.queryByText('Shipping')).toBeNull();
  expect(screen.getByText(/Training access follows verification/)).toBeVisible();
  fireEvent.click(screen.getByText('Back to Order Tracking'));
  expect(screen.getAllByRole('textbox').map((input) => input.value)).toEqual([orderNumber, '']);
});

it('recovers from an outage and a mismatch without suggesting training access for an offline snapshot', async () => {
  getOrderDetails
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({ state: 'not-found' })
    .mockResolvedValueOnce({ ...verified, source: 'local' });
  mount(detail);
  expect(await screen.findByRole('alert')).toHaveTextContent(/temporarily unavailable/);
  click('Retry');
  await screen.findByText(/No order matched/);
  click('Change email');
  const input = screen.getByRole('textbox');
  expect(input).toHaveFocus();
  edit(input, 'bad');
  click('Verify Order');
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(getOrderDetails).toHaveBeenCalledTimes(2);
  edit(input, email);
  click('Verify Order');
  expect(await screen.findByText(/last order update/)).toBeVisible();
  expect(screen.queryByText(/Training access/)).toBeNull();
});

it('hides a receipt and clears verification when reconnect loses authorization', async () => {
  rememberTrackingEmail(undefined, orderNumber, email);
  getOrderDetails.mockResolvedValueOnce(verified).mockRejectedValueOnce({ status: 403 });
  mount(detail);
  await screen.findByRole('article');
  fireEvent(window, new Event('online'));
  await screen.findByRole('alert');
  expect(screen.queryByRole('article')).toBeNull();
  expect(trackingEmail(undefined, orderNumber)).toBe('');
  click('Change email');
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('discards a restored receipt if verification is withdrawn during retrieval', async () => {
  rememberTrackingEmail(undefined, orderNumber, email);
  const pending = Promise.withResolvers();
  getOrderDetails.mockReturnValueOnce(pending.promise);
  mount(detail);
  forgetTrackingEmail(undefined, orderNumber);
  await act(async () => pending.resolve(verified));
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(screen.queryByRole('article')).toBeNull();
});

it('retains partial history while retrying and removes it after an account switch', async () => {
  auth.user = { id: 'a' };
  const pending = Promise.withResolvers();
  getMyOrders
    .mockResolvedValueOnce({ state: 'partial', orders: [order] })
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ state: 'success', orders: [] });
  const view = render(
    <MemoryRouter>
      <OrderTrackingPage />
    </MemoryRouter>,
  );
  await screen.findByText(/Some orders/);
  click('Retry');
  expect(screen.getByText('Retrying…')).toBeDisabled();
  expect(screen.getByRole('article')).toHaveTextContent('82.1255 LYD');
  auth.user = { id: 'b' };
  view.rerender(
    <MemoryRouter>
      <OrderTrackingPage />
    </MemoryRouter>,
  );
  await screen.findByText('No orders yet.');
  await act(async () => pending.resolve({ state: 'success', orders: [order] }));
  expect(screen.queryByRole('article')).toBeNull();
  expect(getMyOrders).toHaveBeenLastCalledWith('b');
});

function Preferences() {
  const { openPreferences } = useCookies();
  return (
    <>
      <button onClick={openPreferences}>Review</button>
      <CookieBanner />
    </>
  );
}
it('discards unsaved analytics changes and persists explicit withdrawal', () => {
  render(
    <MemoryRouter>
      <CookieProvider>
        <Preferences />
      </CookieProvider>
    </MemoryRouter>,
  );
  click('Accept All');
  click('Review');
  const analytics = () => screen.getByRole('checkbox', { name: /Analytics/ });
  fireEvent.click(analytics());
  click('Close');
  click('Review');
  expect(analytics()).toBeChecked();
  fireEvent.click(analytics());
  click('Save Preferences');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.consent))).toMatchObject({
    necessary: true,
    analytics: false,
  });
});
