import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { LanguageProvider } from '../src/context/LanguageContext';
import { STORAGE_KEYS } from '../src/config';
import { translations } from '../src/data/translations';
import { events } from '../src/data/events';
import { onlineTraining, suppliedTrainingPrograms } from '../src/data/onlineTraining';
import { readScoped, scopeKey } from '../src/services/sync/storage';
import { commerceRefreshMs } from '../src/services/commerceSettings';
import Newsletter from '../src/components/common/Newsletter';
import OnlineTrainingPage from '../src/pages/OnlineTrainingPage';
import TrainingDetailPage from '../src/pages/TrainingDetailPage';
import EventDetailPage from '../src/pages/EventDetailPage';

const customer = vi.hoisted(() => ({
  user: null,
  loading: false,
  favorites: new Set(),
  add: vi.fn(),
}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => customer }));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({
    format: (value) => value + ' USD',
    convert: Number,
    currency: 'USD',
    countryCode: 'LY',
  }),
}));
vi.mock('../src/context/CartContext', async (load) => ({
  ...(await load()),
  useCart: () => ({ addItem: customer.add }),
}));
vi.mock('../src/context/UserDataContext', () => ({
  useUserData: () => ({
    hasWishlist: (id) => customer.favorites.has(id),
    toggleWishlist: (id) => customer.favorites.delete(id) || customer.favorites.add(id),
  }),
}));

const request = vi.fn();
const originalEvents = events.slice();
const originalPrograms = onlineTraining.slice();
const [initialDirection, language, bodyDir] = [
  document.documentElement.dir,
  document.documentElement.lang,
  document.body.dir,
];
const initialLocation = location.href;
const planKey = 'lha.training-plan.ot10';
beforeEach(() => {
  customer.user = null;
  customer.loading = false;
  customer.favorites.clear();
  customer.add.mockReset();
  vi.stubGlobal('fetch', request.mockReset().mockRejectedValue(Error('offline')));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState({}, '', initialLocation);
  events.splice(0, events.length, ...originalEvents);
  onlineTraining.splice(0, onlineTraining.length, ...originalPrograms);
  document.documentElement.dir = initialDirection;
  document.documentElement.lang = language;
  document.body.dir = bodyDir;
  localStorage.removeItem(STORAGE_KEYS.language);
  localStorage.removeItem(scopeKey(planKey, 'learner'));
});

function Location() {
  const location = useLocation();
  return <span data-testid="route">{location.pathname + location.search}</span>;
}
function show(path, locale = 'en') {
  localStorage.setItem(STORAGE_KEYS.language, locale);
  const view = () => (
    <HelmetProvider>
      <LanguageProvider>
        <MemoryRouter initialEntries={[path]}>
          <Location />
          <Routes>
            <Route path="/online-training" element={<OnlineTrainingPage />} />
            <Route path="/online-training/:slug" element={<TrainingDetailPage />} />
            <Route path="/events/:slug" element={<EventDetailPage />} />
            <Route path="/mail" element={<Newsletter compact />} />
          </Routes>
        </MemoryRouter>
      </LanguageProvider>
    </HelmetProvider>
  );
  const ui = render(view());
  return () => ui.rerender(view());
}
const button = (name) => screen.getByRole('button', { name });
const change = (input, value) => fireEvent.change(input, { target: { value } });
const route = () => screen.getByTestId('route').textContent;
const standard = {
  publicId: 'LHA-ONLINE-OT01',
  currency: 'USD',
  price: 34,
  tiers: { standard: 34 },
};
const flight = {
  publicId: 'LHA-ONLINE-OT10',
  currency: 'USD',
  price: 32,
  tiers: { monthly: 32, annual: 270 },
};
function quotes(...offers) {
  request.mockImplementation(async (url) => {
    if (url === '/api/commerce-settings?view=training-offers') return Response.json({ offers });
    if (url === '/api/commerce-settings?view=payment-methods')
      return Response.json({ methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] });
    throw Error('Unknown service');
  });
}
it('preserves attribution through chip and empty-result resets and quotes the selected standard course', async () => {
  quotes(standard);
  await act(async () => {
    show('/online-training?ref=coach&goal=invalid&duration=invalid');
  });
  expect(button('All Training')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(button('Basketball Skills'));
  fireEvent.click(button('4 Weeks'));
  expect(route()).toBe('/online-training?ref=coach&goal=skills&duration=4w');
  expect(screen.getByRole('combobox', { name: 'Training goal' })).toHaveValue('skills');
  expect(screen.getByRole('combobox', { name: 'Program length' })).toHaveValue('4w');
  expect(screen.queryByTestId('training-payment-unavailable')).toBeNull();
  const link = '/online-training/complete-ball-handling';
  expect(document.querySelector('a[href="' + link + '"]').closest('article')).toHaveTextContent(
    '34 USD',
  );
  fireEvent.click(button('12 Months'));
  expect(screen.getByText('No programs match this goal and duration.')).toBeVisible();
  expect(document.querySelector('a[href="' + link + '"]')).toBeNull();
  fireEvent.click(button('Show all programs'));
  expect(route()).toBe('/online-training?ref=coach');
  fireEvent.click(button('12 Months'));
  expect(screen.getByTestId('training-payment-unavailable')).toBeVisible();
  fireEvent.click(button('Any Duration'));
  expect(screen.queryByTestId('training-payment-unavailable')).toBeNull();
  expect(route()).toBe('/online-training?ref=coach');
  fireEvent.click(button('Strength & Conditioning'));
  fireEvent.click(button('Clear filters'));
  expect(route()).toBe('/online-training?ref=coach');
  await act(async () => fireEvent.click(document.querySelector('a[href="' + link + '"]')));
  fireEvent.click(button('Add to bag'));
  expect(customer.add).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'training',
      id: 'ot01',
      purchaseOption: null,
      quantity: 1,
      href: link,
      price: 34,
      fulfillmentType: 'digital_training',
      key: 'training:ot01:default',
    }),
  );
});

