const clean = (value) => String(value ?? '').trim();

async function checkCenterVision() {
  const target = process.env.CENTER_VISION_API_BASE_URL;
  const configured = clean(target).replace(/\/$/, '');
  // An explicit blank or relative root cannot establish which deployment was checked.
  if (target && !configured) return { status: 'failed', reason: 'unreachable' };
  const base =
    configured ||
    'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api';
  try {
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
