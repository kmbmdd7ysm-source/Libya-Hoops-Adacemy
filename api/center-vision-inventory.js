const CENTER_VISION_API = (
  process.env.CENTER_VISION_API_BASE_URL ||
  'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api'
).replace(/\/$/, '');

function publicInventory(data) {
  if (!Array.isArray(data?.variants)) return null;
  if (data.authority === 'not-enabled' && data.variants.length === 0) {
    return { authority: 'not-enabled', variants: [] };
  }
  if (data.authority !== 'center-vision' || data.variants.length === 0) return null;

  const seen = new Set();
  const variants = [];
  for (const row of data.variants) {
    if (typeof row?.sku !== 'string' || !row.sku || row.sku !== row.sku.trim() ||
        seen.has(row.sku) || !Number.isSafeInteger(row.available) || row.available < 0) return null;
    seen.add(row.sku);
    variants.push({ sku: row.sku, available: row.available });
  }
  return { authority: 'center-vision', variants };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  try {
    const response = await fetch(`${CENTER_VISION_API}/v1/public/store/inventory?siteKey=LHA`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
      redirect: 'error',
    });
    if (!response.ok) return res.status(503).json({ ok: false, error: 'inventory_unavailable' });
    const inventory = publicInventory(await response.json().catch(() => null));
    if (!inventory) {
      return res.status(502).json({ ok: false, error: 'invalid_inventory_response' });
    }
    return res.status(200).json({ ok: true, ...inventory });
  } catch {
    return res.status(503).json({ ok: false, error: 'inventory_unavailable' });
  }
}
