import { describe, expect, it } from 'vitest';
import { cartQuantity, normalizeCartItems } from '../src/utils/cartState.js';

const gear = {
  type: 'product',
  key: 'product:fixture:blue-L',
  id: 'fixture',
  sku: 'FIXTURE-BLUE-L',
  name: { en: 'Fixture item', ar: 'قطعة تجريبية' },
  price: 30,
  quantity: 2,
  maxStock: 3,
  size: 'L',
  color: 'blue',
  image: '/images/fixture.webp',
};

describe('normalized shopping bag', () => {
  it('preserves valid options and caps quantities at stock or the bag limit', () => {
    expect(normalizeCartItems([gear])).toEqual([gear]);
    expect(normalizeCartItems([{ ...gear, quantity: 5 }])[0].quantity).toBe(3);
    expect(normalizeCartItems([{ ...gear, maxStock: 500, quantity: 500 }])[0]).toMatchObject({
      quantity: 99, maxStock: 99,
    });
    for (const quantity of [NaN, '3', 1.5, undefined]) expect(cartQuantity(quantity, 5, 2)).toBe(2);
  });

  it('ignores broken records and canonicalizes duplicate lines without losing valid gear', () => {
    expect(normalizeCartItems([null, [], { ...gear, price: -1 }, { ...gear, name: {} }, gear, gear]))
      .toEqual([gear]);
    expect(normalizeCartItems([{ ...gear, id: undefined, slug: 'legacy-gear' }])[0])
      .toMatchObject({ id: 'legacy-gear', size: 'L' });
    const pending = { ...gear, maxStock: undefined, price: 0, quantity: -8, image: { filename: 'bad' } };
    expect(normalizeCartItems([pending])[0]).toMatchObject({ image: undefined, quantity: 1 });
  });

  it('keeps the selected training tier and separate event registrations at quantity one', () => {
    const training = { ...gear, type: 'training', key: 'tier-fixture', purchaseOption: 'advanced' };
    const event = { ...gear, type: 'event', key: 'event-1', registrationId: 'fixture-1' };
    const secondEvent = { ...event, key: 'event-2', registrationId: 'fixture-2' };
    expect(normalizeCartItems([training, { ...training, key: 'other-tier' }, event, secondEvent]))
      .toEqual([training, event, secondEvent].map((line) => ({ ...line, quantity: 1 })));
  });
});
