import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { STORAGE_KEYS } from '../src/config';
import { LanguageProvider } from '../src/context/LanguageContext';
import { coaches } from '../src/data/coaches';
import { programs, featuredPrograms, relatedPrograms } from '../src/data/programs';
import { events, featuredEvents } from '../src/data/events';
import { translations } from '../src/data/translations';
import * as registrations from '../src/services/eventRegistrations';
import { sendContactInquiry } from '../src/services/formspree';
import ProgramsPage from '../src/pages/ProgramsPage';
import ProgramDetailPage from '../src/pages/ProgramDetailPage';
import CoachesPage from '../src/pages/CoachesPage';
import CoachProfilePage from '../src/pages/CoachProfilePage';
import EventsPage from '../src/pages/EventsPage';
import EventDetailPage from '../src/pages/EventDetailPage';
import HelpPage from '../src/pages/HelpPage';
import FaqPage from '../src/pages/FaqPage';
import ContactPage from '../src/pages/ContactPage';
import OrderItemVariant from '../src/components/account/OrderItemVariant';

const staff = vi.hoisted(() => ({ user: null, loading: false, add: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => staff }));
vi.mock('../src/context/CartContext', async (importOriginal) => ({
  ...(await importOriginal()),
  useCart: () => ({ addItem: staff.add }),
}));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({ format: (value) => value + ' USD', currency: 'USD', countryCode: 'LY' }),
}));
vi.mock('../src/services/formspree', () => ({ sendContactInquiry: vi.fn() }));

const initial = [coaches, events, programs].map((list) => [list, list.slice()]);
const originalDir = document.documentElement.dir;
const originalLanguage = document.documentElement.lang;
const originalBodyDir = document.body.dir;

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network unavailable')));
  staff.user = null;
  staff.loading = false;
  staff.add.mockReset();
  sendContactInquiry.mockReset();
  // Synthetic rosters exist only in this suite, never in the public catalog.
  coaches.length = 0;
  events.length = 0;
});
afterEach(() => {
  cleanup();
  for (const [list, original] of initial) list.splice(0, list.length, ...original);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.removeItem(STORAGE_KEYS.language);
  document.documentElement.lang = originalLanguage;
  document.documentElement.dir = originalDir;
  document.body.dir = originalBodyDir;
});

function Location() {
  const { pathname, search } = useLocation();
  return <span data-testid="route">{pathname + search}</span>;
}
function show(path, language = 'en') {
  localStorage.setItem(STORAGE_KEYS.language, language);
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <LanguageProvider>
          <Location />
          <Routes>
            <Route path="/programs" element={<ProgramsPage />} />
            <Route path="/programs/:slug" element={<ProgramDetailPage />} />
            <Route path="/coaches" element={<CoachesPage />} />
            <Route path="/coaches/:slug" element={<CoachProfilePage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/events/:slug" element={<EventDetailPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/faq" element={<FaqPage />} />
            <Route path="/contact" element={<ContactPage />} />
          </Routes>
        </LanguageProvider>
      </MemoryRouter>
    </HelmetProvider>,
  );
}
const route = () => screen.getByTestId('route').textContent;
const fill = (field, value) => fireEvent.change(field, { target: { value } });
const link = (path) => document.querySelector('a[href="' + path + '"]');

it.each(['en', 'ar'])(
  'keeps the selected program group in the URL and opens localized practice details in %s',
  async (language) => {
    const youth = programs.find((program) => program.slug === 'youth-development');
    show('/programs?ref=home&group=invalid', language);
    const all = screen.getByRole('button', { name: translations[language].common.all });
    expect(all).toHaveAttribute('aria-pressed', 'true');
    const group = screen.getByRole('button', {
      name: language === 'en' ? 'Player development' : 'تطوير اللاعبين',
    });
    fireEvent.click(group);
    expect(group).toHaveAttribute('aria-pressed', 'true');
    expect(route()).toBe('/programs?ref=home&group=development');
    expect(link('/programs/shooting-lab')).not.toBeInTheDocument();
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(3);
    const entries = within(cards[0]).getAllByRole('link', { name: youth.name[language] });
    expect(entries).toHaveLength(2);
    for (const entry of entries)
      expect(entry).toHaveAttribute('href', '/programs/youth-development');
    fireEvent.click(all);
    expect(route()).toBe('/programs?ref=home');
    expect(link('/programs/shooting-lab')).toBeVisible();
    fireEvent.click(link('/programs/youth-development'));
    expect(
      await screen.findByRole('heading', { level: 1, name: youth.name[language] }),
    ).toBeVisible();
    expect(screen.getByText(youth.skills[language][0])).toBeVisible();
    const objectives = screen.getByText(youth.objectives[language][0]);
    expect(objectives).not.toBeVisible();
    fireEvent.click(screen.getByText(translations[language].programs.objectives));
    expect(objectives).toBeVisible();
    expect(link('/online-training')).toBeVisible();
    expect(link('/checkout')).toBeNull();
    expect(link('/programs/player-development')).toBeVisible();
  },
);

