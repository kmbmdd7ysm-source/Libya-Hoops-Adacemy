import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { LanguageProvider } from '../src/context/LanguageContext';
import { STORAGE_KEYS } from '../src/config';
import { resolveShipping } from '../src/config/shipping';
import { getTraining } from '../src/data/onlineTraining';
import { publicShareUrl } from '../src/utils/sharing';
import { catalogCards, catalogPrice } from '../src/utils/catalog';
import { useCatalogInventory } from '../src/hooks/useCatalogInventory';
import { useTrainingOffers, withTrainingOffer } from '../src/services/trainingOffers';
import { isQuotedTrainingPlan } from '../src/utils/commerceGuard';
import {
  getSearchSuggestions,
  normalizeSearchText,
  searchFacets,
  searchSite,
} from '../src/utils/search';
import { sendContactInquiry } from '../src/services/formspree';
import ContactPage from '../src/pages/ContactPage';
import FavoritesPage from '../src/pages/FavoritesPage';
import HomeDeferredContent from '../src/pages/HomeDeferredContent';
import OnlineTrainingPage from '../src/pages/OnlineTrainingPage';
import SearchPage from '../src/pages/SearchPage';
import TrainingDetailPage from '../src/pages/TrainingDetailPage';

const state = vi.hoisted(() => ({ country: 'LY', add: vi.fn() }));
vi.mock('../src/services/formspree', () => ({ sendContactInquiry: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../src/context/CartContext', () => ({
  useCart: () => ({ addItem: state.add }),
  cartKey: (...keys) => keys.join(':'),
}));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({
    convert: Number,
    format: String,
    currency: 'USD',
    countryCode: state.country,
  }),
}));
vi.mock('../src/hooks/useWishlist', () => ({
  useWishlist: () => ({ ids: ['ot10'], has: () => false }),
}));
vi.mock('../src/context/UserDataContext', () => ({ useUserData: () => null }));
vi.mock('../src/context/CompareContext', () => ({ useCompare: () => ({ has: () => false }) }));

const flight = {
  publicId: 'LHA-ONLINE-OT10',
  currency: 'USD',
  price: 37,
  tiers: { monthly: 37, annual: 274 },
};
const route = '/online-training/vert-code-elite';
const methods = { methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] };
const request = vi.fn();
const reply = (offers) =>
  request.mockImplementation(async (url) => {
    if (url === '/api/commerce-settings?view=training-offers') return Response.json({ offers });
    if (url === '/api/commerce-settings?view=payment-methods') return Response.json(methods);
    return Response.json({ authority: 'not-enabled', variants: [] });
  });
beforeEach(() => {
  state.country = 'LY';
  state.add.mockReset();
  sendContactInquiry.mockReset();
  vi.stubGlobal('fetch', request.mockReset());
  reply([flight]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});
function show(path, element) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <LanguageProvider>
          <Routes>
            <Route path="/online-training/:slug" element={<TrainingDetailPage />} />
            <Route path="*" element={element} />
          </Routes>
        </LanguageProvider>
      </MemoryRouter>
    </HelmetProvider>,
  );
}

it.each([
  ['أبيض', 'ابيض'],
  ['أحمر', 'احمر'],
  ['أَكاديميّة', 'اكاديمية'],
  ['إعداد', 'اعداد'],
  ['مؤتمر', 'موتمر'],
  ['آفاق', 'افاق'],
  ['Café', 'cafe'],
])('keeps the words intact in %s and returns the same ordered results', (marked, plain) => {
  expect(normalizeSearchText(marked)).toBe(plain);
  expect(searchSite(marked)).toEqual(searchSite(plain));
  expect(getSearchSuggestions(marked)).toEqual(getSearchSuggestions(plain));
});

it('keeps real Arabic color matches and never treats punctuation as browsing the directory', () => {
  expect(searchSite('ابيض').products.length).toBeGreaterThan(0);
  expect(searchSite('احمر').products.length).toBeGreaterThan(0);
  for (const input of ['!!!', 'ـَـ', '…؟', '•']) {
    expect(searchSite(input).total).toBe(0);
    expect(getSearchSuggestions(input)).toEqual([]);
  }
  expect(searchSite('   ')).toEqual(searchSite(''));
  expect(searchSite('').total).toBeGreaterThan(0);
});

