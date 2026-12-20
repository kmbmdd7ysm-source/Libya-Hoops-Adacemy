import { expect, it } from 'vitest';
import { reconcileCustomerEdits, applyPurchase } from '../src/services/sync/customerSnapshot';
import { mergeCartSnapshots } from '../src/services/sync/protocol';

const socks = (quantity, fields = {}) => ({
  id: 'court-socks',
  key: 'socks-black-small',
  type: 'product',
  sku: 'LHA-SOCK-PERF-BL-S/M',
  quantity,
  price: 7,
  ...fields,
});
const apply = (before, edit, remote) =>
  reconcileCustomerEdits({ cart: before }, { cart: edit }, remote, false, 'edit-on-device-a', true);
it('preserves both quantity intents for every unsaturated legacy conflict and tolerates lost acknowledgements', () => {
  for (const initial of [2, 3, 9, 42, 97]) {
    for (const deltaA of [-1, 1]) {
      for (const deltaB of [-1, 1]) {
        const base = [socks(initial)];
        const changed = [socks(initial + deltaA)];
        const latest = socks(initial + deltaB, { sku: 'LHA-SOCK-PERF-BL-SM', price: 9 });
        const saved = apply(base, changed, { cart: [latest] });
        const quantity = initial + deltaA + deltaB;
        expect(saved.cart).toEqual(quantity ? [{ ...latest, quantity }] : []);
        expect(saved.cartEditReceipts).toEqual(['edit-on-device-a']);
        expect(apply(base, changed, structuredClone(saved))).toEqual(saved);
      }
    }
  }
});

it('does not double-debit or transfer an offline increment across a checkout and fresh guest transfer', () => {
  const before = [socks(2)];
  const sale = { number: 'LH-ORD-0000111', lines: before };
  const after = applyPurchase({ cart: before }, sale);
  const replacement = socks(1, { cartGeneration: 'guest-replacement' });
  const merged = { ...after, cart: mergeCartSnapshots([replacement], after.cart) };
  const recovered = apply(before, [socks(3)], merged);
  expect(recovered.cart).toEqual([replacement]);
  expect(applyPurchase(recovered, sale)).toEqual(recovered);
  expect(recovered.purchaseReceipts).toEqual([sale.number]);
});

it('rebases only matching units without reverting a newer training duration or reducing an already over-stock cart', () => {
  const training = (period) => ({
    key: 'course-' + period,
    id: 'course',
    type: 'training',
    purchaseOption: period,
    quantity: 1,
  });
  const latest = [socks(5, { maxStock: 3 }), training('six-months')];
  const recovered = apply([socks(1), training('standard')], [socks(3), training('three-months')], {
    cart: latest,
  });
  expect(recovered.cart).toEqual(latest);
});
