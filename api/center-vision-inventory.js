import { createHash } from 'node:crypto';
import { centerVisionBase } from '../server/center-vision.js';
import { sharePublicRead, indicateBusy } from '../server/public-read.js';
import { publicInventory } from '../src/utils/publicInventory.js';

const readInventory = sharePublicRead(
  () =>
    fetch(`${centerVisionBase(true)}/v1/public/store/inventory?siteKey=LHA`, {
      credentials: 'omit',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
      redirect: 'error',
    }),
  async (response) => {
    return publicInventory(await response.json().catch(() => null));
  },
);

// Use the same origin as the shop. Center checks the active publication on
// every request. Only re-encoded raster bytes matching their digest may pass.
async function catalogueImage(id, res) {
  const missing = () => res.status(404).end();
  if (typeof id !== 'string' || !/^[gt]-[0-9a-f]{64}$/.test(id)) return missing();
  try {
    const upstream = await fetch(`${centerVisionBase(true)}/v1/public/lha/images/${id}`, {
      credentials: 'omit',
      headers: { accept: 'image/png' },
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
      redirect: 'error',
    });
    if (
      upstream.status !== 200 ||
      upstream.headers.get('content-type') !== 'image/png' ||
      Number(upstream.headers.get('content-length')) > 2000000
    )
      return missing();
    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (
      bytes.length > 2000000 ||
      bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      createHash('sha256').update(bytes).digest('hex') !== id.slice(2)
    )
      return missing();
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).end(bytes);
  } catch {
    return res.status(503).end();
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  if (req.query?.image !== undefined) return catalogueImage(req.query.image, res);
  try {
    const inventory = await readInventory();
    if (!inventory) {
      return res.status(502).json({ ok: false, error: 'invalid_inventory_response' });
    }
    return res.status(200).json({ ok: true, ...inventory });
  } catch (error) {
    // A fixed inventory query has no caller-supplied parameters. Center
    // rejects an inconsistent catalog with 400. Invalidate the snapshot,
    // including on the first load, rather than treating it as a timeout.
    if (error?.upstreamStatus === 400)
      return res.status(502).json({ ok: false, error: 'invalid_inventory_response' });
    indicateBusy(res, error);
    return res.status(503).json({ ok: false, error: 'inventory_unavailable' });
  }
}