it('filters unpublished programs out of discovery, related suggestions and direct links', () => {
  const first = programs[0];
  programs[0] = { ...first, enabled: false, featured: true };
  expect(featuredPrograms().some((row) => row.id === first.id)).toBe(false);
  expect(relatedPrograms({ related: [first.id, 'missing'] })).toEqual([]);
  show('/programs/' + first.slug);
  expect(screen.getByText('404')).toBeVisible();
  expect(screen.queryByText(first.name.en)).toBeNull();
});

it('offers an inquiry rather than empty on-court filters when publication is suspended', () => {
  programs.length = 0;
  show('/programs');
  expect(screen.queryByRole('group')).toBeNull();
  expect(link('/online-training')).toBeVisible();
  expect(link('/contact?type=program')).toBeVisible();
});

it.each(['/coaches', '/events'])(
  'provides an appropriate contact route for an empty %s roster',
  (path) => {
    show(path);
    expect(screen.queryByRole('article')).toBeNull();
    expect(link('/online-training')).toBeVisible();
    expect(
      link(path === '/coaches' ? '/contact?type=coaching' : '/contact?type=event'),
    ).toBeVisible();
  },
);

const coach = {
  slug: 'test-coach',
  name: { en: 'Test coach', ar: 'مدرب تجريبي' },
  role: { en: 'Instructor', ar: 'مدرب' },
  nationality: { en: 'Libya', ar: 'ليبيا' },
  organization: { en: 'Test club', ar: 'النادي التجريبي' },
  experienceYears: 4,
  languages: { en: ['English', 'Arabic'], ar: ['الإنجليزية', 'العربية'] },
  bio: { en: 'Test biography', ar: 'نبذة تجريبية' },
  philosophy: { en: 'Practice', ar: 'التدريب المتواصل' },
  experience: { en: ['Season'], ar: ['موسم تجريبي'] },
  specialties: { en: ['Passing'], ar: ['التمرير'] },
  image: '/images/programs/player-development.webp',
};
it('shows only available coaches and carries coaching intent into the contact form', () => {
  coaches.push(coach, { ...coach, slug: 'hidden', available: false });
  show('/coaches', 'ar');
  expect(link('/coaches/hidden')).toBeNull();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  fireEvent.click(link('/coaches/test-coach'));
  expect(screen.getByRole('heading', { name: 'مدرب تجريبي', level: 1 })).toBeVisible();
  for (const text of [
    'النادي التجريبي',
    'الإنجليزية, العربية',
    'موسم تجريبي',
    'التمرير',
    'نبذة تجريبية',
  ]) {
    expect(screen.getByText(text)).toBeVisible();
  }
  expect(screen.queryByText(translations.ar.coaches.certifications)).toBeNull();
  fireEvent.click(link('/contact?type=coaching'));
  expect(screen.getByRole('combobox')).toHaveValue('coaching');
});

it('does not expose a hidden coaching profile at a bookmarked address', () => {
  coaches.push({ ...coach, available: false });
  show('/coaches/test-coach');
  expect(screen.getByText('404')).toBeVisible();
  expect(screen.queryByText('Test biography')).toBeNull();
});

const camp = (slug, options = {}) => ({
  id: 'ev91',
  slug,
  verified: true,
  centerVisionPublicId: 'LHA-EV-000091',
  title: { en: slug, ar: 'تدريب ' + slug },
  description: { en: 'Camp day', ar: 'يوم تدريبي' },
  status: 'open',
  featured: true,
  capacity: 10,
  remaining: 3,
  startDate: '2099-05-05',
  endDate: '2099-05-06',
  startTime: '13:00',
  endTime: '15:00',
  registrationDeadline: '2099-05-02',
  venue: 'Test venue',
  address: 'Test address',
  ageGroup: 'Adults',
  level: 'All levels',
  price: 0,
  included: { en: ['Coaching'] },
  bring: { en: ['Water'] },
  organizer: 'Test organizer',
  mapLink: 'https://example.test/map',
  coverImage: '/images/events/summer-camp.webp',
  ...options,
});