it.each(['en', 'ar'])(
  'keeps tier names accessible without repeating the heading on each card row in %s',
  async (lang) => {
    quotes(flight);
    await act(async () => {
      show('/online-training', lang);
    });
    const program = onlineTraining.find((item) => item.id === 'ot10');
    const card = document.querySelector('.training-discovery [data-training="vert-code-elite"]');
    expect(card).toHaveTextContent(program.recommendedAge[lang]);
    expect(card).toHaveTextContent(program.level[lang]);
    for (const option of program.purchaseOptions) {
      const link = card.querySelector(`[data-catalog-link="${option.id}"]`);
      expect(link).toHaveAttribute('href', '/online-training/vert-code-elite?plan=' + option.id);
      expect(link).not.toHaveTextContent(program.title[lang]);
      expect(link).toHaveTextContent(option.duration[lang]);
      expect(link).toHaveTextContent(flight.tiers[option.id] + ' USD');
      expect(link).toHaveAccessibleName(
        [program.title[lang], option.duration[lang], flight.tiers[option.id] + ' USD'].join(' '),
      );
    }
  },
);

it('does not mistake a suspended catalog for a filter mismatch or a payments outage', async () => {
  onlineTraining.splice(
    0,
    onlineTraining.length,
    ...originalPrograms.filter((p) => p.available === false),
  );
  quotes(standard);
  await act(async () => {
    show('/online-training', 'ar');
  });
  expect(screen.getByText(translations.ar.training.empty)).toBeVisible();
  expect(screen.getByRole('link', { name: translations.ar.common.contactUs })).toHaveAttribute(
    'href',
    '/contact',
  );
  expect(screen.queryByTestId('training-payment-unavailable')).toBeNull();
  expect(screen.getByText('قيد التجهيز')).toBeVisible();
});
it.each(['en', 'ar'])(
  'keeps Flight prices pending until quoted and shows the selected access period in %s',
  async (lang) => {
    const prices = Promise.withResolvers();
    const payment = Promise.withResolvers();
    request.mockImplementation((url) =>
      url.endsWith('training-offers') ? prices.promise : payment.promise,
    );
    show('/online-training/vert-code-elite', lang);
    const detail = document.querySelector('.academy-training-detail');
    const total = detail.querySelector('.training-active-price');
    const purchase = detail.querySelector('.purchase-primary');
    expect(total.querySelector('[aria-busy=true]')).toBeInTheDocument();
    expect(detail).not.toHaveTextContent(
      /Price unavailable|السعر غير متاح|Purchases unavailable|الشراء غير متاح/,
    );
    expect(screen.queryByTestId('training-payment-unavailable')).toBeNull();
    expect(purchase).toBeDisabled();
    await act(async () => prices.resolve(Response.json({ offers: [flight] })));
    expect(total).toHaveTextContent('32 USD');
    expect(screen.queryByTestId('training-payment-unavailable')).toBeNull();
    expect(purchase).toBeDisabled();
    await act(async () =>
      payment.resolve(
        Response.json({ methods: ['cash_on_delivery'], trainingCashCountries: ['LY'] }),
      ),
    );
    expect(purchase).toBeEnabled();
    const phases = Array.from(
      document.querySelectorAll('.academy-plan-body .accordion-header button'),
    );
    expect(phases.map((button) => button.textContent.match(/\d+/)[0])).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
    ]);
    fireEvent.click(phases[4]);
    const program = onlineTraining.find((item) => item.id === 'ot10');
    expect(screen.getByText(program.phasePreview[0].days[lang])).toBeVisible();
    expect(detail).not.toHaveTextContent('260');
    expect(total).toHaveTextContent(lang === 'en' ? 'One month of access' : 'لمدة شهر واحد');
    fireEvent.click(detail.querySelector('input[value=annual]'));
    expect(total).toHaveTextContent('260');
    expect(total).toHaveTextContent('270 USD');
    expect(detail).toHaveTextContent(lang === 'en' ? 'Renewal is optional' : 'التجديد اختياري');
  },
);

