import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createChannel,
  watchGuestLists,
  safeRead,
  safeRemove,
  safeWrite,
} from '../src/services/sync/storage';

describe('defensive storage primitives', () => {
  afterEach(() => vi.restoreAllMocks());

  it('handles malformed JSON and unavailable storage safely', () => {
    localStorage.setItem('broken', '{');
    expect(safeRead('broken', ['fallback'])).toEqual(['fallback']);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('quota');
    });
    expect(safeWrite('x', 1)).toBe(false);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new Error('blocked');
    });
    expect(safeRemove('x')).toBe(false);
  });

  it('deduplicates cross-tab messages and ignores its own messages', () => {
    const received = [];
    const channel = createChannel('test-channel', (message) => received.push(message));
    const own = channel.post('sync', { value: 1 });
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:test-channel',
        newValue: JSON.stringify(own),
      }),
    );
    const external = { ...own, messageId: 'external-1', originTabId: 'other-tab' };
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:test-channel',
        newValue: JSON.stringify(external),
      }),
    );
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: '__bc__:test-channel',
        newValue: JSON.stringify(external),
      }),
    );
    expect(received).toEqual([external]);
    channel.close();
  });
});

it('receives only guest list changes from local storage and stops when the account scope changes', () => {
  const receive = vi.fn();
  const stop = watchGuestLists(['favorites', 'recent'], receive);
  const notify = (key, storageArea = localStorage) =>
    window.dispatchEvent(new StorageEvent('storage', { key, storageArea }));
  try {
    notify('favorites:user:alice');
    notify('other:guest');
    notify('favorites:guest', sessionStorage);
    expect(receive).not.toHaveBeenCalled();
    notify('favorites:guest');
    notify(null);
    expect(receive.mock.calls).toEqual([['favorites'], ['favorites'], ['recent']]);
  } finally {
    stop();
  }
  notify('recent:guest');
  expect(receive).toHaveBeenCalledTimes(3);
});
