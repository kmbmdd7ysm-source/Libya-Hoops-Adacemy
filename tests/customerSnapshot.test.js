import { describe, expect, it } from 'vitest';
import { reconcileCustomerEdits } from '../src/services/sync/customerSnapshot';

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
