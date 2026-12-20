import { transferRequest, transferResponse } from '../server/bank-transfer.js';
import { centerVisionBase } from '../server/center-vision.js';
import { publicReadDelay, retryAfterMs } from '../src/utils/retryAfter.js';
import { eventPublicId, isEventRegistrationId } from '../src/utils/eventRegistration.js';
import { eventReceipt } from '../server/event-registration.js';
import { canonicalVariantSku } from '../src/utils/variantSku.js';
import { ACTION, SESSION, readCookie } from '../server/customer-cookie.js';
import { storefrontEvents } from '../src/services/storefrontEvents.js';
import { inquiryEmail } from '../server/inquiry-email.js';
import {
  hostedPayment,
  hostedSession,
  statusRequest,
  statusReceipt,
} from '../server/hosted-payment.js';
function paymentLine(item) {
  if (
    item.type === 'event' ||
    item.fulfillmentType === 'event_registration' ||
    item.registrationId != null
  ) {
    const id = eventPublicId(item.eventPublicId ?? item.id);
    if (
      !id ||
      (item.id != null && (typeof item.id !== 'string' || !item.id.trim())) ||
      !isEventRegistrationId(item.registrationId) ||
      item.quantity !== 1 ||
      item.sku != null ||
      item.purchaseOption != null ||
      (item.type != null && item.type !== 'event') ||
      (item.fulfillmentType != null && item.fulfillmentType !== 'event_registration')
    )
      return null;
    return {
      id: item.id,
      eventPublicId: id,
      type: 'event',
      fulfillmentType: 'event_registration',
      registrationId: item.registrationId,
      quantity: 1,
    };
  }
  const purchaseOption = item.purchaseOption?.id ?? item.purchaseOption;
  const sku =
    typeof item.sku === 'string' ? canonicalVariantSku(item.sku.toUpperCase()) : undefined;
  const training = item.type === 'training' || item.fulfillmentType === 'digital_training';
  if (
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    (purchaseOption != null && (typeof purchaseOption !== 'string' || !purchaseOption.trim())) ||
    !Number.isSafeInteger(item.quantity) ||
    item.quantity < 1 ||
    item.quantity > 99 ||
    (item.sku != null && typeof item.sku !== 'string') ||
    (sku && !/^[A-Z0-9][A-Z0-9._:-]{0,79}$/.test(sku)) ||
    (item.type === 'product' && !sku) ||
    (item.type != null && !['product', 'training'].includes(item.type)) ||
    (item.fulfillmentType != null &&
      item.fulfillmentType !== (training ? 'digital_training' : 'physical')) ||
    (training && (item.quantity !== 1 || item.type === 'product' || sku))
  )
    return null;
  return {
    id: item.id,
    sku,
    quantity: item.quantity,
    purchaseOption,
  };
}

