import { describe, expect, it } from 'vitest';
import { cartItemDestination } from '../src/utils/cartNavigation';

describe('Academy bag navigation', () => {
  it('uses the matching catalog product, not a stale display link', () => {
    expect(
      cartItemDestination({
        type: 'product',
        slug: 'hoopers-long-sleeve-performance',
        href: '/outdated-collection',
      }),
    ).toBe('/products/hoopers-long-sleeve-performance');
  });
  it('keeps only a tier that belongs to the selected training plan', () => {
    const item = { type: 'training', slug: 'bodyweight-work', purchaseOption: 'three-months' };
    expect(cartItemDestination(item)).toBe('/online-training/bodyweight-work?plan=three-months');
    expect(cartItemDestination({ ...item, purchaseOption: 'annual' })).toBe(
      '/online-training/bodyweight-work',
    );
  });
  it('leaves unrecognized or obsolete entries as non-links', () => {
    expect(
      cartItemDestination({ type: 'product', slug: 'retired-sku', href: '/unrelated' }),
    ).toBeNull();
    expect(cartItemDestination({ type: 'other', slug: 'bodyweight-work' })).toBeNull();
    expect(cartItemDestination(null)).toBeNull();
  });
});
