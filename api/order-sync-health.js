import { centerVisionBase } from '../server/center-vision.js';
async function checkCenterVision() {
  try {
    const base = centerVisionBase();
    const response = await fetch(`${base}/v1/health/ready`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    if (!response.ok) return { status: 'failed', reason: `http_${response.status}` };
    const health = await response.json().catch(() => null);
    if (health?.status !== 'ready' || health.database !== 'ok' || health.storage?.status !== 'ok') {
      return { status: 'failed', reason: 'readiness_not_confirmed' };
    }
    return { status: 'ready' };
  } catch {
    return { status: 'failed', reason: 'unreachable' };
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }

  const centerVision = await checkCenterVision();
  const ok = centerVision.status === 'ready';
  return res.status(ok ? 200 : 503).json({ ok, orderAuthority: 'center-vision', centerVision });
}
