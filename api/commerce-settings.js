const CENTER_VISION_API = (
  process.env.CENTER_VISION_API_BASE_URL ||
  'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api'
).replace(/\/$/, '');

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  try {
    const upstream = await fetch(`${CENTER_VISION_API}/v1/public/store/lha/commerce-settings`, {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
    if (!upstream.ok) throw new Error('settings_unavailable');
    const settings = await upstream.json();
    if (settings?.currency !== 'USD' || settings.shippingCountry !== 'LY' ||
        typeof settings.usdToLydRate !== 'number' || !Number.isFinite(settings.usdToLydRate) ||
        settings.usdToLydRate <= 0 || settings.shippingLyd !== 20 ||
        settings.freeShippingThresholdUsd !== 70) throw new Error('settings_invalid');
    if (req.query?.view === 'payment-methods') {
      const methods = Array.isArray(settings.paymentMethods) ? settings.paymentMethods : [];
      return res.status(200).json({ methods: methods.filter(code =>
        ['cash_on_delivery', 'libyan_card', 'international_card', 'digital_wallet'].includes(code)) });
    }
    return res.status(200).json({ ok: true, usdToLydRate: settings.usdToLydRate });
  } catch {
    return res.status(503).json({ ok: false, error: 'commerce_settings_unavailable' });
  }
}
