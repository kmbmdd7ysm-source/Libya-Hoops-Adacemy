// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CartProvider, useCart } from '../src/context/CartContext.jsx';

const fixtures = vi.hoisted(() => ({
  auth: { loading: false, user: null },
  read: vi.fn(),
  write: vi.fn(),
  post: vi.fn(),
  receive: null,
}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => fixtures.auth }));
vi.mock('../src/utils/analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../src/services/sync/storage', () => ({
  readScoped: fixtures.read,
  writeScoped: fixtures.write,
  createChannel: (_name, receive) => {
    fixtures.receive = receive;
    return { post: fixtures.post, close: vi.fn() };
  },
}));

const gear = (id) => ({
  type: 'product', key: id, id, name: 'Synthetic gear', price: 30, quantity: 1,
});

afterEach(() => vi.clearAllMocks());

it('isolates guest and authenticated bags and ignores a stale previous-scope change', async () => {
  fixtures.read.mockImplementation((_key, uid) => [gear(uid || 'guest')]);
  const { result, rerender } = renderHook(useCart, { wrapper: CartProvider });
  await waitFor(() => expect(result.current.items[0]?.id).toBe('guest'));
  const staleGuestReplace = result.current.replaceItems;
  act(() => result.current.openDrawer());
  expect(result.current.drawerOpen).toBe(true);

  fixtures.auth.user = { id: 'fixture-account' };
  rerender();
  await waitFor(() => expect(result.current.items[0]?.id).toBe('fixture-account'));
  expect(result.current.drawerOpen).toBe(false);
  expect(fixtures.write).not.toHaveBeenCalled();
  expect(fixtures.post).not.toHaveBeenCalled();

  act(() => staleGuestReplace([gear('late-guest')]));
  expect(result.current.items[0].id).toBe('fixture-account');
  act(() => result.current.addItem(gear('new-fixture'), { openDrawer: false }));
  expect(fixtures.write).toHaveBeenCalledWith(expect.any(String), 'fixture-account', [
    expect.objectContaining({ id: 'fixture-account' }),
    expect.objectContaining({ id: 'new-fixture' }),
  ]);
  fixtures.post.mockClear();
  act(() => fixtures.receive({ type: 'cart', scope: 'guest', payload: [gear('different-guest')] }));
  expect(result.current.items[0].id).toBe('fixture-account');
  act(() => fixtures.receive({ type: 'cart', scope: 'fixture-account', payload: [gear('same-account')] }));
  expect(result.current.items[0].id).toBe('same-account');
  expect(fixtures.post).not.toHaveBeenCalled();

  fixtures.auth.user = null;
  rerender();
  await waitFor(() => expect(result.current.items[0]?.id).toBe('guest'));
  expect(result.current.items).toHaveLength(1);
  expect(result.current.drawerOpen).toBe(false);
});
