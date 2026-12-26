import { fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import Header from '../src/components/layout/Header';
import { LanguageProvider } from '../src/context/LanguageContext';

const state = vi.hoisted(() => ({
  auth: { user: null, signOut: vi.fn() },
  cart: { count: 0, openDrawer: vi.fn() },
  comparisons: 0,
  favorites: [],
  renderBar: vi.fn(() => null),
}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => state.auth }));
vi.mock('../src/context/CartContext', () => ({ useCart: () => state.cart }));
vi.mock('../src/context/CompareContext', () => ({
  useCompare: () => ({ count: state.comparisons }),
}));
vi.mock('../src/hooks/useWishlist', () => ({ useWishlist: () => ({ ids: state.favorites }) }));
vi.mock('../src/components/layout/AnnouncementBar', () => ({ default: state.renderBar }));
vi.mock('../src/context/CommerceContext', () => ({ useCommerce: () => ({ currency: 'USD' }) }));

beforeEach(() => {
  state.auth = { loading: true, user: null, signOut: vi.fn() };
  state.cart = { count: 0, openDrawer: vi.fn() };
  state.favorites = [];
  state.comparisons = 0;
  state.renderBar.mockClear();
});

const page = () => (
  <MemoryRouter>
    <LanguageProvider>
      <Header />
    </LanguageProvider>
  </MemoryRouter>
);

it.each(['offline', 'unavailable', 'still-active', 'lost-confirmation', 'revoked'])(
  'keeps the customer menu open until sign-out is confirmed (%s)',
  async (kind) => {
    const signedIn = { id: 'customer', email: 'buyer@example.test' };
    const error = new Error('offline');
    const signOut = vi.fn(async () => {
      if (kind === 'offline') throw error;
      return { error: kind === 'unavailable' ? { status: 503 } : null };
    });
    const refresh = vi.fn(async () => {
      if (kind === 'lost-confirmation') throw error;
      return { user: kind === 'still-active' ? signedIn : null };
    });
    state.auth = { user: signedIn, signOut, refresh };
    const { container } = render(page());
    const menu = container.querySelector('.mobile-more-action');
    fireEvent.click(menu);
    fireEvent.click(container.querySelector('.mobile-account-signed-in button'));
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    if (['offline', 'unavailable'].includes(kind)) expect(refresh).not.toHaveBeenCalled();
    else await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    await waitFor(() => expect(menu).toHaveAttribute('aria-expanded', String(kind !== 'revoked')));
  },
);

it('skips unchanged navigation work while keeping all counts and the cart action live', () => {
  const { container, rerender } = render(page());
  const renders = state.renderBar.mock.calls.length;
  expect(renders).toBe(1);
  expect(container.querySelector('.site-header')).toHaveAttribute('data-hydrated', 'true');
  state.auth = { ...state.auth, loading: false, signOut: vi.fn() };
  state.cart = { ...state.cart, hydratedFor: null };
  rerender(page());
  expect(state.renderBar).toHaveBeenCalledTimes(renders);
  state.cart.count = 3;
  rerender(page());
  expect(container.querySelector('.cart-btn .cart-count').textContent).toBe('3');
  state.comparisons = 2;
  rerender(page());
  expect(
    container.querySelector('.desktop-utilities [href="/compare"] .cart-count').textContent,
  ).toBe('2');
  state.favorites = ['first'];
  rerender(page());
  const menuButton = container.querySelector('.mobile-more-action');
  expect(container.querySelector('.mobile-menu-body')).toBeNull();
  fireEvent.click(menuButton);
  expect(container.querySelector('.mobile-menu [href="/favorites"] .menu-count').textContent).toBe(
    '1',
  );
  fireEvent.click(container.querySelector('.mobile-menu-head button'));
  expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  expect(container.querySelector('.mobile-menu-body')).toBeTruthy();
  const open = vi.fn();
  state.cart.openDrawer = open;
  rerender(page());
  fireEvent.click(container.querySelector('.cart-btn'));
  expect(open).toHaveBeenCalledTimes(1);
  expect(container.querySelector('.site-header')).toHaveAttribute('data-hydrated', 'true');
});

it('keeps menu, keyboard focus and the active customer action through session changes', async () => {
  const { container, rerender } = render(page());
  const menuButton = container.querySelector('.mobile-more-action');
  const close = container.querySelector('.mobile-menu-head button');
  menuButton.focus();
  fireEvent.click(menuButton);
  expect(close).toHaveFocus();
  state.auth = { loading: false, user: { id: 'a', email: 'a@example.invalid' }, signOut: vi.fn() };
  rerender(page());
  expect(container.querySelector('.mobile-account-identity')).toHaveTextContent(
    'a@example.invalid',
  );
  expect(close).toHaveFocus();
  const previous = state.auth.signOut;
  state.auth.user = {
    id: 'b',
    email: 'b@example.invalid',
    user_metadata: { display_name: 'Second' },
  };
  rerender(page());
  expect(container.querySelector('.mobile-account-identity')).toHaveTextContent('Second');
  expect(container).not.toHaveTextContent('a@example.invalid');
  fireEvent.keyDown(close, { key: 'Escape' });
  // Browser coverage in home-start verifies focus restoration on Escape.
  expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  menuButton.focus();
  fireEvent.click(menuButton);
  state.auth.signOut = vi.fn();
  rerender(page());
  fireEvent.click(container.querySelector('.mobile-account-signed-in button'));
  await waitFor(() => expect(menuButton).toHaveAttribute('aria-expanded', 'false'));
  expect(state.auth.signOut).toHaveBeenCalledTimes(1);
  expect(previous).not.toHaveBeenCalled();
  state.auth.user = null;
  rerender(page());
  expect(container.querySelector('.mobile-account-identity')).toBeNull();
});