it('allows a draft outline preview without granting purchase or lesson access', async () => {
  const source = suppliedTrainingPrograms.find((program) => program.curriculum.length > 0);
  quotes(flight);
  await act(async () => {
    show('/online-training/' + source.slug, 'ar');
  });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(source.title.ar);
  expect(screen.getByText(source.curriculum[0].title.ar)).toBeVisible();
  expect(document.querySelector('.academy-plan-body .detail-body')).not.toHaveTextContent(/^0/);
  expect(document.querySelector('.academy-plan-body .accordion')).toBeNull();
  expect(screen.queryByTestId('purchase-actions')).toBeNull();
  expect(screen.getByRole('link', { name: 'تصفح البرامج المتاحة' })).toHaveAttribute(
    'href',
    '/online-training',
  );
  expect(customer.add).not.toHaveBeenCalled();
});
it('rejects obsolete course links even with valid payment grants and plans', async () => {
  quotes(flight);
  await act(async () => {
    show('/online-training/missing-course?plan=annual');
  });
  expect(screen.getByText('404')).toBeVisible();
  expect(screen.queryByTestId('purchase-actions')).toBeNull();
});
it('remembers the duration for the right customer and rejects a purchase click after a background clock jump', async () => {
  customer.user = { id: 'learner' };
  quotes(flight);
  await act(async () => {
    show('/online-training/vert-code-elite?plan=annual');
  });
  fireEvent.click(button('Save to favorites'));
  expect(customer.favorites.has('ot10')).toBe(true);
  expect(readScoped(planKey, 'learner', null)).toBe('annual');
  expect(readScoped(planKey, null, null)).toBeNull();
  expect(readScoped(planKey, 'other', null)).toBeNull();
  fireEvent.click(document.querySelector('input[value=monthly]'));
  fireEvent.click(button('Remove from favorites'));
  expect(customer.favorites.has('ot10')).toBe(false);
  expect(readScoped(planKey, 'learner', null)).toBe('annual');
  const add = button('Add to bag');
  expect(add).toBeEnabled();
  // A suspended tab may still paint an enabled button before its next timer.
  const wake = Date.now() + commerceRefreshMs + 30000;
  const now = vi.spyOn(Date, 'now').mockReturnValue(wake);
  fireEvent.click(add);
  expect(customer.add).not.toHaveBeenCalled();
  now.mockRestore();
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  fireEvent.click(button('Add to bag'));
  expect(customer.add).toHaveBeenCalledTimes(1);
  expect(customer.add).toHaveBeenCalledWith(
    expect.objectContaining({ purchaseOption: 'monthly', price: 32 }),
  );
});

