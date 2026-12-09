import { describe, expect, it } from 'vitest';
import { normalizeOrder } from '../src/services/orders';
import { mergeCartSnapshots, reconcileState } from '../src/services/sync/protocol';
import {
  saveCheckoutDraft,
  clearCheckoutDraft,
  readCheckoutDraft,
} from '../src/services/checkoutSession';

describe('checkout review and delivery', () => {
  it('retains the purchased lines and their original amounts on a guest service receipt', () => {
    const receipt = normalizeOrder({
      order_number: 'TEST-1',
      payment_method: 'card',
      payment_status: 'paid',
      order_items: [
        {
          product_id: 'ot12',
          product_name: 'LHA Build — 3 months',
          fulfillment_type: 'digital_training',
          quantity: 1,
          unit_price: 40,
          line_total: 40,
        },
      ],
    });
    expect(receipt.orderNumber).toBe('TEST-1');
    expect(receipt.paymentStatus).toBe('paid');
    expect(receipt.items).toMatchObject([
      {
        id: 'ot12',
        name: 'LHA Build — 3 months',
        fulfillmentType: 'digital_training',
        lineTotal: 40,
      },
    ]);
  });

  it('keeps the selected tier and quantity when the same bag is replayed', () => {
    const tee = { type: 'product', id: 'p', key: 'p-XL', quantity: 2, price: 20 };
    const monthly = { type: 'training', id: 't', key: 't-month', quantity: 1, price: 25 };
    const annual = { ...monthly, key: 't-year', price: 280 };
    const local = [tee, annual],
      cloud = [tee, monthly];
    expect(mergeCartSnapshots(local, cloud)).toEqual(local);
    const merged = reconcileState({ cart: local }, { cart: cloud }, { cartSnapshots: true }).state
      .cart;
    const replay = reconcileState({ cart: merged }, { cart: merged }, { cartSnapshots: true }).state
      .cart;
    expect(replay.map((line) => [line.key, line.quantity])).toEqual([
      ['p-XL', 2],
      ['t-year', 1],
    ]);
  });

  it('separates temporary guest and account contact details and removes them on completion', () => {
    saveCheckoutDraft(null, { email: 'guest@lha.example' });
    saveCheckoutDraft('fixture', { email: 'member@lha.example' });
    expect(readCheckoutDraft(null).email).toBe('guest@lha.example');
    expect(readCheckoutDraft('fixture').email).toBe('member@lha.example');
    clearCheckoutDraft('fixture');
    expect(readCheckoutDraft('fixture')).toBeNull();
    expect(readCheckoutDraft(null).email).toBe('guest@lha.example');
    clearCheckoutDraft(null);
  });
});