it('orders announced, upcoming and past events separately and excludes hidden records', () => {
  events.push(
    camp('second', { id: 'ev92', startDate: '2099-06-05', endDate: null, remaining: 0, price: 12 }),
    camp('first', { related: ['ev92', 'hidden'] }),
    camp('secret', { id: 'hidden', verified: false }),
    camp('planned', { id: 'ev93', comingSoon: true, startDate: null, endDate: null }),
    camp('early', { id: 'ev94', startDate: '2001-06-06', endDate: null }),
    camp('recent', { id: 'ev95', startDate: '2002-07-01', endDate: null }),
    camp('closed', {
      id: 'ev96',
      startDate: '2099-07-01',
      endDate: null,
      registrationDeadline: '2000-01-01',
    }),
  );
  show('/events');
  const cards = screen.getAllByRole('article');
  expect(cards.map((card) => within(card).getAllByRole('link')[0].getAttribute('href'))).toEqual(
    ['first', 'second', 'closed', 'planned', 'recent', 'early'].map((slug) => '/events/' + slug),
  );
  expect(featuredEvents().map((e) => e.slug)).toEqual(['first', 'second', 'closed']);
  expect(cards[1]).toHaveTextContent(translations.en.events.full);
  expect(cards[2]).toHaveTextContent(translations.en.events.closed);
  expect(cards[3]).toHaveTextContent('Date to be announced');
  expect(cards[4]).toHaveTextContent(translations.en.events.ended);
  fireEvent.click(link('/events/first'));
  expect(screen.getByRole('heading', { level: 1, name: 'first' })).toBeVisible();
  expect(link('/events/second')).toBeVisible();
  expect(link('/events/secret')).toBeNull();
  expect(link('https://example.test/map')).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByText('Water')).toBeVisible();
  fireEvent.click(link('/events/second'));
  expect(screen.queryByRole('button', { name: 'Add registration to cart' })).toBeNull();
  expect(screen.getByText(translations.en.events.full)).toBeVisible();
});

it.each([
  [{ verified: false }, '404'],
  [{ comingSoon: true, startDate: null, endDate: null }, 'Coming Soon'],
  [{ status: 'ended' }, translations.en.events.ended],
  [{ registrationDeadline: '2000-01-01' }, translations.en.events.closed],
])('disallows registration for an unavailable event (%s)', (options, message) => {
  events.push(camp('closed', options));
  show('/events/closed');
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Reserve your place' })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

function registration(price = 0) {
  events.push(camp('session', { price }));
  const { container } = show('/events/session');
  const form = container.querySelector('form');
  fireEvent.click(screen.getByText('Registration details'));
  const entry = (selector, value) => fill(form.querySelector(selector), value);
  const complete = () => {
    entry('input[autocomplete=name]', 'Test Payer');
    entry('input[type=email]', 'PAYER@example.test');
    entry('input[type=tel]', '123456');
    fill(within(form).getByLabelText(/Participant name/), 'Test Participant');
  };
  const submit = () => fireEvent.submit(form);
  return { form, entry, complete, submit };
}

const registered = { ok: true, registrationPublicId: 'LHA-EVR-0000001' };
it('retains invalid fields locally, blocks repeated submits and waits for central confirmation', async () => {
  const deferred = Promise.withResolvers();
  fetch.mockReturnValueOnce(deferred.promise);
  const { submit, entry, complete, form } = registration();
  submit();
  expect(screen.getByText('Enter a valid name.')).toBeVisible();
  entry('input[autocomplete=name]', 'Test Payer');
  submit();
  expect(screen.getByText('Enter a valid email address.')).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
  complete();
  submit();
  submit();
  expect(within(form).getByRole('button')).toBeDisabled();
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('/api/storefront?action=event');
  expect(JSON.parse(init.body)).toEqual({
    id: 'LHA-EV-000091',
    email: 'payer@example.test',
    fullName: 'Test Payer',
    phone: '123456',
    notes: 'Test Participant',
    accountScope: 'guest',
    locale: 'en',
  });
  await act(async () => deferred.resolve(Response.json({ ...registered, status: 'CONFIRMED' })));
  expect(screen.getByRole('status')).toHaveTextContent('Your event registration is confirmed.');
  expect(staff.add).not.toHaveBeenCalled();
});
it.each([
  [{ status: 'WAITLISTED' }, 'waiting list'],
  [{ status: 'PENDING', price: '50', currencyCode: 'USD' }, 'temporarily unavailable'],
  [
    { status: 'PENDING', orderPublicId: 'LH-ORD-0000021', price: '12.50', currencyCode: 'LYD' },
    'temporarily unavailable',
  ],
])(
  'does not create a payment line for an unconfirmed event receipt (%s)',
  async (receipt, message) => {
    fetch.mockResolvedValueOnce(Response.json({ ...registered, ...receipt }));
    const { submit, complete } = registration(15);
    complete();
    await act(async () => submit());
    expect(screen.getByRole('status')).toHaveTextContent(message);
    expect(staff.add).not.toHaveBeenCalled();
  },
);

it('adds one pending seat at the server price, associated with the signed-in buyer', async () => {
  staff.user = { id: 'buyer' };
  fetch.mockResolvedValueOnce(
    Response.json({
      ...registered,
      status: 'PENDING',
      price: '12.50',
      currencyCode: 'USD',
      orderPublicId: 'LH-ORD-0000021',
    }),
  );
  const { submit, complete } = registration(15);
  complete();
  await act(async () => submit());
  expect(JSON.parse(fetch.mock.calls[0][1].body).accountScope).toBe('buyer');
  expect(staff.add).toHaveBeenCalledTimes(1);
  expect(staff.add).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'event',
      key: 'event:ev91:LHA-EVR-0000001',
      price: 12.5,
      quantity: 1,
      registrationId: 'LHA-EVR-0000001',
      eventPublicId: 'LHA-EV-000091',
      participantName: 'Test Participant',
    }),
  );
  expect(screen.getByRole('status')).toHaveTextContent('Registration pending payment.');
});

