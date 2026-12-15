import { afterEach, expect, it, vi } from 'vitest';
import geo from '../api/geo';
import publicConfig from '../api/public-config';
import notify from '../api/order-notification';
import {
  matchesVerifiedTrainingSettlement,
  quoteTrainingCheckout,
} from '../server/trainingCheckout.mjs';

// Each item fits in safe integer cents, but the combined amount cannot.
vi.mock('../src/data/onlineTraining.js', () => ({
  onlineTraining: ['a', 'b'].map((id) => ({
    id,
    title: { en: id },
    available: true,
    price: 50000000000000,
  })),
}));

afterEach(() => vi.unstubAllGlobals());

it('rejects an unrepresentable total instead of granting a rounded quote', () => {
  expect(() =>
    quoteTrainingCheckout({
      currency: 'USD',
      items: ['a', 'b'].map((id) => ({ type: 'training', id, quantity: 1 })),
    }),
  ).toThrow('invalid_catalog_total');
});

it('does not accept matching references from an unknown payment mode', () => {
  const order = {
    mode: 'preview',
    paymentStatus: 'unpaid',
    amount: 1,
    currency: 'USD',
    orderId: '1',
    merchantAccountId: '2',
    sessionId: '3',
  };
  expect(matchesVerifiedTrainingSettlement(order, { ...order, status: 'settled' })).toBe(false);
});

const response = () => ({
  setHeader: vi.fn(),
  status: vi.fn().mockReturnThis(),
  end: vi.fn(),
  json: vi.fn(),
});
it.each([
  [geo, 'HEAD', 200],
  [publicConfig, 'HEAD', 204],
  [publicConfig, 'POST', 405],
])('returns no body or cacheable customer configuration %#', (handler, method, status) => {
  const res = response();
  handler({ method }, res);
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', expect.stringContaining('no-store'));
  expect(res.status).toHaveBeenCalledWith(status);
  expect(res.json).not.toHaveBeenCalled();
  expect(res.end).toHaveBeenCalledOnce();
});
it.each([undefined, null, '', []])(
  'rejects empty order bodies before contacting the center %#',
  async (body) => {
    const res = response();
    const transport = vi.fn();
    vi.stubGlobal('fetch', transport);
    await notify({ method: 'POST', body }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(transport).not.toHaveBeenCalled();
  },
);
