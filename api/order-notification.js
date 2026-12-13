import { ACTION, SESSION, readCookie } from '../server/customer-cookie.js';
import { inquiryEmail } from '../server/inquiry-email.js';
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

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

// PostgreSQL Decimal(20,4). Use exact arithmetic, including above Number.MAX_SAFE_INTEGER.
function amount(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value);
  if (!/^\d{1,16}(?:\.\d{1,4})?$/.test(text)) return null;
  const [units, fraction = ''] = text.split('.');
  return BigInt(units + fraction.padEnd(4, '0'));
}

function quote(value) {
  if (amount(value) !== null) return String(value);
  // Legacy carts sum JS numbers. Only remove floating-point residue, never
  // turn a price outside the accepted precision into a different quote.
  if (['number', 'string'].includes(typeof value) && /^\d{1,9}\.\d{5,24}$/.test(String(value))) {
    const n = Number(value);
    const precise = n.toFixed(4);
    if (Math.abs(n - Number(precise)) <= Math.min(1e-8, 4 * Number.EPSILON * n)) return precise;
  }
  throw new OrderRejected(400, 'invalid_checkout_quote');
}

function verifyConfirmation(payload, subtotalQuote, shippingQuote) {
  if (typeof payload?.publicId !== 'string' || !/^LH-ORD-\d{7,}$/.test(payload.publicId))
    throw new Error('center_vision_order_id_missing');
  if (
    (payload.ok !== undefined && payload.ok !== true) ||
    (payload.duplicate !== undefined && typeof payload.duplicate !== 'boolean') ||
    (payload.currencyCode !== undefined && payload.currencyCode !== 'USD') ||
    (payload.status !== undefined &&
      !['CONFIRMED', 'PROCESSING', 'COMPLETED', 'CANCELLED'].includes(payload.status)) ||
    (payload.paymentStatus !== undefined &&
      !['UNPAID', 'PARTIALLY_PAID', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(
        payload.paymentStatus,
      )) ||
    (payload.fulfillmentStatus !== undefined &&
      !['UNFULFILLED', 'PARTIAL', 'FULFILLED', 'ON_HOLD', 'CANCELLED'].includes(
        payload.fulfillmentStatus,
      ))
  )
    throw new Error('order_state_unconfirmed');
  // Preserve legacy ID-only acknowledgements. A detailed receipt must balance
  // even if its original prices differ from a later cart during recovery.
  const inactive =
    payload.status === 'CANCELLED' ||
    payload.fulfillmentStatus === 'CANCELLED' ||
    payload.paymentStatus === 'REFUNDED';
  if (
    !inactive &&
    !['subtotal', 'shippingTotal', 'total'].some((key) => Object.hasOwn(payload, key))
  )
    return;
  const subtotal = amount(payload.subtotal);
  const shipping = amount(payload.shippingTotal);
  if (
    subtotal === null ||
    shipping === null ||
    subtotal + shipping !== amount(payload.total) ||
    (!payload.duplicate &&
      ((subtotalQuote !== undefined && subtotal !== amount(subtotalQuote)) ||
        shipping !== amount(shippingQuote)))
  )
    throw new Error('order_totals_unconfirmed');
  // Only a complete, consistent recovery of a terminal order can retire its key.
  // Never authorize another purchase on an ambiguous transport failure.
  if (inactive) {
    const recovered =
      payload.duplicate === true &&
      payload.status &&
      payload.paymentStatus &&
      payload.fulfillmentStatus &&
      payload.currencyCode === 'USD';
    throw new OrderRejected(409, recovered ? 'inactive_order' : 'order_rejected');
  }
}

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
  const email = inquiryEmail(syncPayload.email);
  const currencyCode = clean(
    syncPayload?.currency || input.canonicalCurrency || 'USD',
  ).toUpperCase();
  const fullName = clean(input.customerName || input.name || 'LHA customer');
  const phone = clean(input.customerPhone);
  const shippingAddress = { ...parseObject(syncPayload.shipping) };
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
  if (
    deliveryCountry !== 'LY' ||
    (shippingAddress.countryCode != null &&
      clean(shippingAddress.countryCode).toUpperCase() !== 'LY') ||
    [
      'firstName',
      'lastName',
      'address',
      'line1',
      'city',
      'postal',
      'apartment',
      'state',
      'phone',
      'locale',
    ].some((key) => shippingAddress[key] != null && typeof shippingAddress[key] !== 'string')
  )
    throw new OrderRejected(400, 'unsupported_cod_country');
  shippingAddress.country = deliveryCountry;
  if (!fullName || (input.customerPhone != null && typeof input.customerPhone !== 'string'))
    throw new OrderRejected(400, 'invalid_contact');

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      idempotencyKey,
    )
  )
    throw new OrderRejected(400, 'invalid_idempotency_key');
  if (!email || (input.customerEmail != null && inquiryEmail(input.customerEmail) !== email))
    throw new OrderRejected(400, 'invalid_customer_email');
  if (
    currencyCode !== 'USD' ||
    (input.canonicalCurrency != null &&
      clean(input.canonicalCurrency).toUpperCase() !== currencyCode)
  )
    throw new OrderRejected(400, 'invalid_currency');
  const subtotalQuote =
    input.canonicalSubtotal == null ? undefined : quote(input.canonicalSubtotal);
  const shippingQuote = quote(input.canonicalShippingTotal ?? '0');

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
          sourceOrderNumber: clean(input.orderNumber),
          shippingTotal: shippingQuote,
          expectedSubtotal: subtotalQuote,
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
      if (!response.ok || response.status === 202)
        throw new Error(`center_vision_${response.status}`);
      const payload = text ? JSON.parse(text) : {};
      verifyConfirmation(payload, subtotalQuote, shippingQuote);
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
  if (!clean(input.orderNumber) || !clean(input.message) || !syncPayload) {
    return res.status(400).json({ ok: false, error: 'missing_order_sync_payload' });
  }

  const token = readCookie(req, SESSION);
  if (readCookie(req, ACTION) && (token || syncPayload.accountScope !== 'guest'))
    return res.status(409).json({ ok: false, error: 'order_rejected', retryable: false });
  const stage = 'center_vision';
  try {
    const centerVision = await syncCenterVision(
      syncPayload,
      input,
      token,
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
      if (error.message === 'inactive_order')
        return res.status(409).json({
          ok: false,
          error: 'inactive_order',
          retryable: false,
          retiredAttempt: clean(syncPayload.idempotencyKey),
        });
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
