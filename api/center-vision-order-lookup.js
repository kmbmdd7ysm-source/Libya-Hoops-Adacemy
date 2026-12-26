import { centerVisionBase } from '../server/center-vision.js';
import { publicOrderReceipt } from '../server/order-receipt.js';
import { inquiryEmail } from '../server/inquiry-email.js';

const json = (res, status, body) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).json(body);
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { ok: false, error: 'method_not_allowed' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (Object.hasOwn(body, 'guestReminder')) {
    try {
      const response = await fetch(`${centerVisionBase()}/v1/public/store/lha/guest-reminder`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body.guestReminder),
        signal: AbortSignal.timeout(12000),
        redirect: 'error',
        cache: 'no-store',
      });
      if (response.status !== 200)
        return json(res, [400, 404, 409, 429].includes(response.status) ? response.status : 503, {
          ok: false,
        });
      const { revision, enabled, closed, endDate } = await response.json();
      if (
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        typeof enabled !== 'boolean' ||
        typeof closed !== 'boolean' ||
        (enabled && closed) ||
        typeof endDate !== 'string' ||
        !Number.isFinite(Date.parse(endDate))
      )
        return json(res, 502, { ok: false });
      return json(res, 200, { ok: true, revision, enabled, closed, endDate });
    } catch {
      return json(res, 503, { ok: false });
    }
  }
  const orderNumber =
    typeof body.orderNumber === 'string' ? body.orderNumber.trim().toUpperCase() : '';
  const email = inquiryEmail(body.email);

  if (orderNumber.length > 80 || !/^LH-ORD-\d{7,}$/.test(orderNumber) || !email) {
    return json(res, 400, { ok: false, error: 'invalid_lookup' });
  }

  try {
    const response = await fetch(`${centerVisionBase()}/v1/public/store/lha/order-lookup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ orderNumber, email }),
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
      cache: 'no-store',
    });
    if (response.status === 404) return json(res, 404, { ok: false, error: 'order_not_found' });
    if (!response.ok) return json(res, 503, { ok: false, error: 'center_vision_unavailable' });
    if (![200, 201].includes(response.status))
      return json(res, 502, { ok: false, error: 'invalid_center_vision_response' });
    const order = publicOrderReceipt(await response.json().catch(() => null));
    if (!order || order.publicId !== orderNumber)
      return json(res, 502, { ok: false, error: 'invalid_center_vision_response' });
    return json(res, 200, { ok: true, order });
  } catch {
    return json(res, 503, { ok: false, error: 'center_vision_unavailable' });
  }
}
