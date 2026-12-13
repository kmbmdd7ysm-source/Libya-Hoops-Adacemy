import { SESSION, readCookie } from '../server/customer-cookie.js';
import { canonicalVariantSku } from '../src/utils/variantSku.js';
import { retryAfterMs } from '../src/utils/retryAfter.js';
const CENTER_VISION_API = (
  process.env.CENTER_VISION_API_BASE_URL ||
  'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api'
).replace(/\/$/, '');

class OrderRejected extends Error {
  constructor(status, reason) {
    super(reason);
    this.status = status;
  }
}

class OrderBusy extends Error {
  constructor(status, retryAfter) {
    super('order_busy');
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function checkBackpressure(response) {
  if (response.status !== 429 && response.status !== 503) return;
  const value = response.headers?.get('retry-after')?.trim();
  if (response.status === 503 && !value) return;
  // Never relay arbitrary header text or the provider's error body.
  response.body?.cancel().catch(() => {});
  throw new OrderBusy(response.status, Math.ceil((retryAfterMs(value) ?? 60000) / 1000));
}

const clean = (value) => String(value ?? '').trim();

function parseObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeLines(syncPayload) {
  if (!Array.isArray(syncPayload?.items) || !syncPayload.items.length) {
    throw new OrderRejected(400, 'order_lines_missing');
  }
  const totals = new Map();
  for (const item of syncPayload.items) {
    const sku = canonicalVariantSku(clean(item?.sku).toUpperCase());
    const units = item?.quantity;
    const quantity = typeof units === 'string' && /^\d+$/.test(units) ? Number(units) : units;
    if (
      !/^[A-Z0-9][A-Z0-9._:-]{0,79}$/.test(sku) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity + (totals.get(sku) || 0) > 99
    ) {
      throw new OrderRejected(400, 'invalid_order_line');
    }
    totals.set(sku, (totals.get(sku) || 0) + quantity);
  }
  return Array.from(totals, ([sku, quantity]) => ({ sku, quantity }));
}

async function syncCenterVision(syncPayload, input, customerToken, clientRetries) {
  const idempotencyKey = clean(syncPayload?.idempotencyKey);
  const email = clean(syncPayload?.email).toLowerCase();
  const currencyCode = clean(
    syncPayload?.currency || input.canonicalCurrency || 'USD',
  ).toUpperCase();
  const fullName = clean(input.customerName || input.name || 'LHA customer');
  const phone = clean(input.customerPhone);
  const shippingAddress = parseObject(syncPayload?.shipping) || {};
  const lines = normalizeLines(syncPayload);
  // COD sync is currently a physical-goods SKU endpoint. Never mislabel a
  // digital training subscription or event as a shippable paid order.
  if (
    syncPayload.items.length > 25 ||
    syncPayload.items.some(
      (item) =>
        (item?.type && item.type !== 'product') ||
        (item?.fulfillmentType && item.fulfillmentType !== 'physical'),
    )
  ) {
    throw new OrderRejected(400, 'unsupported_cod_fulfillment');
  }
  if (
    clean(input.paymentMethod).toLowerCase() !== 'cash on delivery' ||
    clean(syncPayload.paymentMethod || 'cash_on_delivery').toLowerCase() !== 'cash_on_delivery'
  ) {
    throw new OrderRejected(400, 'invalid_cod_payment_method');
  }
  const deliveryCountry = clean(
    shippingAddress.country || shippingAddress.countryCode,
  ).toUpperCase();
  if (deliveryCountry !== 'LY') throw new OrderRejected(400, 'unsupported_cod_country');

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      idempotencyKey,
    )
  )
    throw new OrderRejected(400, 'invalid_idempotency_key');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new OrderRejected(400, 'invalid_customer_email');
  if (!/^[A-Z]{3}$/.test(currencyCode)) throw new OrderRejected(400, 'invalid_currency');

