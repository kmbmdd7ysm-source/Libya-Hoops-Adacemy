import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CartProvider, useCart } from '../src/context/CartContext';
import { prepareCheckoutSignIn, readCheckoutCart } from '../src/services/checkoutSession';
import { pendingCustomerEdits } from '../src/services/sync/customerEdits';
import { customerRequest } from '../src/services/customer';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: null, loading: false }) }));
const item = {
  key: 'product:p014:white-XL',
  type: 'product',
  id: 'p014',
  price: 20,
  quantity: 1,
  maxStock: 3,
};
const guest = 'lha-cart:guest';
const start = () => renderHook(useCart, { wrapper: CartProvider }).result;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps valid legacy bag lines through an edit and guest sign-in', () => {
  const invalid = [
    null,
    {},
    { ...item, key: 'a', quantity: 0 },
    { ...item, key: 'bad-price', price: 'invalid' },
    { ...item, key: 'bad-stock', maxStock: -1 },
    { ...item, key: 'b', size: {} },
    { ...item, key: 'c', image: [] },
    { ...item, key: 'd', name: { en: {} } },
  ];
  localStorage.setItem(guest, JSON.stringify([...invalid, { ...item, quantity: '1' }]));
  const bag = start();
  expect(bag.current.items).toEqual([item]);
  act(() => bag.current.addItem(item));
  expect(bag.current.count).toBe(2);
  const next = bag.current.items[0];
  localStorage.setItem(guest, JSON.stringify([...invalid, next]));
  prepareCheckoutSignIn();
  expect(readCheckoutCart('alice')).toEqual([next]);
  expect(pendingCustomerEdits('alice').edits[0].payload.cart).toEqual([next]);
});

it.each([guest, null])('observes removal of guest storage in another tab (%s)', (key) => {
  localStorage.setItem(guest, JSON.stringify([item]));
  const bag = start();
  act(() => {
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
  });
  expect(bag.current.items).toEqual([]);
  act(() => bag.current.addItem(item));
  expect(bag.current.count).toBe(1);
});

it('reuses current stock and price when adding the same size and color', () => {
  const bag = start();
  act(() => bag.current.addItem({ ...item, maxStock: 1 }));
  act(() => bag.current.addItem({ ...item, price: 25, maxStock: 8, quantity: 4 }));
  expect(bag.current.items).toMatchObject([{ price: 25, quantity: 5, maxStock: 8 }]);
  expect(bag.current.subtotal).toBe(125);
  act(() => bag.current.addItem(item));
  // A lower local placeholder cannot reduce the selection or reprice it.
  expect(bag.current.items).toMatchObject([{ price: 25, quantity: 5, maxStock: 8 }]);
  expect(bag.current.subtotal).toBe(125);
  expect(JSON.parse(localStorage.getItem(guest))).toEqual(bag.current.items);
});

it('keeps product quantities inside central order limits when stock exceeds 99', () => {
  const bag = start();
  act(() => bag.current.addItem({ ...item, maxStock: 120, quantity: 101 }));
  expect(bag.current.count).toBe(99);
  act(() => bag.current.addItem({ ...item, maxStock: 120 }));
  expect(bag.current.count).toBe(99);
  act(() => bag.current.updateQuantity(item.key, 105));
  expect(bag.current.count).toBe(99);
});

it.each([401, 403, 409, 503])(
  'preserves status %i for an empty or non-JSON error response',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('Service unavailable', { status })),
    );
    await expect(customerRequest('orders', { userId: 'alice' })).rejects.toMatchObject({ status });
  },
);