it('links localized errors to the offending newsletter field and asks for explicit consent before a retry', async () => {
  show('/mail', 'ar');
  const email = screen.getByRole('textbox');
  const consent = screen.getByRole('checkbox');
  const copy = translations.ar.newsletter;
  const checkError = (input, message) => {
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', screen.getByRole('alert').id);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
  };
  change(email, 'not-an-address');
  fireEvent.click(button(copy.subscribe));
  checkError(email, copy.invalid);
  change(email, 'recipient@example.invalid');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(email).not.toHaveAttribute('aria-invalid');
  fireEvent.click(button(copy.subscribe));
  checkError(consent, copy.required);
  fireEvent.click(consent);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(consent).not.toHaveAttribute('aria-describedby');
  expect(request).not.toHaveBeenCalled();
  request
    .mockResolvedValueOnce(Response.json({ ok: false }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  await act(async () => fireEvent.submit(email.form));
  expect(screen.getByRole('alert')).toHaveTextContent(copy.error);
  expect(email).toHaveValue('recipient@example.invalid');
  expect(consent).toBeChecked();
  await act(async () => fireEvent.submit(email.form));
  expect(screen.getByRole('status')).toHaveTextContent('راجع بريدك لتأكيد الاشتراك.');
  expect(screen.queryByText(copy.success)).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
  for (const [url, options] of request.mock.calls) {
    expect(url).toBe('/api/storefront?action=newsletter');
    expect(options).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    });
    expect(JSON.parse(options.body)).toEqual({
      email: 'recipient@example.invalid',
      locale: 'ar',
      consent: true,
    });
  }
});