it('finds age intersections, exact groups and open-ended ages without claiming team eligibility', () => {
  const byAge = (...ages) =>
    searchSite('', 999, { types: ['programs'], ages }).programs.map((row) => row.ages.en);
  for (const age of searchFacets.ages) expect(byAge(age).length).toBeGreaterThan(0);
  expect(byAge('6–9')).toEqual(['Ages 6–11']);
  expect(byAge('٨–١١')).toEqual(byAge('8-11'));
  expect(byAge('11–12')).toEqual(['Ages 6–11', 'Ages 12–17', 'Ages 12+']);
  expect(byAge('18+')).not.toContain('Ages 12–17');
  expect(byAge('16+')).toContain('Ages 15+');
  expect(byAge('10–13', '14–18')).not.toContain('Team-based');
  expect(byAge('12-17', '12-17')).toEqual(['Ages 12–17']);
  expect(byAge('All ages')).toEqual(byAge('جميع الأعمار'));
  expect(byAge('20–10', 'unknown')).toEqual([]);
});

it.each(['', '?plan=annual&plan=monthly', '?plan=three-months', '?plan=not-a-plan'])(
  'accepts only a single public tier from the requested program %s',
  (search) => {
    const origin = 'https://academy.example';
    expect(publicShareUrl(origin, { pathname: route, search })).toBe(origin + route);
    expect(
      publicShareUrl(origin, { pathname: '/online-training/missing', search: '?plan=monthly' }),
    ).toBe(origin + '/online-training/missing');
    expect(
      publicShareUrl(origin, {
        pathname: '/online-training/complete-ball-handling',
        search: '?plan=monthly',
      }),
    ).toBe(origin + '/online-training/complete-ball-handling');
  },
);

it.each(['ar', 'en'])(
  'copies only the selected plan and restores the same central price in %s',
  async (lang) => {
    localStorage.setItem(STORAGE_KEYS.language, lang);
    const writeText = vi.fn();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      const first = show(route + '?plan=annual&email=private#private');
      await waitFor(() =>
        expect(first.container.querySelector('.training-active-price')).toHaveTextContent('274'),
      );
      fireEvent.click(first.container.querySelector('.share-trigger'));
      fireEvent.click(document.querySelector('.share-destinations button'));
      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(location.origin + route + '?plan=annual'),
      );
      first.unmount();
      const copied = new URL(writeText.mock.calls[0][0]);
      const second = show(copied.pathname + copied.search);
      expect(second.container.querySelector('input[value=annual]')).toBeChecked();
      await waitFor(() =>
        expect(second.container.querySelector('.training-active-price')).toHaveTextContent('274'),
      );
    } finally {
      delete navigator.clipboard;
    }
  },
);

it.each([
  ['/', HomeDeferredContent],
  ['/favorites', FavoritesPage],
  ['/search?q=flight', SearchPage],
  ['/online-training', OnlineTrainingPage],
])('uses one offer request per view to update the Flight price in %s', async (path, Page) => {
  const view = show(path, <Page />);
  const active = () =>
    view.container.querySelector('[data-training="vert-code-elite"] [data-catalog-link="annual"]');
  await waitFor(() => expect(active()).toHaveTextContent('274'));
  expect(request.mock.calls.filter(([url]) => url.endsWith('training-offers'))).toHaveLength(1);
  expect(
    request.mock.calls.filter(([url]) => url.endsWith('center-vision-inventory')).length,
  ).toBeLessThanOrEqual(1);
  reply([{ ...flight, tiers: { ...flight.tiers, annual: 243 } }]);
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(active()).toHaveTextContent('243'));
  expect(getTraining('vert-code-elite').purchaseOptions[1].price).toBe(280);
});

it.each(['annual', 'monthly'])(
  'checks every cash option when only %s is available',
  async (valid) => {
    reply([{ ...flight, availablePeriods: [valid] }]);
    const list = show('/online-training', <OnlineTrainingPage />);
    await waitFor(() => expect(screen.queryByTestId('training-payment-unavailable')).toBeNull());
    const duration = list.container.querySelector('select[name="duration"]');
    fireEvent.change(duration, { target: { value: valid === 'annual' ? '1m' : '12m' } });
    await screen.findByTestId('training-payment-unavailable');
    fireEvent.change(duration, { target: { value: valid === 'annual' ? '12m' : '1m' } });
    await waitFor(() => expect(screen.queryByTestId('training-payment-unavailable')).toBeNull());
    list.unmount();
    const detail = show(route + '?plan=' + valid);
    const buy = () => detail.container.querySelector('.purchase-primary');
    await waitFor(() => expect(buy()).toBeEnabled());
    fireEvent.click(buy());
    expect(state.add).toHaveBeenCalledWith(
      expect.objectContaining({ purchaseOption: valid, price: flight.tiers[valid] }),
    );
    const other = valid === 'annual' ? 'monthly' : 'annual';
    fireEvent.click(detail.container.querySelector('input[value=' + other + ']'));
    await waitFor(() => expect(buy()).toBeDisabled());
    detail.unmount();
    state.country = 'TN';
    const foreign = show('/online-training', <OnlineTrainingPage />);
    await waitFor(() =>
      expect(foreign.container.querySelector('[data-catalog-link=annual]')).toHaveTextContent(
        '274',
      ),
    );
    expect(screen.getByTestId('training-payment-unavailable')).toHaveTextContent(
      'address in Libya',
    );
    expect(foreign.container.querySelector('#training-country')).toBeVisible();
    foreign.unmount();
    const unavailable = show(route + '?plan=' + (valid === 'annual' ? 'monthly' : 'annual'));
    await screen.findByTestId('training-payment-unavailable');
    expect(unavailable.container.querySelector('#training-country')).toBeNull();
    unavailable.unmount();
    const address = show(route + '?plan=' + valid);
    await screen.findByTestId('training-payment-unavailable');
    expect(address.container.querySelector('#training-country')).toBeVisible();
    expect(address.container.querySelector('.purchase-primary')).toBeDisabled();
  },
);