  // Bind the retry to the checkout owner even when another tab changes the cookie.
  // Older clients have no explicit scope and retain the original server checks.
  const expected = syncPayload.accountScope;
  if (expected !== undefined) {
    const scopeChanged = new OrderRejected(409, 'checkout_session_changed');
    if (expected === 'guest' ? customerToken : !customerToken || typeof expected !== 'string')
      throw scopeChanged;
    if (expected !== 'guest') {
      const session = await fetch(CENTER_VISION_API + '/v1/lha/customer/session', {
        headers: { accept: 'application/json', authorization: 'Bearer ' + customerToken },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
      });
      checkBackpressure(session);
      if (session.status === 401 || session.status === 403) throw scopeChanged;
      if (!session.ok) throw new Error('customer_session_unavailable');
      if ((await session.json())?.id !== expected) throw scopeChanged;
    }
  }

  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(`${CENTER_VISION_API}/v1/public/store/lha/cod-order`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          ...(customerToken ? { authorization: 'Bearer ' + customerToken } : {}),
        },
        body: JSON.stringify({
          fullName,
          email,
          phone: phone || undefined,
          locale: clean(shippingAddress.locale || input.language || 'en').toLowerCase(),
          currencyCode,
          idempotencyKey,
          sourceOrderNumber: clean(input.orderNumber) || undefined,
          shippingTotal: clean(input.canonicalShippingTotal || '0'),
          ...(input.canonicalSubtotal != null
            ? { expectedSubtotal: clean(input.canonicalSubtotal) }
            : {}),
          shippingAddress,
          lines,
        }),
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      });
      checkBackpressure(response);
      const text = await response.text().catch(() => '');
      if (response.status >= 400 && response.status < 500 && response.status !== 408) {
        throw new OrderRejected(response.status, 'center_vision_rejected_order');
      }
      if (!response.ok) throw new Error(`center_vision_${response.status}`);
      const payload = text ? JSON.parse(text) : {};
      if (typeof payload?.publicId !== 'string' || !/^LH-ORD-\d{7,}$/.test(payload.publicId))
        throw new Error('center_vision_order_id_missing');
      return payload;
    } catch (error) {
      // A browser that owns recovery sends up to three requests with the same key.
      // Only older callers without that contract need retries inside the gateway.
      if (clientRetries || error instanceof OrderRejected || error instanceof OrderBusy)
        throw error;
      lastError = error;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 350 * 2 ** attempt));
    }
  }
  throw lastError || new Error('center_vision_sync_failed');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  if (
    Number(req.headers?.['content-length'] || 0) > 64_000 ||
    (req.body && Buffer.byteLength(JSON.stringify(req.body)) > 64_000)
  ) {
    return res.status(413).json({ ok: false, error: 'request_too_large' });
  }

  const headers = req.headers || {};
  if (
    headers['sec-fetch-site'] === 'cross-site' ||
    ((readCookie(req, SESSION) || headers.origin) && headers.origin !== 'https://' + headers.host)
  ) {
    return res.status(403).json({ ok: false, error: 'invalid_origin' });
  }
  if (headers['content-type'] && !/^application\/json(?:\s*;|$)/i.test(headers['content-type'])) {
    return res.status(415).json({ ok: false, error: 'json_required' });
  }
  const input = req.body && typeof req.body === 'object' ? req.body : {};
  const syncPayload = parseObject(input.syncPayload);
  if (!input.orderNumber || !input.message || !syncPayload) {
    return res.status(400).json({ ok: false, error: 'missing_order_sync_payload' });
  }

  const stage = 'center_vision';
  try {
    const centerVision = await syncCenterVision(
      syncPayload,
      input,
      readCookie(req, SESSION),
      headers['x-lha-order-retry'] === 'client',
    );
    const canonicalOrderNumber = centerVision.publicId;

    return res.status(200).json({
      ok: true,
      provider: 'center-vision',
      orderNumber: canonicalOrderNumber,
      duplicate: Boolean(centerVision.duplicate),
      centerVision: 'synced',
      centerVisionOrderPublicId: canonicalOrderNumber,
      notification: ['sent', 'pending'].includes(centerVision.notification)
        ? centerVision.notification
        : 'not_sent',
    });
  } catch (error) {
    if (error instanceof OrderBusy) {
      res.setHeader('Retry-After', String(error.retryAfter));
      return res.status(error.status).json({ ok: false, error: 'order_busy', retryable: false });
    }
    if (error instanceof OrderRejected) {
      return res
        .status(error.status)
        .json({ ok: false, error: 'order_rejected', retryable: false });
    }
    // JSON parsers can include part of the response in an exception message.
    const detail = error?.name === 'TimeoutError' ? 'timeout' : 'confirmation_unavailable';
    console.error('LHA_ORDER_SYNC_FAILED', { stage, detail });
    return res.status(502).json({
      ok: false,
      error: 'order_sync_failed',
      stage,
      // Provider and infrastructure diagnostics remain in server logs. Do not
      // expose downstream response bodies or internal service endpoints.
      retryable: true,
    });
  }
}
