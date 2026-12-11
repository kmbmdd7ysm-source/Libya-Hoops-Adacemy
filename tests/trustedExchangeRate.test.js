import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.fn();

import { fetchUsdToLydRate, validateUsdToLydRate } from '../src/services/commerceSettings';
import { resolveShipping } from '../src/config/shipping';
import { events, canRegister, getEvent } from '../src/data/events';

beforeEach(() => {
  transport.mockReset();
  vi.stubGlobal('fetch', transport);
});
afterEach(() => vi.unstubAllGlobals());

describe('backend-authoritative exchange rate', () => {
  it('retrieves and validates the approved backend value', async () => {
    transport.mockResolvedValue(Response.json({ ok: true, usdToLydRate: 8.5 }));
    await expect(fetchUsdToLydRate()).resolves.toBe(8.5);
    expect(transport).toHaveBeenCalledWith(
      '/api/commerce-settings',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
  });

  it.each([0, -1, null, undefined, 'not-a-number', NaN, Infinity, -Infinity])(
    'rejects unsafe rate %s',
    (value) => expect(() => validateUsdToLydRate(value)).toThrow('invalid_exchange_rate'),
  );

  it('does not silently replace a failed backend response with a local rate', async () => {
    transport.mockResolvedValue(new Response('', { status: 503 }));
    await expect(fetchUsdToLydRate()).rejects.toThrow('commerce_settings_unavailable');
  });

  it('changes new shipping calculations when the approved rate changes', () => {
    expect(
      resolveShipping('LY', { hasPhysical: true, subtotalUsd: 40, usdToLydRate: 8 })
        .canonicalAmount,
    ).toBe(2.5);
    expect(
      resolveShipping('LY', { hasPhysical: true, subtotalUsd: 40, usdToLydRate: 10 })
        .canonicalAmount,
    ).toBe(2);
  });
});

describe('event catalog consistency', () => {
  it('keeps the closed, zero-capacity-remaining demo event private and unregistrable', () => {
    const event = events.find(({ id }) => id === 'ev03');
    expect(event).toMatchObject({ price: 0, status: 'closed', remaining: 0, capacity: 50 });
    expect(canRegister(event)).toBe(false);
    expect(getEvent(event.slug)).toBeUndefined();
  });
});
