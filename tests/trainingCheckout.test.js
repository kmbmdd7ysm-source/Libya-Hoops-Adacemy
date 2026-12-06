import { describe, expect, it } from 'vitest';
import {
  matchesVerifiedTrainingSettlement,
  quoteTrainingCheckout,
} from '../server/trainingCheckout.mjs';

const baseOption = (purchaseOption) => ({
  id: 'ot12',
  type: 'training',
  purchaseOption,
  quantity: 1,
});
const flatPlan = { id: 'ot11', type: 'training', quantity: 1, purchaseOption: null };

describe('training-only server quote', () => {
  it.each([
    ['one-month', 1500],
    ['three-months', 4000],
    ['six-months', 6500],
  ])('quotes the selected real tier %s in USD cents', (purchaseOption, unitAmount) => {
    const quote = quoteTrainingCheckout({ currency: 'USD', items: [baseOption(purchaseOption)] });
    expect(quote).toMatchObject({
      currency: 'USD',
      amount: unitAmount,
      paymentStatus: 'unpaid',
      lines: [{ programId: 'ot12', optionId: purchaseOption, quantity: 1, unitAmount }],
    });
  });

  it('uses the authoritative flat and selected-tier catalog prices to compute the total', () => {
    const quote = quoteTrainingCheckout({
      currency: 'USD',
      displayCurrency: 'LYD',
      items: [baseOption('three-months'), flatPlan],
    });
    expect(quote.amount).toBe(13000);
    expect(quote.lines[1]).toMatchObject({ programId: 'ot11', optionId: null, unitAmount: 9000 });
  });

  it('has no mutable order state and returns only unpaid quotes', () => {
    const quote = quoteTrainingCheckout({ currency: 'USD', items: [flatPlan] });
    expect(quote.paymentStatus).toBe('unpaid');
    expect(Object.isFrozen(quote)).toBe(true);
    expect(Object.isFrozen(quote.lines)).toBe(true);
    expect(Object.isFrozen(quote.lines[0])).toBe(true);
  });

  it.each([
    [null, 'invalid_training_option'],
    ['not-a-tier', 'invalid_training_option'],
  ])('requires an explicit listed tier: %s', (option, code) => {
    expect(() => quoteTrainingCheckout({ currency: 'USD', items: [baseOption(option)] })).toThrow(
      code,
    );
  });

  it.each([
    [[{ ...flatPlan, purchaseOption: 'three-months' }], 'invalid_training_option'],
    [[{ ...flatPlan, id: 'source-pro-split' }], 'training_not_available'],
    [[{ ...flatPlan, type: 'product' }], 'invalid_training_line'],
    [[{ ...flatPlan, quantity: 2 }], 'invalid_training_line'],
    [[flatPlan, flatPlan], 'duplicate_training_program'],
    [[], 'invalid_training_bag'],
  ])('rejects an unsupported request: %o', (items, code) => {
    expect(() => quoteTrainingCheckout({ currency: 'USD', items })).toThrow(code);
  });

  it('does not silently quote a different settlement currency', () => {
    expect(() => quoteTrainingCheckout({ currency: 'LYD', items: [flatPlan] })).toThrow(
      'unsupported_currency',
    );
  });
});

describe('verified provider settlement contract', () => {
  const order = {
    orderId: 'order_fixture',
    sessionId: 'session_fixture',
    merchantAccountId: 'merchant_fixture',
    mode: 'test',
    currency: 'USD',
    amount: 4000,
    paymentStatus: 'unpaid',
  };
  const fixture = { ...order, status: 'settled' };

  it('matches only an already verified settlement tied to the saved server snapshot', () => {
    expect(matchesVerifiedTrainingSettlement(order, fixture)).toBe(true);
    expect(matchesVerifiedTrainingSettlement({ ...order, paymentStatus: 'paid' }, fixture)).toBe(
      false,
    );
  });

  it.each([
    ['status', 'pending'],
    ['currency', 'LYD'],
    ['amount', 3999],
    ['orderId', 'another_order'],
    ['sessionId', 'another_session'],
    ['merchantAccountId', 'another_merchant'],
    ['mode', 'live'],
  ])('does not match a different %s', (key, value) => {
    expect(matchesVerifiedTrainingSettlement(order, { ...fixture, [key]: value })).toBe(false);
  });
});