it('discards a paid-seat response arriving after the registration screen closed', async () => {
  const deferred = Promise.withResolvers();
  fetch.mockReturnValueOnce(deferred.promise);
  const { submit, complete } = registration(15);
  complete();
  submit();
  cleanup();
  await act(async () =>
    deferred.resolve(
      Response.json({
        ...registered,
        status: 'PENDING',
        price: '12.50',
        currencyCode: 'USD',
        orderPublicId: 'LH-ORD-0000021',
      }),
    ),
  );
  expect(staff.add).not.toHaveBeenCalled();
});

it('supports Arabic help searches with normalized hamza, updates the URL and restores keyboard focus when cleared', () => {
  show('/help?q=privacy&from=academy', 'ar');
  const search = screen.getByRole('searchbox');
  expect(search).toHaveValue('privacy');
  expect(screen.getByRole('button', { name: 'الحساب والخصوصية' })).toBeVisible();
  fill(search, 'ارجاع والاستبدال');
  expect(screen.getByRole('status')).toHaveTextContent('موضوع واحد');
  const topic = screen.getByRole('button', { name: 'الإرجاع والاستبدال' });
  expect(topic).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(topic);
  expect(topic).toHaveAttribute('aria-expanded', 'true');
  expect(link('/refund-policy')).toBeVisible();
  fireEvent.click(topic);
  expect(link('/refund-policy')).not.toBeVisible();
  fill(search, 'no-topic-177');
  expect(screen.getByRole('status')).toHaveTextContent('لا توجد مواضيع مساعدة مطابقة لبحثك.');
  fireEvent.click(screen.getByRole('button', { name: 'مسح البحث' }));
  expect(search).toHaveFocus();
  expect(route()).toBe('/help?from=academy');
  fill(search, 'مقاس');
  expect(screen.getByRole('status')).toHaveTextContent('موضوعان');
  fireEvent.click(screen.getByRole('button', { name: 'مسح بحث المساعدة' }));
  expect(search).toHaveFocus();
  expect(search).toHaveValue('');
  expect(link('/account?section=orders')).toBeVisible();
});

