import { beforeEach, describe, it, expect, vi } from 'vitest';
const { customerRequest } = vi.hoisted(() => ({ customerRequest: vi.fn() }));
vi.mock('../src/services/customer', () => ({ customerRequest }));
import * as service from '../src/services/sync/cloudState';
beforeEach(() => {
  customerRequest.mockReset();
});
describe('central customer data', () => {
  it('reads only under the expected customer session', async () => {
    await service.fetchCloudState('u');
    expect(customerRequest.mock.lastCall).toEqual(['state', { userId: 'u', body: undefined }]);
    await service.fetchProfile('u');
    expect(customerRequest.mock.lastCall[0]).toBe('profile');
    await service.fetchCommercePreferences('u');
    expect(customerRequest.mock.lastCall[0]).toBe('profile');
  });
  it('saves versioned shopping state separately from profile fields', async () => {
    await service.upsertCloudState('u', {
      version: 7,
      wishlist: ['p'],
      preferences: { orderHistory: ['private'] },
    });
    expect(customerRequest.mock.lastCall[1].body).toEqual({
      version: 7,
      wishlist: ['p'],
      cart: [],
      compare: [],
      recentlyViewed: [],
    });
  });
  it('keeps unrelated fields out of partial profile writes', async () => {
    await service.upsertProfile('u', {
      firstName: 'A',
      preferredColors: ['blue'],
      role: 'manager',
      marketingConsent: false,
    });
    expect(customerRequest.mock.lastCall[1].body).toEqual({
      first_name: 'A',
      preferred_colors: ['blue'],
      marketing_consent: false,
    });
    await service.upsertProfile('u', { avatarUrl: '', avatar_url: null });
    expect(customerRequest.mock.lastCall[1].body).toEqual({ avatar_url: null });
    await service.updateCommercePreferences('u', { preferredCurrency: 'LYD' });
    expect(customerRequest.mock.lastCall[1].body).toEqual({ preferred_currency: 'LYD' });
  });
  it('returns guest defaults and propagates central failures', async () => {
    await expect(service.fetchCloudState(null)).resolves.toBeNull();
    await expect(service.upsertProfile(null, {})).resolves.toBeNull();
    customerRequest.mockRejectedValue(new Error('offline'));
    await expect(service.fetchProfile('u')).rejects.toThrow('offline');
    await expect(service.upsertCloudState('u', {})).rejects.toThrow('offline');
  });
});
