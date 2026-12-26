import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { LanguageProvider } from '../src/context/LanguageContext';
import CountrySelect from '../src/components/common/CountrySelect';
import Header from '../src/components/layout/Header';
import SearchOverlay from '../src/components/layout/SearchOverlay';
import SearchPage from '../src/pages/SearchPage';

const drawer = vi.fn();
vi.mock('../src/context/CartContext', () => ({
  useCart: () => ({ count: 101, openDrawer: drawer }),
}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../src/hooks/useWishlist', () => ({
  useWishlist: () => ({ ids: [], has: () => false }),
}));
vi.mock('../src/context/CompareContext', () => ({
  useCompare: () => ({ count: 0, max: 4, has: () => false }),
}));
vi.mock('../src/context/CommerceContext', () => ({
  useCommerce: () => ({ currency: 'USD', format: String }),
}));

function RouteProbe() {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  return (
    <button data-testid="route" onClick={() => navigate(-1)}>
      {pathname + search + hash}
    </button>
  );
}
function show(children, path = '/about?source=home#story') {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <LanguageProvider>
          {children}
          <RouteProbe />
        </LanguageProvider>
      </MemoryRouter>
    </HelmetProvider>,
  );
}
const route = () => screen.getByTestId('route').textContent;
const query = () => new URL(route(), 'https://test.invalid').searchParams;
const pick = (selector) => document.querySelector(selector);
const click = (selector) => fireEvent.click(pick(selector));
const enter = (input, value) => fireEvent.change(input, { target: { value } });
const press = (node, key) => fireEvent.keyDown(node, { key });

beforeEach(() => {
  drawer.mockClear();
  localStorage.clear();
  sessionStorage.clear();
  // Exercise actual filtering and cards with a deliberately unavailable quote.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 503 })),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.dir = 'ltr';
  document.documentElement.lang = 'en';
  document.body.dir = 'ltr';
  localStorage.clear();
  sessionStorage.clear();
});

it('keeps the compact header stable across browser anchor correction and expands on genuine scrolling', () => {
  show(<Header />);
  const header = pick('.site-header');
  const scroll = (value) => {
    vi.stubGlobal('scrollY', value);
    fireEvent.scroll(window);
  };
  const height = vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({ height: 80 });
  scroll(8);
  expect(header).not.toHaveClass('scrolled');
  scroll(16);
  expect(header).toHaveClass('scrolled');
  height.mockReturnValue({ height: 70 });
  scroll(6);
  expect(header).toHaveClass('scrolled');
  scroll(3);
  expect(header).not.toHaveClass('scrolled');
  scroll(15);
  scroll(17);
  scroll(0);
  expect(header).not.toHaveClass('scrolled');
  expect(pick('.cart-btn .cart-count')).toHaveTextContent('99+');
});

it('moves focus to the first shop link, cancels mouse timers and returns to the opener on Escape', () => {
  vi.useFakeTimers();
  show(<Header />);
  const trigger = pick('.nav-mega-wrap a');
  const menu = pick('#shop-mega-menu');
  expect(menu).toHaveAttribute('hidden');
  expect(menu.querySelector('a')).toBeNull();
  const wrapper = trigger.parentElement;
  fireEvent.mouseEnter(wrapper);
  const first = menu.querySelector('a');
  const second = menu.querySelectorAll('a')[1];
  expect(menu).not.toHaveAttribute('hidden');
  fireEvent.mouseLeave(wrapper);
  fireEvent.mouseEnter(menu);
  act(() => vi.advanceTimersByTime(200));
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.mouseLeave(menu);
  expect(menu).toHaveAttribute('hidden');
  fireEvent.mouseEnter(wrapper);
  fireEvent.mouseLeave(wrapper);
  act(() => vi.advanceTimersByTime(200));
  expect(menu).toHaveAttribute('hidden');
  trigger.focus();
  press(trigger, 'ArrowDown');
  act(() => vi.advanceTimersByTime(25));
  expect(first).toHaveFocus();
  fireEvent.mouseLeave(wrapper);
  act(() => vi.advanceTimersByTime(200));
  fireEvent.mouseLeave(menu);
  expect(menu).not.toHaveAttribute('hidden');
  act(() => second.focus());
  press(second, 'Tab');
  expect(menu).not.toHaveAttribute('hidden');
  press(second, 'Escape');
  expect(trigger).toHaveFocus();
  expect(menu).toHaveAttribute('hidden');
  fireEvent.mouseEnter(wrapper);
  press(trigger, 'Escape');
  expect(menu).toHaveAttribute('hidden');
});