it('keeps only one help topic open and follows order support links without exposing query text', () => {
  show('/help?from=account');
  const orders = screen.getByRole('button', { name: 'Orders & Payment' });
  fireEvent.click(orders);
  expect(link('/checkout')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Account & Privacy' }));
  expect(link('/checkout')).not.toBeVisible();
  expect(link('/privacy-policy')).toBeVisible();
  fill(screen.getByRole('searchbox'), 'order');
  expect(screen.getByRole('status')).toHaveTextContent(/\d+ topics/);
  expect(route()).toBe('/help?from=account&q=order');
  fireEvent.click(link('/contact'));
  expect(route()).toBe('/contact');
  expect(screen.getByRole('combobox')).toHaveValue('general');
});

it.each(['ar', 'en'])(
  'routes every actionable FAQ category to the matching service in %s',
  (lang) => {
    show('/faq', lang);
    const targets = {
      onlineTraining: '/order-tracking',
      registration: '/events',
      shipping: '/shipping-returns',
      returns: '/refund-policy',
      sizing: '/size-guide',
      orders: '/contact?type=order',
    };
    for (const [key, path] of Object.entries(targets)) {
      const section = document.getElementById('faq-' + key);
      const question = within(section).getAllByRole('button')[0];
      const panel = document.getElementById(question.getAttribute('aria-controls'));
      expect(panel).not.toBeVisible();
      fireEvent.click(question);
      expect(question).toHaveAttribute('aria-expanded', 'true');
      expect(within(panel).getByRole('link')).toHaveAttribute('href', path);
      fireEvent.click(question);
      expect(panel).not.toBeVisible();
    }
  },
);

it('removes obsolete program and order references when a blocked inquiry is redirected to event support', async () => {
  events.push(camp('approved-camp'));
  sendContactInquiry
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ queued: true });
  const { container } = show({
    pathname: '/contact',
    search: '?type=order&program=youth-development',
    state: { orderNumber: 'LH-ORD-0000123' },
  });
  const form = container.querySelector('form');
  const changeType = (type) => fill(form.querySelector('select'), type);
  expect(form.querySelector('[name=orderNumber]')).toHaveValue('LH-ORD-0000123');
  fill(form.querySelector('[autocomplete=name]'), 'Test Client');
  fill(form.querySelector('[type=email]'), 'client@example.test');
  fill(form.querySelector('textarea'), 'Please confirm registration');
  fireEvent.click(within(form).getByRole('checkbox'));
  await act(async () => fireEvent.submit(form));
  expect(screen.getByRole('alert')).toHaveTextContent(translations.en.contact.error);
  expect(sendContactInquiry.mock.calls[0][0]).toMatchObject({
    inquiryType: 'order',
    orderNumber: 'LH-ORD-0000123',
    program: '',
    event: '',
  });
  changeType('program');
  expect(form.querySelectorAll('select')[1]).toHaveValue('youth-development');
  changeType('event');
  fill(form.querySelectorAll('select')[1], 'approved-camp');
  await act(async () => fireEvent.submit(form));
  expect(sendContactInquiry.mock.calls[1][0]).toMatchObject({
    inquiryType: 'event',
    orderNumber: '',
    program: '',
    event: 'approved-camp',
  });
  expect(screen.getByRole('status')).toHaveTextContent('Message saved for delivery');
  expect(screen.queryByText(translations.en.contact.success)).toBeNull();
});

it('shows the captured order variant ahead of current catalog data and resolves older SKU aliases', () => {
  const orderVariant = (item) => (
    <LanguageProvider>
      <OrderItemVariant item={item} />
    </LanguageProvider>
  );
  const { rerender, container } = render(orderVariant({ sku: 'LHA-SOCK-PERF-BL-S/M' }));
  expect(screen.getByText('S/M')).toBeVisible();
  rerender(orderVariant({ variant: 'Legacy size 8', sku: 'LHA-SOCK-PERF-BL-S/M' }));
  expect(screen.getByText('Legacy size 8')).toBeVisible();
  expect(screen.queryByText('S/M')).toBeNull();
  rerender(orderVariant({ variant: { size: 'Custom size' } }));
  expect(screen.getByText('Custom size')).toBeVisible();
  rerender(orderVariant({ sku: 'UNKNOWN-SKU' }));
  expect(container).toBeEmptyDOMElement();
});

it.each([
  ['EUR', 50],
  ['USD', 0],
  ['USD', undefined],
])(
  'fails closed and permits a new registration after an incompatible pending %s quote of %s',
  async (currency, trusted_price) => {
    // Check the view boundary independently of the HTTP parser. A skewed
    // client module must not be able to send a non-USD event to checkout.
    const register = vi
      .spyOn(registrations, 'createEventRegistration')
      .mockResolvedValueOnce({
        status: 'PENDING',
        registration_id: registered.registrationPublicId,
        currency,
        trusted_price,
      })
      .mockResolvedValueOnce({
        status: 'CONFIRMED',
        registration_id: registered.registrationPublicId,
      });
    const { submit, complete } = registration(15);
    complete();
    await act(async () => submit());
    expect(screen.getByRole('status')).toHaveTextContent('temporarily unavailable');
    expect(staff.add).not.toHaveBeenCalled();
    await act(async () => submit());
    expect(screen.getByRole('status')).toHaveTextContent('Your event registration is confirmed.');
    expect(register).toHaveBeenCalledTimes(2);
    expect(staff.add).not.toHaveBeenCalled();
  },
);