async function checkScope(base, expected, token, signal, email = undefined) {
  // Older clients rely on the existing central session and email checks.
  if (expected === undefined) return 200;
  if (expected === 'guest') return token ? 409 : 200;
  if (!token || typeof expected !== 'string' || !expected) return 409;
  const result = await fetch(base + '/v1/lha/customer/session', {
    headers: { accept: 'application/json', authorization: 'Bearer ' + token },
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (!result.ok) return [401, 403].includes(result.status) ? 409 : 503;
  const customer = await result.json();
  return customer?.id === expected && (!email || inquiryEmail(customer.email) === email)
    ? 200
    : 409;
}
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  if (
    req.headers.origin !== 'https://' + req.headers.host ||
    !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')
  )
    return res.status(403).json({ ok: false });
  const action = req.query?.action;
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return res.status(400).json({ ok: false });
  if (Buffer.byteLength(JSON.stringify(body)) > 32000) return res.status(413).json({ ok: false });
  let path, payload, merchantOrigins;
  const transfer = [
    'transfer-start',
    'transfer-status',
    'transfer-proof',
    'transfer-cancel',
  ].includes(action);
  if (transfer) {
    const operation = action.slice('transfer-'.length);
    path = '/v1/public/store/lha/transfer/' + operation;
    payload = transferRequest(req, operation);
    if (!payload) return res.status(400).json({ ok: false });
  } else if (action === 'activity' && storefrontEvents.has(body.event)) {
    path = '/v1/public/lha/activity';
    payload = { event: body.event };
  } else if (action === 'newsletter' && body.consent === true) {
    const email = inquiryEmail(body.email);
    if (!email) return res.status(400).json({ ok: false });
    path = '/v1/public/lha/newsletter';
    payload = { email, consent: true, locale: body.locale === 'ar' ? 'ar' : 'en' };
  } else if (
    action === 'newsletter-action' &&
    typeof body.id === 'string' &&
    /^INQ-\d{7,}$/.test(body.id) &&
    ['confirm', 'cancel'].includes(body.action) &&
    typeof body.token === 'string' &&
    /^[A-Za-z0-9_-]{43}$/.test(body.token)
  ) {
    path = '/v1/public/lha/newsletter/action';
    payload = { id: body.id, action: body.action, token: body.token };
  } else if (action === 'payment-status') {
    path = '/v1/public/store/lha/payment-status';
    payload = statusRequest(req, body);
    if (!payload) return res.status(403).json({ ok: false });
  } else if (action === 'payment') {
    const email = inquiryEmail(body.customer?.email);
    // Only payment instruments hosted by the merchant's processor may collect card details.
    // Center Vision receives product identifiers and contact details for central validation.
    if (
      (body.idempotencyKey != null &&
        (typeof body.idempotencyKey !== 'string' || !body.idempotencyKey.trim())) ||
      (body.customer?.email != null && !email) ||
      !Array.isArray(body.items) ||
      !body.items.length ||
      body.items.length > 25 ||
      body.items.some((item) => !item || typeof item !== 'object' || Array.isArray(item))
    )
      return res.status(400).json({ ok: false });
    path = '/v1/public/store/lha/payment-session';
    const lines = [];
    const quantities = new Map();
    const programs = new Set();
    const registrations = new Set();
    for (const item of body.items) {
      const line = paymentLine(item);
      if (!line) return res.status(400).json({ ok: false });
      if (line.registrationId) {
        if (registrations.has(line.registrationId)) return res.status(400).json({ ok: false });
        registrations.add(line.registrationId);
      } else if (item.type === 'training' || item.fulfillmentType === 'digital_training') {
        // One plan per program, even when older bags contain several duration keys.
        const key = line.id.trim().toLowerCase();
        if (programs.has(key)) return res.status(400).json({ ok: false });
        programs.add(key);
      } else if (line.sku) {
        const count = (quantities.get(line.sku) || 0) + line.quantity;
        if (count > 99) return res.status(400).json({ ok: false });
        quantities.set(line.sku, count);
      }
      lines.push(line);
    }
    const wallet = body.method === 'digital_wallet';
    const allowed = wallet
      ? process.env.CENTER_VISION_WALLET_ORIGINS
      : process.env.CENTER_VISION_CHECKOUT_ORIGINS;
    merchantOrigins = (allowed || '')
      .split(',')
      .map((value) => value.trim())
      .filter(
        (value) =>
          URL.canParse(value) && new URL(value).origin === value && value.startsWith('https://'),
      );
    if (
      ['method', 'expectedSubtotal', 'quotedTotal', 'shippingTotal'].some((key) =>
        Object.hasOwn(body, key),
      )
    ) {
      payload = hostedPayment(body, lines, email);
      if (!payload || (wallet && !merchantOrigins.length))
        return res.status(400).json({ ok: false });
      if (!merchantOrigins.length) return res.status(503).json({ ok: false });
    } else {
      // Retained clients may query the original identifiers-only contract. The
      // current Center requires a complete quote before it can open a session.
      payload = { idempotencyKey: body.idempotencyKey, email: email ?? undefined, items: lines };
    }
  } else if (action === 'event') {
    const id = eventPublicId(body.id);
    const email = inquiryEmail(body.email);
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    if (
      !id ||
      !email ||
      fullName.length < 2 ||
      fullName.length > 160 ||
      (body.phone != null && typeof body.phone !== 'string') ||
      (body.notes != null && typeof body.notes !== 'string')
    ) {
      return res.status(400).json({ ok: false });
    }
    path = '/v1/public/lha/events/' + id + '/register';
    payload = {
      fullName,
      email,
      phone: body.phone,
      notes: body.notes,
      locale: body.locale === 'ar' ? 'ar' : body.locale === 'en' ? 'en' : undefined,
    };
  } else return res.status(400).json({ ok: false });
  try {
    const base = centerVisionBase();
    const signal = AbortSignal.timeout(12000);
    const scoped =
      transfer || action === 'payment' || action === 'payment-status' || action === 'event';
    const token = scoped ? readCookie(req, SESSION) : '';
    if (scoped) {
      if (readCookie(req, ACTION) && (token || body.accountScope !== 'guest'))
        return res.status(409).json({ ok: false });
      const status = await checkScope(
        base,
        body.accountScope,
        token,
        signal,
        transfer ? payload.email : undefined,
      );
      if (status !== 200) return res.status(status).json({ ok: false });
    }
    const upstream = await fetch(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal,
    });
    const newsletter = action === 'newsletter' || action === 'newsletter-action';
    if (!upstream.ok) {
      if (newsletter) {
        const delay = publicReadDelay(upstream);
        if (delay !== null) res.setHeader('Retry-After', String(Math.ceil(delay / 1000)));
      } else if (action === 'payment-status' && [429, 503].includes(upstream.status)) {
        const delay = retryAfterMs(upstream.headers.get('retry-after'));
        if (delay !== null) res.setHeader('Retry-After', String(Math.ceil(delay / 1000)));
      }
      return res.status(upstream.status >= 500 ? 503 : upstream.status).json({ ok: false });
    }
    // A 202 acknowledges work still in progress, even if the body resembles a receipt.
    if (
      (transfer && ![200, 201].includes(upstream.status)) ||
      (action === 'payment-status' && upstream.status !== 200) ||
      (newsletter && ![200, 201].includes(upstream.status)) ||
      (action === 'payment' && payload.method && ![200, 201].includes(upstream.status))
    )
      return res.status(502).json({ ok: false });
    const result = await upstream.json();
    if (transfer) return transferResponse(res, result, body.accountScope, payload);
    if (newsletter && (result?.ok === false || result?.accepted === false))
      return res.status(502).json({ ok: false });
    if (action === 'activity' && result.recorded === true) return res.status(204).end();
    if (
      action === 'newsletter' &&
      result.accepted === true &&
      typeof result.publicId === 'string' &&
      /^INQ-\d{7,}$/.test(result.publicId)
    )
      return res.status(200).json({ ok: true });
    if (
      action === 'newsletter-action' &&
      result.state === (body.action === 'confirm' ? 'ACTIVE' : 'WITHDRAWN')
    )
      return res.status(200).json({ ok: true, state: result.state });
    if (action === 'payment-status') {
      const receipt = statusReceipt(result, payload.orderNumber);
      if (receipt) return res.status(200).json(receipt);
      return res.status(502).json({ ok: false });
    }
    if (action === 'payment') {
      if (typeof result?.checkoutUrl !== 'string') return res.status(502).json({ ok: false });
      const checkout = new URL(result.checkoutUrl);
      if (
        checkout.protocol !== 'https:' ||
        checkout.username ||
        checkout.password ||
        !merchantOrigins.includes(checkout.origin)
      ) {
        return res.status(502).json({ ok: false });
      }
      if (payload.method) return hostedSession(res, result, checkout.href);
      return res.status(200).json({ ok: true, url: checkout.href });
    }
    if (action === 'event') {
      const receipt = await eventReceipt(base, result, payload.email, signal);
      if (receipt) return res.status(200).json({ ok: true, ...receipt });
    }
    return res.status(502).json({ ok: false });
  } catch {
    return res.status(503).json({ ok: false });
  }
}
