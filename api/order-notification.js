import { centerVisionBase } from '../server/center-vision.js';
import { randomUUID } from 'node:crypto';
import { ACTION, SESSION, readCookie } from '../server/customer-cookie.js';
import { inquiryEmail } from '../server/inquiry-email.js';
import { trainingOrderLine } from '../src/utils/trainingLine.js';
import { canonicalVariantSku } from '../src/utils/variantSku.js';
import { retryAfterMs } from '../src/utils/retryAfter.js';
import { validCheckoutTerms } from '../src/utils/checkoutTerms.js';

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

function verifyConfirmation(payload, subtotalQuote, shippingQuote, hasTraining) {
  if (typeof payload?.publicId !== 'string' || !/^LH-ORD-\d{7,}$/.test(payload.publicId))
    throw new Error('center_vision_order_id_missing');
  if (
    (hasTraining &&
      (!payload.status ||
        !payload.fulfillmentStatus ||
        !payload.paymentStatus ||
        payload.currencyCode !== 'USD' ||
        payload.total == null ||
        !amount(payload.subtotal) ||
        typeof payload.duplicate !== 'boolean' ||
        // Only a recovered order can have advanced past initial registration.
        (!payload.duplicate &&
          (payload.status !== 'CONFIRMED' ||
            payload.paymentStatus !== 'UNPAID' ||
            payload.fulfillmentStatus !== 'UNFULFILLED')))) ||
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
  if (syncPayload.items.length > 25) throw new OrderRejected(400, 'invalid_cart_size');
  const totals = new Map();
  const programs = new Map();
  for (const item of syncPayload.items) {
    if (item?.type === 'training') {
      const line = trainingOrderLine(item);
      if (!line || programs.has(line.programPublicId))
        throw new OrderRejected(400, 'invalid_training_line');
      programs.set(line.programPublicId, line);
      continue;
    }
    const sku = canonicalVariantSku(clean(item?.sku).toUpperCase());
    const units = item?.quantity;
    const quantity = typeof units === 'string' && /^\d+$/.test(units) ? Number(units) : units;
    if (
      (item?.type != null && item.type !== 'product') ||
      (item?.fulfillmentType != null && item.fulfillmentType !== 'physical') ||
      (item?.fulfillment_type != null && item.fulfillment_type !== 'physical') ||
      item?.registrationId != null ||
      item?.eventPublicId != null ||
      item?.programPublicId != null ||
      item?.purchaseOption != null ||
      sku.startsWith('LHA-ONLINE-') ||
      !/^[A-Z0-9][A-Z0-9._:-]{0,79}$/.test(sku) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity + (totals.get(sku) || 0) > 99
    ) {
      throw new OrderRejected(400, 'invalid_order_line');
    }
    totals.set(sku, (totals.get(sku) || 0) + quantity);
  }
  return {
    lines: [...Array.from(totals, ([sku, quantity]) => ({ sku, quantity })), ...programs.values()],
    hasTraining: programs.size > 0,
    hasPhysical: totals.size > 0,
  };
}

async function syncCenterVision(
  syncPayload,
  input,
  customerToken,
  clientRetries,
  recovery,
  requestId,
) {
  const idempotencyKey = clean(syncPayload?.idempotencyKey);
  const email = inquiryEmail(syncPayload.email);
  const currencyCode = clean(
    syncPayload?.currency || input.canonicalCurrency || 'USD',
  ).toUpperCase();
  const fullName = clean(input.customerName || input.name || 'LHA customer');
  const phone = clean(input.customerPhone);
  const shippingAddress = { ...parseObject(syncPayload.shipping) };
  const locale = clean(shippingAddress.locale || input.language || 'en').toLowerCase();
  const { checkoutTerms } = syncPayload;
  if (checkoutTerms !== undefined && !validCheckoutTerms(checkoutTerms, locale))
    throw new OrderRejected(400, 'invalid_checkout_terms');
  const { lines, hasTraining, hasPhysical } = normalizeLines(syncPayload);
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

  if (
    hasTraining &&
    (!amount(subtotalQuote) ||
      input.canonicalShippingTotal == null ||
      (!hasPhysical && amount(shippingQuote) !== 0n) ||
      !clean(shippingAddress.city) ||
      !clean(shippingAddress.line1 || shippingAddress.address) ||
      !clean(input.customerName || input.name) ||
      !clean(syncPayload.accountScope))
  )
    throw new OrderRejected(400, 'incomplete_training_checkout');

  const expectedCashTotalLyd =
    clean(input.currency).toUpperCase() === 'LYD' && input.total != null
      ? quote(input.total)
      : undefined;

  // Bind the retry to the checkout owner even when another tab changes the cookie.
  // Older clients have no explicit scope and retain the original server checks.
  const base = centerVisionBase();
  const expected = syncPayload.accountScope;
  if (expected !== undefined) {
    const scopeChanged = new OrderRejected(409, 'checkout_session_changed');
    if (expected === 'guest' ? customerToken : !customerToken || typeof expected !== 'string')
      throw scopeChanged;
    if (expected !== 'guest') {
      const session = await fetch(base + '/v1/lha/customer/session', {
        headers: {
          'x-request-id': requestId,
          accept: 'application/json',
          authorization: 'Bearer ' + customerToken,
        },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
      });
      checkBackpressure(session);
      if (session.status === 401 || session.status === 403) throw scopeChanged;
      if (!session.ok) throw new Error('customer_session_unavailable');
      const customer = await session.json();
      if (
        customer?.id !== expected ||
        (customer.email !== undefined && inquiryEmail(customer.email) !== email)
      )
        throw scopeChanged;
    }
  }

  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const path = recovery
        ? '/v1/public/store/lha/cod-recovery'
        : '/v1/public/store/lha/cod-order';
      const response = await fetch(base + path, {
        method: 'POST',
        headers: {
          'x-request-id': requestId,
          'content-type': 'application/json',
          accept: 'application/json',
          ...(customerToken ? { authorization: 'Bearer ' + customerToken } : {}),
          // Center #81 rejects new body fields. Carry the validated local quote
          // for gear separately so both releases accept the same single request.
          ...(!hasTraining && expectedCashTotalLyd !== undefined
            ? { 'x-lha-cash-total-lyd': expectedCashTotalLyd }
            : {}),
        },
        body: JSON.stringify({
          fullName,
          email,
          phone: phone || undefined,
          locale,
          checkoutTerms,
          currencyCode,
          idempotencyKey,
          sourceOrderNumber: recovery ? undefined : clean(input.orderNumber),
          shippingTotal: shippingQuote,
          expectedSubtotal: subtotalQuote,
          expectedCashTotalLyd: hasTraining ? expectedCashTotalLyd : undefined,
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
      if (recovery && payload?.duplicate !== true) throw new Error('missing_existing_receipt');
      verifyConfirmation(payload, subtotalQuote, shippingQuote, hasTraining || recovery);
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
  // A recovery has neither the required notification fields nor a write target.
  // Even a retained gateway must never mistake it for a new order.
  const recovery = req.query?.action === 'recover';
  if (
    !syncPayload ||
    (req.query?.action !== undefined && !recovery) ||
    (recovery
      ? !clean(syncPayload.accountScope) || input.orderNumber != null || input.message != null
      : !clean(input.orderNumber) || !clean(input.message))
  ) {
    return res.status(400).json({ ok: false, error: 'missing_order_sync_payload' });
  }

  const token = readCookie(req, SESSION);
  if (readCookie(req, ACTION) && (token || syncPayload.accountScope !== 'guest'))
    return res.status(409).json({ ok: false, error: 'order_rejected', retryable: false });
  const stage = 'center_vision';
  const requestId = randomUUID();
  res.setHeader('X-Request-Id', requestId);
  const start = performance.now();
  const trace = () => ({ requestId, recovery, durationMs: Math.round(performance.now() - start) });
  try {
    const centerVision = await syncCenterVision(
      syncPayload,
      input,
      token,
      recovery || headers['x-lha-order-retry'] === 'client',
      recovery,
      requestId,
    );
    const canonicalOrderNumber = centerVision.publicId;

    console.info('LHA_ORDER_CONFIRMED', { ...trace(), duplicate: Boolean(centerVision.duplicate) });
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
      console.warn('LHA_ORDER_BUSY', {
        ...trace(),
        status: error.status,
        retryAfter: error.retryAfter,
      });
      res.setHeader('Retry-After', String(error.retryAfter));
      return res.status(error.status).json({ ok: false, error: 'order_busy', retryable: false });
    }
    if (error instanceof OrderRejected) {
      console.warn('LHA_ORDER_REJECTED', { ...trace(), status: error.status });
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
    console.error('LHA_ORDER_SYNC_FAILED', { ...trace(), stage, detail });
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