it('switches language inside the menu, opens the correct collection and resets the accordion on route change', () => {
  show(<Header />);
  const menu = pick('.mobile-more-action');
  fireEvent.click(menu);
  click('.menu-language');
  expect(document.documentElement.dir).toBe('rtl');
  expect(pick('.menu-language')).toHaveTextContent('English');
  expect(menu).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(menu);
  click('.mobile-accordion-btn');
  const link = pick('#mobile-shop-links details a');
  const path = link.getAttribute('href');
  fireEvent.click(link);
  expect(route()).toBe(path);
  expect(menu).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(menu);
  expect(pick('.mobile-accordion-btn')).toHaveAttribute('aria-expanded', 'false');
  click('.mobile-quick-actions button');
  expect(drawer).toHaveBeenCalledOnce();
  expect(menu).toHaveAttribute('aria-expanded', 'false');
  click('.lang-text-btn');
  expect(document.documentElement.dir).toBe('ltr');
  click('.mobile-account-action');
  expect(route()).toBe('/account');
});

it('closes the mobile panel at a desktop breakpoint, leaving visible mobile menus open', () => {
  show(<Header />);
  const button = pick('.mobile-more-action');
  const rects = vi.spyOn(button, 'getClientRects').mockReturnValue([{}]);
  fireEvent.click(button);
  fireEvent.resize(window);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  rects.mockReturnValue([]);
  fireEvent.resize(window);
  expect(button).toHaveAttribute('aria-expanded', 'false');
});

