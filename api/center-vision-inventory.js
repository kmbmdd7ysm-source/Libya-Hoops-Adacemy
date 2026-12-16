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

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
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
