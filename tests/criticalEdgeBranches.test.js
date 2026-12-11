import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { customerRequest } = vi.hoisted(() => ({ customerRequest: vi.fn() }));
vi.mock('../src/services/customer', () => ({ customerRequest }));
import * as cloud from '../src/services/sync/cloudState';
import {
  clearPendingCommercePreference,
  readPendingCommercePreference,
  writePendingCommercePreference,
} from '../src/services/commercePreferences';
import {
  clearUserScope,
  createChannel,
  safeRead,
  safeRemove,
  safeWrite,
} from '../src/services/sync/storage';

describe('critical defensive edge branches', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it('handles absent, null, and unavailable storage without leaking state', () => {
    expect(safeRead('missing', 7)).toBe(7);
    localStorage.setItem('nullish', 'null');
    expect(safeRead('nullish', 8)).toBe(8);
    expect(safeWrite('ok', { a: 1 })).toBe(true);
    expect(safeRemove('ok')).toBe(true);
    expect(() => clearUserScope(['cart'], null)).not.toThrow();

    vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
      throw new Error('blocked');
    });
    expect(safeRead('blocked', 'fallback')).toBe('fallback');
  });

  it('uses BroadcastChannel when available and rejects malformed/noise storage events', () => {
    const posted = [];
    let delivered;
    const close = vi.fn();
    class FakeBroadcastChannel {
      constructor() {
        this.onmessage = null;
        delivered = (data) => this.onmessage?.({ data });
      }
      postMessage(message) {
        posted.push(message);
      }
      close() {
        close();
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
    const received = [];
    const channel = createChannel('edges', (message) => received.push(message));
    const own = channel.post('sync', { ok: true });
    expect(posted).toEqual([own]);
    delivered(null);
    delivered({ ...own, messageId: 'remote', originTabId: 'other' });
    window.dispatchEvent(new StorageEvent('storage', { key: 'wrong', newValue: '{}' }));
    window.dispatchEvent(new StorageEvent('storage', { key: '__bc__:edges', newValue: '' }));
    window.dispatchEvent(new StorageEvent('storage', { key: '__bc__:edges', newValue: '{' }));
    expect(received).toHaveLength(1);
    channel.close();
    expect(close).toHaveBeenCalledOnce();
  });

  it('normalizes malformed pending commerce preference payloads and guest operations', () => {
    expect(writePendingCommercePreference(null, {})).toBe(false);
    expect(readPendingCommercePreference(null)).toBeNull();
    expect(clearPendingCommercePreference(null)).toBe(false);

    localStorage.setItem('lha-commerce-preference-pending:user:u', JSON.stringify('bad'));
    expect(readPendingCommercePreference('u')).toBeNull();
    localStorage.setItem(
      'lha-commerce-preference-pending:user:u',
      JSON.stringify({ preferredCurrency: 'EUR', preferredCountry: 'BAD', updatedAt: 'x' }),
    );
    expect(readPendingCommercePreference('u')).toEqual({
      preferredCurrency: 'USD',
      preferredCountry: undefined,
      updatedAt: 0,
    });
    expect(writePendingCommercePreference('u', {})).toBe(true);
  });

  it('propagates central read and write failures while leaving guest state local', async () => {
    await expect(cloud.fetchCommercePreferences(null)).resolves.toBeNull();
    customerRequest.mockRejectedValue(new Error('denied'));
    for (const request of [
      () => cloud.fetchCloudState('u'),
      () => cloud.fetchProfile('u'),
      () => cloud.upsertProfile('u', {}),
      () => cloud.updateCommercePreferences('u', {}),
    ])
      await expect(request()).rejects.toThrow('denied');
  });
});
