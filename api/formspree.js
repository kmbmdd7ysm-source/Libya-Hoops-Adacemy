// Legacy route name retained for existing clients. Center Vision is the only destination.
import { inquiryCatalogReference } from '../server/inquiry-catalog.js';
import { publicReadDelay } from '../src/utils/retryAfter.js';
import { inquiryEmail } from '../server/inquiry-email.js';
const CENTER_VISION_API = (
  process.env.CENTER_VISION_API_BASE_URL ||
  'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api'
).replace(/\/$/, '');

const TYPES = new Set([
  'general',
  'program',
  'event',
  'order',
  'coaching',
  'partnership',
  'sponsorship',
  'media',
]);
const clean = (value, max) =>
  typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, max) : '';

// A successful receipt must cover the complete message. The central DTO
// limits count Unicode characters, not the UTF-16 code units used by slice().
function requiredText(value, maximum) {
  if (typeof value !== 'string' || value.includes('\0')) return null;
  const text = value.trim();
  return Array.from(text).length <= maximum ? text : null;
}

export function buildInquiry(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  if (
    [payload.form_type, payload.formType].some(
      (value) => clean(value, 80).toLowerCase() === 'order',
    ) ||
    payload.syncPayload != null
  )
    return null;
  const email = inquiryEmail(payload.email);
  if (!email) return null;
  const newsletter = payload.source === 'newsletter';
  if (newsletter && payload.consent !== true && payload.consent !== 'true') return null;
  const inquiryType = newsletter
    ? 'newsletter_subscription'
    : clean(payload.inquiryType || payload.request_type || 'general', 80).toLowerCase();
  if (!newsletter && !TYPES.has(inquiryType)) return null;
  const attemptId = payload.attemptId;
  if (
    attemptId !== undefined &&
    (newsletter ||
      typeof attemptId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[48][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(attemptId))
  )
    return null;
  const fullName = newsletter
    ? 'Newsletter subscriber'
    : requiredText(payload.fullName || payload.name, 160);
  const message = newsletter
    ? 'Newsletter subscription with explicit consent.'
    : requiredText(payload.message || payload.details, 5000);
  if (!fullName || !message) return null;
  return {
    siteKey: 'LHA',
    ...(attemptId ? { attemptId: attemptId.toLowerCase() } : {}),
    inquiryType,
    fullName,
    email,
    phone: clean(payload.phone, 80) || undefined,
    organizationName: clean(payload.organization, 180) || undefined,
    message,
    locale: (payload.language || payload.locale) === 'ar' ? 'ar' : 'en',
    metadata: {
      source: 'libyahoopsacademy.com',
      category: newsletter ? 'newsletter' : 'contact',
      ...inquiryCatalogReference(
        inquiryType,
        clean(payload.program, 120),
        clean(payload.event, 120),
      ),
      ...(newsletter ? { consent: true, consentRecordedAt: new Date().toISOString() } : {}),
      subject: clean(payload.subject || payload._subject, 180) || null,
      country: clean(payload.country, 80) || null,
      city: clean(payload.city, 120) || null,
      program: inquiryType === 'program' ? clean(payload.program, 120) || null : null,
      event: inquiryType === 'event' ? clean(payload.event, 120) || null : null,
      orderNumber: inquiryType === 'order' ? clean(payload.orderNumber, 80) || null : null,
    },
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  const headers = req.headers || {};
  if (
    headers['sec-fetch-site'] === 'cross-site' ||
    (headers.origin && headers.origin !== 'https://' + headers.host)
  ) {
    return res.status(403).json({ ok: false, error: 'invalid_origin' });
  }
  if (
    (headers.origin || headers['content-type']) &&
    !/^application\/json(?:\s*;|$)/i.test(headers['content-type'] || '')
  ) {
    return res.status(415).json({ ok: false, error: 'json_required' });
  }
  const payload = req.body;
  if (
    Number(req.headers?.['content-length'] || 0) > 32000 ||
    (payload && Buffer.byteLength(JSON.stringify(payload)) > 32000)
  ) {
    return res.status(413).json({ ok: false, error: 'request_too_large' });
  }
  const inquiry = buildInquiry(payload);
  if (!inquiry) return res.status(400).json({ ok: false, error: 'invalid_inquiry' });
  try {
    const upstream = await fetch(`${CENTER_VISION_API}/v1/public/inquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(inquiry),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (!upstream.ok) {
      const delay = publicReadDelay(upstream);
      if (delay !== null) res.setHeader('Retry-After', String(Math.ceil(delay / 1000)));
      await upstream.body?.cancel().catch(() => {});
      const status = delay !== null || upstream.status === 409 ? upstream.status : 502;
      return res.status(status).json({ ok: false, error: 'inquiry_delivery_failed' });
    }
    const receipt = await upstream.json();
    if (
      !receipt ||
      (inquiry.attemptId && receipt.attemptId !== inquiry.attemptId) ||
      (inquiry.inquiryType === 'newsletter_subscription' && receipt.accepted !== true) ||
      typeof receipt.publicId !== 'string' ||
      !/^INQ-\d{7,}$/.test(receipt.publicId)
    ) {
      return res.status(502).json({ ok: false, error: 'inquiry_persistence_unconfirmed' });
    }
    return res.status(200).json({
      ok: true,
      provider: 'center-vision',
      centerVision: 'synced',
      inquiryPublicId: receipt.publicId,
      ...(inquiry.attemptId ? { attemptId: inquiry.attemptId } : {}),
      inbox:
        typeof receipt.inboxThreadPublicId === 'string' &&
        /^COMM-\d{8,}$/.test(receipt.inboxThreadPublicId)
          ? 'routed'
          : 'pending',
    });
  } catch {
    return res.status(502).json({ ok: false, error: 'inquiry_delivery_failed' });
  }
}
