import { afterEach, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import inventory from '../api/center-vision-inventory.js';
import { publicInventory, rememberEditions } from '../src/utils/publicInventory';
import { storeCatalog } from '../src/utils/storeCatalog';

const rgb = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEggGAZGtzVwAAAABJRU5ErkJggg==',
  'base64',
);
const sha = createHash('sha256').update(rgb).digest('hex');
const img = (id) => '/api/center-vision-inventory?image=' + id;
const variant = { sku: 'LHA-CV-SHORT-RED-M', color: 'red', size: 'M' };
const fields = {
  nameEn: 'Pro shorts',
  nameAr: 'شورت',
  descriptionEn: 'Comfortable',
  descriptionAr: 'مريح',
  image: img('g-' + sha),
  category: 'clothing',
  subcategory: 'shorts',
};
const page = { slug: 'lha-cv-short', fields, variants: [variant] };
const cover = img('g-' + 'a'.repeat(64));
const red = { image: cover, color: 'red' };
const photo = { image: img('g-' + 'b'.repeat(64)), color: 'all' };
const feed = (gallery, pg = page) =>
  publicInventory({
    authority: 'center-vision',
    variants: [{ sku: variant.sku, price: 12, available: 7 }],
    editions: [{ ...pg, fields: { ...fields, gallery } }],
  });

it('validates colour assignments and preserves the order of approved public images', () => {
  const view = feed([{ ...red, cost: 'hidden' }, photo]);
  expect(view.editions[0].fields.gallery).toEqual([red, photo]);
  const snapshot = {};
  rememberEditions(snapshot, view);
  expect(storeCatalog(snapshot).at(-1)).toMatchObject({
    image: fields.image,
    editionPhotos: [red, photo],
    colors: [{ key: 'red', image: cover }],
  });
  expect(feed([red], { slug: 'existing', variants: [] }).editions).toHaveLength(1);
  for (const wrong of [
    null,
    new Array(13).fill(photo),
    [null],
    [red, red],
    [{ ...red, color: 'blue' }],
    [{ ...red, color: 'black' }],
    [{ ...red, image: img('t-' + sha) }],
  ]) {
    expect(feed(wrong).editions).toBeUndefined();
  }
});

afterEach(() => vi.unstubAllGlobals());
async function request(image, upstream) {
  const call = vi.fn().mockImplementation(() => upstream);
  vi.stubGlobal('fetch', call);
  const res = { status: vi.fn().mockReturnThis(), setHeader: vi.fn(), end: vi.fn() };
  await inventory({ method: 'GET', query: { image, v: '123' } }, res);
  return {
    status: res.status.mock.calls[0][0],
    body: res.end.mock.calls[0][0],
    headers: res.setHeader,
    call,
  };
}
it.each(['g-', 't-'])('relays only digest-matched PNG data for %s references', async (prefix) => {
  const id = prefix + sha;
  const result = await request(id, new Response(rgb, { headers: { 'content-type': 'image/png' } }));
  expect(result.status).toBe(200);
  expect(result.call).toHaveBeenCalledWith(
    expect.stringContaining('/v1/public/lha/images/' + id),
    expect.objectContaining({ redirect: 'error', credentials: 'omit', cache: 'no-store' }),
  );
  expect(result.headers).toHaveBeenCalledWith('Content-Type', 'image/png');
  expect(result.headers).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
  expect(result.body).toEqual(rgb);
});
it('denies private media, stale links and unexpected upstream content', async () => {
  for (const id of ['https://example.org/test', '../private', ['g-' + sha]])
    expect((await request(id)).call).not.toHaveBeenCalled();
  for (const upstream of [
    new Response(null, { status: 404 }),
    new Response('login'),
    new Response('file', { headers: { 'content-type': 'image/png', 'content-length': '2000001' } }),
    new Response(new Uint8Array(2000001), { headers: { 'content-type': 'image/png' } }),
    new Response('file', { headers: { 'content-type': 'image/png' } }),
    new Response(Buffer.concat([rgb, rgb]), { headers: { 'content-type': 'image/png' } }),
  ])
    expect((await request('g-' + sha, upstream)).status).toBe(404);
  expect((await request('g-' + sha, Promise.reject(Error('offline')))).status).toBe(503);
});