it('withdraws public course offers and the purchase action on connection loss', async () => {
  const detail = show(route + '?plan=annual');
  const course = () =>
    [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map((tag) => JSON.parse(tag.textContent))
      .find((row) => row['@type'] === 'Course');
  await waitFor(() => expect(course().offers.price).toBe(274));
  act(() => window.dispatchEvent(new Event('offline')));
  expect(detail.container.querySelector('.purchase-primary')).toBeDisabled();
  expect(course().offers).toBeUndefined();
  reply([]);
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(4));
  expect(course().offers).toBeUndefined();
});

it('does not interrupt a pending visibility refresh, and clears a timed out quote before recovery', async () => {
  vi.useFakeTimers();
  const hook = renderHook(useTrainingOffers);
  await act(() => vi.advanceTimersByTimeAsync(119_000));
  expect(isQuotedTrainingPlan('ot10', 'annual', 274, hook.result.current)).toBe(true);
  const pending = Promise.withResolvers();
  request.mockReturnValueOnce(pending.promise);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  const signal = request.mock.lastCall[1].signal;
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(request).toHaveBeenCalledTimes(2);
  expect(signal.aborted).toBe(false);
  await act(() => vi.advanceTimersByTimeAsync(9000));
  expect(signal.aborted).toBe(true);
  expect(hook.result.current).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(111_000));
  expect(request).toHaveBeenCalledTimes(3);
  expect(isQuotedTrainingPlan('ot10', 'annual', 274, hook.result.current)).toBe(true);
  await act(async () => pending.reject(new Error('late timeout')));
  expect(isQuotedTrainingPlan('ot10', 'annual', 274, hook.result.current)).toBe(true);
  request.mockRejectedValueOnce(new Error('connection lost'));
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  expect(hook.result.current).toBeNull();
});

it('refreshes a visible price table and rejects a retained old quote after expiry', async () => {
  vi.useFakeTimers();
  const hook = renderHook(useTrainingOffers);
  await act(() => vi.advanceTimersByTimeAsync(0));
  const old = hook.result.current;
  expect(isQuotedTrainingPlan('ot10', 'annual', 274, old)).toBe(true);
  reply([{ ...flight, tiers: { monthly: 37, annual: 225 } }]);
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  expect(isQuotedTrainingPlan('ot10', 'annual', 225, hook.result.current)).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(withTrainingOffer(getTraining('vert-code-elite'), old).centralOffer).toBe(false);
  hook.unmount();
  await act(() => vi.advanceTimersByTimeAsync(240_000));
  expect(request).toHaveBeenCalledTimes(2);
});

function contact() {
  const { container } = show('/contact', <ContactPage />);
  const name = container.querySelector('[autocomplete="name"]');
  const email = container.querySelector('input[type="email"]');
  const message = container.querySelector('textarea');
  const consent = container.querySelector('input[type="checkbox"]');
  const submit = () => fireEvent.submit(container.querySelector('form'));
  const fill = (field, value) => fireEvent.change(field, { target: { value } });
  fill(name, 'عميل');
  fill(email, 'client@example.invalid');
  fill(message, 'استفسار');
  fireEvent.click(consent);
  return { name, message, email, consent, submit, fill };
}

