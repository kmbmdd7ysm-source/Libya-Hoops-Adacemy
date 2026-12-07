import { prepareSupportForm } from '../server/supportForm.mjs';

const ENDPOINT = 'https://formspree.io/f/mqerbqvd';
const CENTER_VISION_API = (
  process.env.CENTER_VISION_API_BASE_URL ||
  'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api'
).replace(/\/$/, '');

async function syncCenterVision(payload) {
  const inquiry = {
    siteKey: 'LHA',
    inquiryType: String(payload.inquiryType || payload.request_type || 'general').slice(0, 80),
    fullName: String(payload.fullName || payload.name || 'Website visitor').slice(0, 160),
    email:
      String(payload.email || '')
        .trim()
        .toLowerCase() || undefined,
    phone: String(payload.phone || '').trim() || undefined,
    organizationName:
      String(payload.organization || '')
        .trim()
        .slice(0, 180) || undefined,
    message: String(
      payload.message || payload.details || payload.subject || 'Website inquiry',
    ).slice(0, 5000),
    locale: String(payload.language || payload.locale || 'en').slice(0, 20),
    metadata: {
      source: 'libyahoopsacademy.com',
      subject: payload.subject || null,
      country: payload.country || null,
      city: payload.city || null,
      program: payload.program || null,
      event: payload.event || null,
      orderNumber: payload.orderNumber || null,
      submittedAt: payload.submittedAt || null,
    },
  };
  const result = await fetch(`${CENTER_VISION_API}/v1/public/inquiries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(inquiry),
    signal: AbortSignal.timeout(15000),
  });
  if (!result.ok) throw new Error(`center_vision_${result.status}`);
  return result.json().catch(() => ({}));
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  response.setHeader('Cache-Control', 'no-store');
  if (Number(request.headers?.['content-length'] || 0) > 24_000) {
    return response.status(413).json({ ok: false, error: 'request_too_large' });
  }
  const prepared = prepareSupportForm(request.body);
  if (!prepared) {
    return response.status(400).json({ ok: false, error: 'invalid_support_request' });
  }
  const body = new URLSearchParams(prepared.formspree).toString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const upstream = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        Accept: 'application/json',
        'User-Agent': 'Libya-Hoops-Academy-Order-Service/3.0',
      },
      body,
      signal: controller.signal,
    });
    if (!upstream.ok) return response.status(502).json({ ok: false, error: 'formspree_rejected' });
    let centerVision = 'synced';
    try {
      await syncCenterVision(prepared.centerVision);
    } catch {
      centerVision = 'pending';
    }
    return response.status(200).json({ ok: true, provider: 'formspree', centerVision });
  } catch {
    return response.status(502).json({ ok: false, error: 'formspree_delivery_failed' });
  } finally {
    clearTimeout(timeout);
  }
}
