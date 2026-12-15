import { sharePublicRead, indicateBusy } from '../server/public-read.js';
import { publicInventory } from '../src/utils/publicInventory.js';
const CENTER_VISION_API = (
  process.env.CENTER_VISION_API_BASE_URL ||
  'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api'
).replace(/\/$/, '');

const readInventory = sharePublicRead(
  () =>
    fetch(`${CENTER_VISION_API}/v1/public/store/inventory?siteKey=LHA`, {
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
    indicateBusy(res, error);
    return res.status(503).json({ ok: false, error: 'inventory_unavailable' });
  }
}
