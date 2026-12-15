import { afterEach, expect, it, vi } from 'vitest';
import { readCartLines } from '../src/utils/cartLines';
import { cartRequiresPhysicalShipping, getCartItemFulfillmentType } from '../src/utils/fulfillment';
import { canonicalVariantSku } from '../src/utils/variantSku';
import { safeInternalReturnPath } from '../src/utils/safeReturnPath';
import { createProfileImageDataUrl, validateProfileImage } from '../src/utils/profileImage';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('recovers decimal prices and whole quantities independently of corrupt localized lines', () => {
  const line = Object.freeze({
    key: 'tee-M',
    id: 'tee',
    type: 'product',
    quantity: '2',
    price: '19.95',
    maxStock: '3',
    name: { en: 'Tee', ar: 'قميص' },
    colorName: { en: 'Black', ar: 'أسود' },
  });
  expect(
    readCartLines([
      { ...line, key: 'bad-label', name: { en: 'Tee', ar: [] } },
      { ...line, key: 'bad-color', colorName: { en: {}, ar: 'أسود' } },
      line,
      { ...line, key: 'fraction', maxStock: '1.5' },
      { ...line, key: 'overflow', price: '90071992547409.91' },
    ]),
  ).toEqual([{ ...line, quantity: 2 }]);
});

it('keeps legacy registrations digital when restoring a mixed bag', () => {
  const event = {
    type: 'event',
    registrationId: 'LHA-EVR-0000321',
    key: 'camp',
    id: 'ev13',
    quantity: '2',
  };
  const training = { type: 'training', key: 'plan', id: 'plan', quantity: 1 };
  const bag = readCartLines([event, training, { ...event, key: 'updated' }]);
  expect(bag).toEqual([{ ...event, key: 'updated', quantity: 1 }, training]);
  expect(getCartItemFulfillmentType(bag[0])).toBe('event_registration');
  expect(cartRequiresPhysicalShipping(bag)).toBe(false);
  expect(cartRequiresPhysicalShipping([...bag, { type: 'product' }])).toBe(true);
});

it('does not waive shipping on a restored item without a known fulfillment type', () => {
  const line = { id: 'tee', key: 'tee-M', quantity: 1 };
  expect(readCartLines({ items: [line] })).toEqual([]);
  expect(cartRequiresPhysicalShipping(readCartLines([line]))).toBe(true);
});

it('matches older sock size notation without inventing SKUs from invalid stored values', () => {
  expect(canonicalVariantSku(' LHA-SOCK-PERF-WH-L/XL ')).toBe('LHA-SOCK-PERF-WH-LXL');
  expect(canonicalVariantSku(['LHA-SOCK-PERF-WH-L/XL'])).toBe('');
  expect(canonicalVariantSku(null)).toBe('');
});

it('uses the checkout fallback for absent or malformed route state and preserves encoded choices', () => {
  for (const state of [null, ['/shop'], { pathname: '/account' }]) {
    expect(safeInternalReturnPath(state, '/checkout')).toBe('/checkout');
  }
  const path = '/products/core-logo-tee?color=white&size=M';
  expect(safeInternalReturnPath(encodeURIComponent(path), '/checkout')).toBe(path);
});

it('rejects an untyped browser file before attempting to decode it', async () => {
  const file = new File(['photo'], 'photo');
  await expect(validateProfileImage(file)).resolves.toEqual({ valid: false, reason: 'type' });
});

it('re-encodes a portrait one byte over budget on browsers without a bitmap decoder', async () => {
  vi.stubGlobal('createImageBitmap', undefined);
  const revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:portrait', revokeObjectURL: revoke });
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 600;
      naturalHeight = 1200;
      set src(_url) {
        queueMicrotask(() => this.onload());
      }
    },
  );
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: vi.fn(),
    drawImage,
  });
  const encoded = (bytes) =>
    'data:image/jpeg;base64,' + btoa('\xff\xd8\xff' + 'a'.repeat(bytes - 5) + '\xff\xd9');
  const budget = 180 * 1024;
  const compressed = encoded(budget - 1);
  const encode = vi
    .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    .mockReturnValueOnce(encoded(budget + 1))
    .mockReturnValue(compressed);
  await expect(createProfileImageDataUrl({})).resolves.toBe(compressed);
  expect(encode).toHaveBeenCalledTimes(2);
  expect(drawImage.mock.calls.map((args) => args.slice(-2))).toEqual([
    [128, 256],
    [120, 240],
  ]);
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:portrait');
});