it('returns from lazy search without losing the original query, anchor or keyboard focus', async () => {
  show(<Header />);
  const button = pick('.header-actions [aria-haspopup="dialog"]');
  fireEvent.click(button);
  const input = within(await screen.findByRole('dialog', {}, { timeout: 3000 })).getByRole(
    'combobox',
  );
  expect(input).toHaveFocus();
  expect(document.body.style.overflow).toBe('hidden');
  // Focus and scroll lock are layout effects. The lazy dialog can be visible
  // before React flushes the passive effect that owns the document class.
  await waitFor(() => expect(document.documentElement).toHaveClass('search-modal-open'));
  enter(input, 'zz-no-such-product');
  expect(input).toHaveAttribute('aria-expanded', 'false');
  press(input, 'ArrowUp');
  expect(input).not.toHaveAttribute('aria-activedescendant');
  expect(pick('.search-empty')).toBeInTheDocument();
  click('.search-clear');
  expect(input).toHaveFocus();
  expect(input).toHaveValue('');
  fireEvent.submit(input.form);
  expect(input).toBeInTheDocument();
  press(input, 'Escape');
  await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'));
  expect(route()).toBe('/about?source=home#story');
  expect(button).toHaveFocus();
  expect(document.body.style.overflow).toBe('');
  await waitFor(() => expect(document.documentElement).not.toHaveClass('search-modal-open'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('replaces the search overlay in history and round-trips an escaped Arabic query', async () => {
  show(<Header />);
  click('.lang-text-btn');
  click('.header-actions [aria-haspopup="dialog"]');
  const input = within(await screen.findByRole('dialog', {}, { timeout: 3000 })).getByRole(
    'combobox',
  );
  enter(input, '  أكاديمية & تدريـب + كرة  ');
  fireEvent.submit(input.form);
  await waitFor(() => expect(route()).toMatch(/^\/search\?q=/));
  expect(query().get('q')).toBe('أكاديمية & تدريـب + كرة');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByTestId('route'));
  await waitFor(() => expect(route()).toBe('/about?source=home#story'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps active suggestion and selected destination in sync across wraparound, edits and hover', () => {
  show(<SearchOverlay open onClose={vi.fn()} />);
  const input = screen.getByRole('combobox');
  enter(input, 'tee');
  const options = screen.getAllByRole('option');
  expect(options.length).toBeGreaterThan(1);
  expect(pick('.search-products mark')).toHaveTextContent(/tee/i);
  const chosen = () => document.getElementById(input.getAttribute('aria-activedescendant'));
  press(input, 'ArrowUp');
  expect(chosen()).toBe(options.at(-1));
  press(input, 'ArrowUp');
  expect(chosen()).toBe(options.at(-2));
  press(input, 'ArrowDown');
  press(input, 'ArrowDown');
  expect(chosen()).toBe(options[0]);
  enter(input, 'support');
  expect(input).not.toHaveAttribute('aria-activedescendant');
  const item = screen
    .getAllByRole('option')
    .find((option) => option.textContent.includes('Contact Us'));
  fireEvent.mouseEnter(item);
  expect(chosen()).toBe(item);
  expect(item).toHaveAttribute('aria-selected', 'true');
  press(input, 'Enter');
  expect(route()).toBe('/contact');
});

it.each(['click', 'Enter', ' '])(
  'navigates from a specific product suggestion with %s',
  (action) => {
    show(<SearchOverlay open onClose={vi.fn()} />);
    enter(screen.getByRole('combobox'), 'tee');
    const item = screen
      .getAllByRole('option')
      .find((option) => option.querySelector('small')?.textContent === 'Product');
    press(item, 'Tab');
    expect(route()).toBe('/about?source=home#story');
    if (action === 'click') fireEvent.click(item);
    else press(item, action);
    expect(route()).toMatch(/^\/products\//);
  },
);

it('honors popular destinations, product swatches and explicit cancellation without a blank overlay', () => {
  const close = vi.fn();
  const view = show(<SearchOverlay open={false} onClose={close} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  view.unmount();
  show(<SearchOverlay open onClose={close} />);
  click('.search-cancel');
  expect(close).toHaveBeenCalledOnce();
  click('.search-chip-grid a[href="/shop?new=1"]');
  expect(route()).toBe('/shop?new=1');
  enter(screen.getByRole('combobox'), 'white tee');
  const product = pick('.search-product-grid a');
  expect(product).toHaveAttribute('href', expect.stringMatching(/color=white/));
  fireEvent.click(product);
  expect(route()).toBe(product.getAttribute('href'));
});

// The shipped coach directory and verified event feed can both be empty.
// Exercise those result groups with private fixtures and the real card views.
vi.mock('../src/data/coaches', () => ({
  availableCoaches: () => [
    {
      name: { en: 'Sample Coach', ar: 'مدرب تجريبي' },
      role: { en: 'Skills', ar: 'المهارات' },
      slug: 'sample-coach',
      image: '/sample-coach.webp',
    },
  ],
}));
vi.mock('../src/data/events', async (load) => {
  const data = await load();
  return {
    ...data,
    publishedEvents: () => [{ ...data.events[0], verified: true, slug: 'sample-camp' }],
  };
});

it('searches all selected directories and keeps their destinations distinct without a text query', () => {
  show(<SearchPage />, '/search?type=programs&type=events&type=coaches&type=training&type=pages');
  for (const selector of [
    '.program-card a[href="/programs/youth-development"]',
    '.event-card a[href="/events/sample-camp"]',
    '.coach-card a[href="/coaches/sample-coach"]',
    '.training-card a[href^="/online-training/"]',
    '.search-pages a[href="/help"]',
  ])
    expect(pick(selector)).toBeInTheDocument();
  expect(pick('.product-grid')).toBeNull();
  expect(pick('.search-filter-toggle bdi')).toHaveTextContent('5');
  click('.filter-head button');
  expect(route()).toBe('/search');
  expect(pick('.search-results')).toBeNull();
  expect(pick('.filter-head button')).toBeDisabled();
});

it('keeps editable query, multiple filters and the selected swatch in the URL, with focus recovery', () => {
  show(<SearchPage />, '/search?source=academy');
  const input = screen.getByRole('searchbox');
  enter(input, '   tee  ');
  fireEvent.submit(input.form);
  expect(query().get('q')).toBe('tee');
  expect(pick('.product-grid a[href^="/products/"]')).toBeInTheDocument();
  const toggle = pick('.search-filter-toggle');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const filters = within(pick('#search-filter-body'));
  const facet = (name) => fireEvent.click(filters.getByRole('checkbox', { name }));
  facet('Products');
  facet('White');
  facet('Black');
  expect(query().getAll('color')).toEqual(['White', 'Black']);
  facet('Black');
  expect(query().getAll('color')).toEqual(['White']);
  expect(pick('.product-grid a[href*="color=white"]')).toBeInTheDocument();
  expect(filters.queryByRole('checkbox', { name: '6–9' })).toBeNull();
  click('.search-filter-done');
  expect(toggle).toHaveFocus();
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  enter(input, 'NoSuchLhaEntry');
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect([...query().keys()]).toEqual(['source', 'q']);
  expect(input).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Try another search' }));
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(input.value.length);
  enter(input, '  ');
  fireEvent.submit(input.form);
  expect(query().has('q')).toBe(false);
  enter(input, 'help');
  enter(input, '');
  expect(route()).toBe('/search?source=academy');
});

it('matches Arabic academy spelling variants and preserves deep-linked category filters', () => {
  localStorage.setItem('lha-language', 'ar');
  show(<SearchPage />, '/search?type=pages');
  expect(screen.getByText('تصفية النتائج')).toBeInTheDocument();
  const input = screen.getByRole('searchbox');
  for (const text of ['الأكاديمية', 'الاكاديمية', 'الأَكـاديمية']) {
    enter(input, text);
    expect(pick('.search-pages a[href="/about"]')).toBeInTheDocument();
    expect(query().get('type')).toBe('pages');
    expect(query().get('q')).toBe(text);
  }
  enter(input, 'تواصل معنا');
  expect(pick('.search-pages a[href="/contact"]')).toHaveTextContent('تواصل معنا');
  expect(pick('.shop-count')).toHaveTextContent('نتيجة واحدة');
});

function countries() {
  const changed = vi.fn();
  show(<CountrySelect value="LY" onChange={changed} />);
  const trigger = pick('.country-combobox__trigger');
  fireEvent.click(trigger);
  const input = screen.getByRole('combobox');
  const active = () => document.getElementById(input.getAttribute('aria-activedescendant'));
  return { changed, trigger, input, active };
}

it('wraps country options and keeps the active row within the list without scrolling the page', () => {
  const { changed, input, active } = countries();
  const list = screen.getByRole('listbox');
  const first = list.firstElementChild,
    last = list.lastElementChild;
  expect(active()).toHaveAttribute('aria-selected', 'true');
  vi.spyOn(list, 'getBoundingClientRect').mockReturnValue({ top: 50, bottom: 280 });
  vi.spyOn(first, 'getBoundingClientRect').mockReturnValue({ top: 30, bottom: 60 });
  vi.spyOn(last, 'getBoundingClientRect').mockReturnValue({ top: 270, bottom: 310 });
  press(input, 'End');
  expect(active()).toBe(last);
  expect(list.scrollTop).toBe(30);
  press(input, 'ArrowDown');
  expect(active()).toBe(first);
  expect(list.scrollTop).toBe(10);
  press(input, 'ArrowUp');
  expect(active()).toBe(last);
  press(input, 'Home');
  expect(active()).toBe(first);
  press(input, 'Tab');
  expect(changed).not.toHaveBeenCalled();
});

it('does not retarget a country under a stationary mouse and ignores IME confirmation', () => {
  const { input, active, changed, trigger } = countries();
  const first = pick('[role="option"]'),
    second = first.nextElementSibling;
  const coords = { clientX: 70, clientY: 170 };
  fireEvent.mouseMove(first, coords);
  expect(active()).toBe(first);
  fireEvent.mouseMove(second, coords);
  expect(active()).toBe(first);
  fireEvent.mouseMove(second.querySelector('span'), { ...coords, clientY: 171 });
  expect(active()).toBe(second);
  fireEvent.mouseMove(document.body, { ...coords, clientY: 172 });
  expect(active()).toBe(second);
  enter(input, 'إمارات');
  expect(active().id).toMatch(/-option-AE$/);
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(changed).not.toHaveBeenCalled();
  expect(fireEvent.mouseDown(active())).toBe(false);
  fireEvent.click(active());
  expect(changed).toHaveBeenCalledExactlyOnceWith('AE');
  expect(trigger).toHaveFocus();
});

it.each(['Enter', ' '])(
  'selects an ISO code with %s directly from the option, preserving focus',
  (key) => {
    const { input, active, changed, trigger } = countries();
    enter(input, 'us');
    expect(active().id).toMatch(/-option-US$/);
    press(active(), 'ArrowLeft');
    expect(changed).not.toHaveBeenCalled();
    press(active(), key);
    expect(changed).toHaveBeenCalledExactlyOnceWith('US');
    expect(trigger).toHaveFocus();
  },
);

it('does not submit an empty country search, resets its filter and closes without selecting', () => {
  const { changed, input, trigger } = countries();
  enter(input, 'no-country-matches-this');
  expect(press(input, 'Enter')).toBe(false);
  expect(press(input, 'ArrowDown')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(input).toHaveValue('');
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute('aria-activedescendant', trigger.id + '-option-LY');
  click('.country-close');
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  fireEvent.pointerDown(document.body);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  act(() => screen.getByTestId('route').focus());
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByTestId('route')).toHaveFocus();
  expect(changed).not.toHaveBeenCalled();
});

it.each([{ isComposing: true }, { keyCode: 229 }])(
  'keeps search on the current route throughout IME composition %j',
  (composition) => {
    show(<SearchOverlay open onClose={vi.fn()} />);
    const input = screen.getByRole('combobox');
    enter(input, 'support');
    fireEvent.keyDown(input, { ...composition, key: 'ArrowDown' });
    expect(input).not.toHaveAttribute('aria-activedescendant');
    press(input, 'ArrowDown');
    expect(input).toHaveAttribute('aria-activedescendant');
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { ...composition, key: 'Enter' });
    expect(route()).toBe('/about?source=home#story');
    fireEvent.compositionEnd(input);
    press(input, 'Enter');
    expect(route()).toContain('/products/');
  },
);

it('keeps selected age filters removable without suggesting irrelevant product colors', () => {
  show(<SearchPage />, '/search?type=programs&age=6%E2%80%939');
  const filters = within(pick('#search-filter-body'));
  expect(filters.queryByRole('checkbox', { name: 'White' })).toBeNull();
  const choice = filters.getByRole('checkbox', { name: '6–9' });
  expect(choice).toBeChecked();
  fireEvent.click(choice);
  expect(query().has('age')).toBe(false);
  fireEvent.click(filters.getByRole('checkbox', { name: '6–9' }));
  expect(query().get('age')).toBe('6–9');
});
