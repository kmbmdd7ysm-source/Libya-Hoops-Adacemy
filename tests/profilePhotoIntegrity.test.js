import { beforeEach, afterEach, expect, vi, it } from 'vitest';
import {
  validateProfileImage,
  PROFILE_IMAGE_MAX_BYTES,
  createProfileImageDataUrl,
} from '../src/utils/profileImage';
const jpg = 'data:image/jpeg;base64,/9j/2Q==';
const huge = 'data:image/jpeg;base64,/9j/' + 'A'.repeat(250000);
let bitmap, draw, encode;
beforeEach(() => {
  bitmap = { width: 1200, height: 600, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
  draw = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: vi.fn(),
    drawImage: draw,
  });
  encode = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(jpg);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('rejects empty and oversized files before decoding', async () => {
  for (const file of [
    null,
    { type: 'video/mp4', size: 16 },
    { type: 'image/heic', size: 0 },
    { type: 'image/webp', size: PROFILE_IMAGE_MAX_BYTES + 1 },
  ]) {
    expect((await validateProfileImage(file)).valid).toBe(false);
  }
});
it('recognizes JPEG and WebP headers and keeps native HEIF decoding available', async () => {
  const entries = [
    ['image/jpeg', new Uint8Array([255, 216, 255])],
    ['image/webp', 'RIFFxxxxWEBP'],
    ['image/heif', 'native data'],
  ];
  for (const [type, data] of entries)
    expect((await validateProfileImage(new File([data], 'image', { type }))).valid).toBe(true);
});
it('downscales a wide photo and releases the source once after reducing quality', async () => {
  encode.mockReturnValueOnce(huge);
  expect(await createProfileImageDataUrl({})).toBe(jpg);
  expect(draw.mock.calls.map((args) => args.slice(-2))).toEqual([
    [256, 128],
    [240, 120],
  ]);
  expect(bitmap.close).toHaveBeenCalledTimes(1);
});
it.each([huge, 'data:,', 'data:image/jpeg;base64,', 'data:image/jpeg;base64,bad?'])(
  'does not submit unusable canvas data %#',
  async (value) => {
    encode.mockReturnValue(value);
    await expect(createProfileImageDataUrl({})).rejects.toThrow();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  },
);
it('does not turn an undecodable zero-size source into a blank photo', async () => {
  bitmap.height = 0;
  await expect(createProfileImageDataUrl({})).rejects.toThrow('invalid_profile_image');
  expect(bitmap.close).toHaveBeenCalledTimes(1);
  expect(draw).not.toHaveBeenCalled();
});
it('cleans up on unsupported canvas', async () => {
  HTMLCanvasElement.prototype.getContext.mockReturnValueOnce(null);
  await expect(createProfileImageDataUrl({})).rejects.toThrow(
    'profile_image_processing_unavailable',
  );
  expect(bitmap.close).toHaveBeenCalledTimes(1);
});
it.each([true, false])(
  'releases the temporary URL after a browser fallback, success %s',
  async (ok) => {
    globalThis.createImageBitmap.mockRejectedValue(new Error('unsupported'));
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:fixture', revokeObjectURL: revoke });
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 60;
        naturalHeight = 120;
        set src(_value) {
          queueMicrotask(() => (ok ? this.onload() : this.onerror()));
        }
      },
    );
    const pending = createProfileImageDataUrl({});
    if (ok) {
      await expect(pending).resolves.toBe(jpg);
      expect(draw.mock.calls[0].slice(-2)).toEqual([60, 120]);
    } else await expect(pending).rejects.toThrow('invalid_profile_image');
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:fixture');
  },
);