it('does not attach a rejected signup request to a newer newsletter address', async () => {
  const pending = Promise.withResolvers();
  request.mockReturnValueOnce(pending.promise);
  show('/mail');
  const email = screen.getByRole('textbox');
  change(email, 'old@example.invalid');
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.submit(email.form);
  expect(screen.getByRole('button')).toBeDisabled();
  change(email, 'new@example.invalid');
  await act(async () => pending.reject(Error('lost response')));
  expect(screen.getByRole('button')).toBeEnabled();
  expect(email).toHaveValue('new@example.invalid');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('status')).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it('clears an expired grant without discarding an edited address or retrying it after reconnection', async () => {
  const pending = Promise.withResolvers();
  request.mockReturnValueOnce(pending.promise);
  history.replaceState(
    {},
    '',
    '/mail?ref=campaign#section=footer&newsletter_action=INQ-0000140.confirm.' + 'a'.repeat(43),
  );
  show('/mail');
  const email = screen.getByRole('textbox');
  change(email, 'new@example.invalid');
  await act(async () => pending.resolve(new Response(null, { status: 410 })));
  expect(location.search + location.hash).toBe('?ref=campaign#section=footer');
  expect(email).toHaveValue('new@example.invalid');
  expect(screen.queryByRole('alert')).toBeNull();
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(request).toHaveBeenCalledTimes(1);
});

function eventForm(price = 0) {
  events.push({
    id: 'ev9091',
    slug: 'workshop',
    title: 'Workshop',
    description: 'Skills',
    verified: true,
    venue: 'Training court',
    startDate: '2099-12-02',
    registrationDeadline: '2099-12-01',
    status: 'open',
    remaining: 1,
    price,
    coverImage: '/fixture.webp',
  });
  const refresh = show('/events/workshop', 'ar');
  fireEvent.click(screen.getByText('بيانات التسجيل'));
  const form = button(price ? 'أضف التسجيل إلى الحقيبة' : 'احجز مكانك').form;
  const name = form.querySelector('input[autocomplete=name]');
  const email = form.querySelector('input[type=email]');
  const submit = () => fireEvent.submit(form);
  return { refresh, form, name, email, submit };
}
it('reports Arabic validation errors locally, waits for session resolution and recovers from a failed event request', async () => {
  const { refresh, form, name, email, submit } = eventForm();
  submit();
  expect(screen.getByText('يرجى إدخال اسم صحيح.')).toBeVisible();
  change(name, 'مشارك تجريبي');
  submit();
  expect(screen.getByText('يرجى إدخال بريد إلكتروني صحيح.')).toBeVisible();
  change(email, 'guest@example.invalid');
  customer.loading = true;
  refresh();
  submit();
  expect(request).not.toHaveBeenCalled();
  customer.loading = false;
  refresh();
  await act(async () => submit());
  expect(within(form).getByRole('status')).toHaveTextContent('تعذر إكمال التسجيل مؤقتاً.');
  expect(email).toHaveValue('guest@example.invalid');
  request.mockResolvedValueOnce(
    Response.json({ ok: true, registrationPublicId: 'LHA-EVR-0009091', status: 'WAITLISTED' }),
  );
  await act(async () => submit());
  expect(within(form).getByRole('status')).toHaveTextContent('أُدرج اسمك في قائمة الانتظار.');
  expect(request).toHaveBeenCalledTimes(2);
  for (const [, options] of request.mock.calls) {
    expect(JSON.parse(options.body)).toEqual({
      id: 'LHA-EVENT-EV9091',
      email: 'guest@example.invalid',
      fullName: 'مشارك تجريبي',
      locale: 'ar',
      accountScope: 'guest',
    });
  }
  expect(customer.add).not.toHaveBeenCalled();
});
it('does not transfer event details or a late error across accounts', async () => {
  const pending = Promise.withResolvers();
  request.mockReturnValueOnce(pending.promise);
  customer.user = { id: 'first' };
  const { refresh, name, email, submit } = eventForm();
  change(name, 'First Player');
  change(email, 'first@example.invalid');
  submit();
  expect(JSON.parse(request.mock.calls[0][1].body).accountScope).toBe('first');
  customer.user = { id: 'second' };
  refresh();
  const fresh = button('احجز مكانك').form;
  expect(fresh.querySelector('input[type=email]')).toHaveValue('');
  expect(fresh.querySelector('input[autocomplete=name]')).toHaveValue('');
  await act(async () => pending.reject(Error('offline')));
  expect(within(fresh).queryByRole('status')).toBeNull();
  expect(customer.add).not.toHaveBeenCalled();
});

it('removes a superseded annual savings claim on refresh and sends the new central total', async () => {
  quotes({ ...flight, price: 25, tiers: { monthly: 25, annual: 280 } });
  await act(async () => {
    show('/online-training/vert-code-elite?plan=annual');
  });
  const selection = () => document.querySelector('input[value=annual]').closest('label');
  expect(selection()).toHaveTextContent('280 USD');
  expect(selection()).toHaveTextContent('300 USD');
  expect(selection()).toHaveTextContent(/Save.*20/);
  quotes(flight);
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(selection()).toHaveTextContent('270 USD');
  expect(selection()).not.toHaveTextContent(/300 USD|Save/);
  fireEvent.click(button('Add to bag'));
  expect(customer.add).toHaveBeenCalledWith(
    expect.objectContaining({ purchaseOption: 'annual', price: 270 }),
  );
});

it.each(['CONFIRMED', 'PENDING'])(
  'uses the registered name only as the fallback participant and honors the Arabic %s receipt',
  async (status) => {
    const { name, email, submit } = eventForm(status === 'PENDING' ? 17 : 0);
    change(name, 'لاعب تجريبي');
    change(email, 'player@example.invalid');
    const pending = status === 'PENDING';
    request.mockResolvedValueOnce(
      Response.json({
        ok: true,
        status,
        registrationPublicId: 'LHA-EVR-0009092',
        ...(pending ? { orderPublicId: 'LH-ORD-0009092', currencyCode: 'USD', price: 17 } : {}),
      }),
    );
    await act(async () => submit());
    expect(JSON.parse(request.mock.calls[0][1].body)).not.toHaveProperty('notes');
    if (pending) {
      expect(customer.add).toHaveBeenCalledWith(
        expect.objectContaining({
          registrationId: 'LHA-EVR-0009092',
          participantName: 'لاعب تجريبي',
          quantity: 1,
          price: 17,
        }),
      );
      expect(screen.getByRole('status')).toHaveTextContent('التسجيل بانتظار الدفع.');
    } else {
      expect(customer.add).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent('تم تأكيد تسجيلك في الفعالية.');
    }
  },
);
