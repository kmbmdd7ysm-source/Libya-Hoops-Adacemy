import { eventPublicId, isEventRegistrationId } from '../src/utils/eventRegistration.js';
import { eventReceipt } from '../server/event-registration.js';
import { canonicalVariantSku } from '../src/utils/variantSku.js';
import { SESSION, readCookie } from '../server/customer-cookie.js';
import { storefrontEvents } from '../src/services/storefrontEvents.js';
import { inquiryEmail } from '../server/inquiry-email.js';
const base = (
  process.env.CENTER_VISION_API_BASE_URL ||
  'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api'
).replace(/\/$/, '');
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
      (item.type && item.type !== 'event') ||
      (item.fulfillmentType && item.fulfillmentType !== 'event_registration')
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
  if (
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    (purchaseOption != null && (typeof purchaseOption !== 'string' || !purchaseOption.trim())) ||
    !Number.isSafeInteger(item.quantity) ||
    item.quantity < 1 ||
    item.quantity > 99 ||
    (item.type === 'training' && item.quantity !== 1)
  )
    return null;
  return {
    id: item.id,
    sku: typeof item.sku === 'string' ? canonicalVariantSku(item.sku) : undefined,
    quantity: item.quantity,
    purchaseOption,
  };
}

async function checkScope(base, expected, token, signal) {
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
  return (await result.json())?.id === expected ? 200 : 409;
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
  let path, payload;
  if (action === 'activity' && storefrontEvents.has(body.event)) {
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
  } else if (action === 'payment') {
    // Only payment instruments hosted by the merchant's processor may collect card details.
    // Center Vision receives product identifiers and contact details for central validation.
    if (
      (body.idempotencyKey != null && typeof body.idempotencyKey !== 'string') ||
      (body.customer?.email != null && typeof body.customer.email !== 'string') ||
      !Array.isArray(body.items) ||
      !body.items.length ||
      body.items.length > 25 ||
      body.items.some((item) => !item || typeof item !== 'object' || Array.isArray(item))
    )
      return res.status(400).json({ ok: false });
    path = '/v1/public/store/lha/payment-session';
    const lines = body.items.map(paymentLine);
    const quantities = new Map();
    for (const line of lines) {
      if (!line) return res.status(400).json({ ok: false });
      if (!line.sku) continue;
      const key = line.sku.toUpperCase();
      const count = (quantities.get(key) || 0) + line.quantity;
      if (count > 99) return res.status(400).json({ ok: false });
      quantities.set(key, count);
    }
    const registrations = lines
      .filter((line) => line?.registrationId)
      .map((line) => line.registrationId);
    if (new Set(registrations).size !== registrations.length)
      return res.status(400).json({ ok: false });
    payload = { idempotencyKey: body.idempotencyKey, email: body.customer?.email, items: lines };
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
    const signal = AbortSignal.timeout(12000);
    const scoped = action === 'payment' || action === 'event';
    const token = scoped ? readCookie(req, SESSION) : '';
    if (scoped) {
      const status = await checkScope(base, body.accountScope, token, signal);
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
    if (!upstream.ok)
      return res.status(upstream.status >= 500 ? 503 : upstream.status).json({ ok: false });
    const result = await upstream.json();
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
    if (action === 'payment') {
      if (typeof result?.checkoutUrl !== 'string') return res.status(502).json({ ok: false });
      const checkout = new URL(result.checkoutUrl);
      const merchantOrigins = (process.env.CENTER_VISION_CHECKOUT_ORIGINS || '')
        .split(',')
        .map((value) => value.trim());
      if (
        checkout.protocol !== 'https:' ||
        checkout.username ||
        checkout.password ||
        !merchantOrigins.includes(checkout.origin)
      ) {
        return res.status(502).json({ ok: false });
      }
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
