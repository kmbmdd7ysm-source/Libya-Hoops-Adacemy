import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => vi.fn());
vi.mock('../src/services/checkoutSession.js', async (original) => {
  loaded();
  return original();
});

it('restores the initial cart without loading the payment journal until checkout', async () => {
  const { default: Academy } = await import('../src/Academy.jsx');
  const cart = await import('../src/services/checkoutCart.js');
  expect(Academy).toBeTypeOf('function');
  const revision = cart.saveCheckoutDraft(null, { firstName: 'Fixture' });
  try {
    expect(cart.readCheckoutCart(null)).toEqual([]);
    expect(loaded).not.toHaveBeenCalled();
    const { default: Checkout } = await import('../src/pages/CheckoutPage.jsx');
    expect(Checkout).toBeTypeOf('function');
    expect(loaded).toHaveBeenCalledTimes(1);
    const session = await import('../src/services/checkoutSession.js');
    expect(session.currentCheckoutDraft(null, revision)).toBe(true);
    session.clearCheckoutDraft(null, revision);
    expect(cart.readCheckoutDraft(null)).toBeNull();
  } finally {
    cart.clearCheckoutDraft(null);
  }
});
