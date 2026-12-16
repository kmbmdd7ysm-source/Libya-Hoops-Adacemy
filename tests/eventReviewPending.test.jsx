import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import storefront from '../api/storefront';
import { eventReceipt } from '../server/event-registration';
import { createEventRegistration } from '../src/services/eventRegistrations';
import { LanguageProvider, useLanguage } from '../src/context/LanguageContext';
import EventDetailPage from '../src/pages/EventDetailPage';

const addItem = vi.hoisted(() => vi.fn());
vi.mock('../src/context/CartContext', () => ({
  useCart: () => ({ addItem }),
  cartKey: vi.fn(),
}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock('../src/context/CommerceContext', () => ({ useCommerce: () => ({}) }));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));
vi.mock('../src/data/events', async (load) => ({
  ...(await load()),
  getEvent: (slug) => ({
    id: 'ev9000',
    slug,
    verified: true,
    title: 'Fixture',
    description: 'Fixture',
    venue: 'Fixture',
    coverImage: '/fixture.webp',
    status: 'open',
    remaining: 1,
    startDate: '2099-01-01',
    registrationDeadline: '2099-01-01',
    price: 0,
  }),
}));

const review = {
  registrationPublicId: 'LHA-EVR-0009000',
  orderPublicId: null,
  status: 'PENDING',
  reviewPending: true,
  price: null,
  currencyCode: null,
};
const input = { customerName: 'Test Runner', email: 'player@example.invalid' };
const local = '/api/storefront?action=event';
const central = 'https://center.invalid/api/v1/public/lha/events/LHA-EVENT-EV9000/register';
beforeEach(() => {
  vi.stubEnv('CENTER_VISION_API_BASE_URL', 'https://center.invalid/api');
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubGlobal('fetch', vi.fn());
  localStorage.clear();
  addItem.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
});

it.each([null, 0, '0', '0.0000'])(
  'passes an explicit free review at %j through the gateway and service without any order',
  async (price) => {
    const record = { ...review, price, currencyCode: price === null ? null : 'USD' };
    const receipt = await eventReceipt('', { ...record, privateNote: 'private' }, input.email);
    expect(fetch).not.toHaveBeenCalled();
    expect(receipt).toEqual(record);
    fetch.mockResolvedValueOnce(Response.json({ ok: true, ...receipt }));
    await expect(createEventRegistration('ev9000', input)).resolves.toMatchObject({
      status: 'PENDING',
      reviewPending: true,
      trusted_price: price,
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([local]);
  },
);

it.each([
  { status: 'CONFIRMED' },
  { status: 'WAITLISTED' },
  { orderPublicId: undefined },
  { orderPublicId: 'LH-ORD-0009000', currencyCode: 'USD', price: '15' },
  { price: undefined },
  { price: false },
  { price: '' },
  { price: '0.00000' },
  { price: '0.0001' },
  { price: '1e-20' },
  { price: -1 },
  { price: 1 },
  { currencyCode: 'usd' },
  { currencyCode: ['USD'] },
  { reviewPending: 'true' },
  { reviewPending: false },
  { reviewPending: null },
])('rejects inconsistent review data at both boundaries without lookup %#', async (patch) => {
  const record = JSON.parse(JSON.stringify({ ...review, ...patch }));
  expect(await eventReceipt('', record, input.email)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(Response.json({ ok: true, ...record }));
  await expect(createEventRegistration('ev9000', input)).rejects.toThrow(
    'registration_service_unavailable',
  );
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([local]);
});

it('shows the localized pending status through a real storefront submission without cart or payment', async () => {
  fetch.mockImplementation(async (url, options) => {
    if (url === central) return Response.json({ ...review, price: '0.00', currencyCode: 'LYD' });
    if (url !== local) throw Error('Unexpected request');
    return storefront(
      {
        method: options.method,
        query: { action: 'event' },
        headers: {
          host: 'shop.invalid',
          origin: 'https://shop.invalid',
          'content-type': 'application/json',
        },
        body: JSON.parse(options.body),
      },
      {
        setHeader() {},
        status(status) {
          return { json: (data) => Response.json(data, { status }) };
        },
      },
    );
  });
  let language;
  function Page() {
    language = useLanguage();
    return <EventDetailPage />;
  }
  const { container } = render(
    <MemoryRouter initialEntries={['/events/fixture']}>
      <LanguageProvider>
        <Routes>
          <Route path="/events/:slug" element={<Page />} />
        </Routes>
      </LanguageProvider>
    </MemoryRouter>,
  );
  const form = container.querySelector('.event-registration');
  fireEvent.change(form.querySelector('[autocomplete=name]'), {
    target: { value: input.customerName },
  });
  fireEvent.change(form.querySelector('[type=email]'), { target: { value: input.email } });
  await act(async () => fireEvent.submit(form));
  expect(form.querySelector('[role=status]')?.textContent).toBe('Pending');
  act(() => language.setLang('ar'));
  expect(form.querySelector('[role=status]')?.textContent).toBe('قيد الانتظار');
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([local, central]);
  expect(addItem).not.toHaveBeenCalled();
});