it.each(['sent', 'queued', 'rejected'])(
  'keeps newer edits after a slow earlier inquiry is %s',
  async (result) => {
    const pending = Promise.withResolvers();
    sendContactInquiry
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ queued: false });
    const { fill, message, submit } = contact();
    submit();
    fill(message, 'رسالة جديدة');
    submit();
    expect(sendContactInquiry).toHaveBeenCalledTimes(1);
    await act(async () => {
      if (result === 'rejected') pending.reject(new Error('failed'));
      else pending.resolve({ queued: result === 'queued' });
    });
    expect(message).toBeInTheDocument();
    expect(message.value).toBe('رسالة جديدة');
    expect(screen.queryByRole('alert')).toBeNull();
    submit();
    await screen.findByRole('status');
    expect(sendContactInquiry.mock.calls.map(([data]) => data.message)).toEqual([
      'استفسار',
      'رسالة جديدة',
    ]);
  },
);

it('never applies a late receipt to a draft whose consent was withdrawn', async () => {
  const pending = Promise.withResolvers();
  sendContactInquiry.mockReturnValueOnce(pending.promise);
  const { consent, submit } = contact();
  submit();
  fireEvent.click(consent);
  await act(async () => pending.resolve({ queued: false }));
  expect(consent).not.toBeChecked();
  submit();
  expect(sendContactInquiry).toHaveBeenCalledTimes(1);
  expect(sendContactInquiry.mock.calls[0][0]).not.toHaveProperty('consent');
});

it('matches the gateway limits in Unicode code points, preserves Arabic text and refuses NUL', async () => {
  const { name, message, email, fill, submit } = contact();
  for (const [field, bad, good] of [
    [name, 'م'.repeat(161), 'م'.repeat(160)],
    [email, 'a'.repeat(232) + '@test.net', 'a'.repeat(231) + '@test.net'],
    [message, 'س\0م', 'سليم'],
    [message, '🏀'.repeat(5001), '🏀'.repeat(5000)],
  ]) {
    fill(field, bad);
    submit();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(sendContactInquiry).not.toHaveBeenCalled();
    fill(field, good);
  }
  sendContactInquiry.mockRejectedValueOnce(new Error('network'));
  submit();
  await screen.findByRole('alert');
  expect(sendContactInquiry.mock.calls[0][0].message).toBe('🏀'.repeat(5000));
  expect(message).toHaveValue('🏀'.repeat(5000));
});

it('filters and sorts by the current matching SKU quote with legacy price fallback', async () => {
  const variants = [
    { sku: 'BL-L', color: 'black', size: 'L', stock: 1 },
    { sku: 'BL-M', color: 'black', size: 'M', stock: 1 },
    { sku: 'WH-M', color: 'white', size: 'M', stock: 1 },
  ];
  const product = { price: 18, colors: [{ key: 'black' }, { key: 'white' }], variants };
  request.mockResolvedValueOnce(
    Response.json({
      authority: 'center-vision',
      variants: [
        { sku: 'BL-L', available: 0, price: 7 },
        { sku: 'BL-M', available: 5, price: 22 },
        { sku: 'WH-M', available: 3 },
      ],
    }),
  );
  const { result } = renderHook(useCatalogInventory);
  await waitFor(() => expect(result.current?.['BL-M']).toBe(5));
  expect(catalogPrice(product, result.current, 'black')).toBe(22);
  expect(catalogPrice(product, result.current, 'black', 'L')).toBe(7);
  expect(catalogPrice(product, result.current, 'white', 'M')).toBe(18);
  expect(catalogPrice(product, result.current, 'white', 'L')).toBe(18);
  const colors = (patch) =>
    catalogCards(
      [product],
      { colors: [], q: '', sizes: ['M'], ...patch },
      'price-asc',
      String,
      result.current,
    ).map((card) => card.color);
  expect(colors({})).toEqual(['white', 'black']);
  expect(colors({ priceMin: '20' })).toEqual(['black']);
  expect(colors({ priceMax: '20', colors: ['black'] })).toEqual([]);
  expect(colors({ sizes: ['L'], priceMax: '10', inStock: true })).toEqual([]);
  const filtered = catalogCards(
    [product],
    { colors: [], q: '', sizes: ['L', 'M'], priceMax: '10' },
    'price-asc',
    String,
    result.current,
  );
  expect(filtered).toMatchObject([
    { color: 'black', price: 7, choices: [{ key: 'black', quoteSize: 'L' }] },
  ]);
});

it.each([69.99, 70, 70.01])(
  'keeps the approved shipping boundary at %s even when the exchange rate changes',
  (subtotalUsd) => {
    for (const usdToLydRate of [9, 10]) {
      const quote = resolveShipping('LY', { subtotalUsd, usdToLydRate });
      expect(quote.amount).toBe(subtotalUsd < 70 ? 20 : 0);
      expect(quote.canonicalAmount).toBe(
        subtotalUsd < 70 ? Math.round(2000 / usdToLydRate) / 100 : 0,
      );
    }
  },
);
