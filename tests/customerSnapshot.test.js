import { describe, expect, it } from 'vitest';
import { applyPurchase, reconcileCustomerEdits } from '../src/services/sync/customerSnapshot';

describe('customer snapshot reconciliation', () => {
  const bag = (quantity) => ({ id: 'item', key: 'item-M', quantity });
  it('preserves removals on another device and independent local additions', () => {
    const merged = reconcileCustomerEdits(
      { cart: [bag(1)], wishlist: ['old'] },
      { cart: [bag(1)], wishlist: ['old', 'new'] },
      { cart: [], wishlist: [] },
    );
    expect(merged.cart).toEqual([]);
    expect(merged.wishlist).toEqual(['new']);
  });
  it('applies local removals but preserves a more recent concurrent quantity', () => {
    const merged = reconcileCustomerEdits(
      { cart: [bag(1)], wishlist: ['old'] },
      { cart: [bag(2)], wishlist: [] },
      { cart: [bag(3)], wishlist: ['old', 'remote'] },
    );
    expect(merged.cart).toEqual([bag(3)]);
    expect(merged.wishlist).toEqual(['remote']);
  });
});

it('makes the reducers idempotent independently of the queue and preserves later cart edits', () => {
  const line = { type: 'product', id: 'one', key: 'one-M', quantity: 1, cartGeneration: 'g' };
  const initial = { cart: [line], wishlist: [] };
  const edit = { cart: [{ ...line, quantity: 2 }], wishlist: ['new'] };
  const saved = reconcileCustomerEdits(initial, edit, initial, false, 'change-one');
  expect(saved.cart).toEqual(edit.cart);
  expect(saved.cartEditReceipts).toEqual(['change-one']);
  const later = { ...saved, cart: [{ ...line, quantity: 5 }], wishlist: ['other'] };
  const replay = reconcileCustomerEdits(initial, edit, later, false, 'change-one');
  expect(replay.cart).toEqual(later.cart);
  expect(replay.wishlist).toEqual(expect.arrayContaining(['other', 'new']));
  const purchase = { number: 'LH-ORD-1234567', lines: [line] };
  const deducted = applyPurchase(replay, purchase);
  expect(deducted.cart[0].quantity).toBe(4);
  expect(applyPurchase(deducted, purchase)).toBe(deducted);
});
