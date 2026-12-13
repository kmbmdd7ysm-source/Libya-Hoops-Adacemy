import { contactAttempt, finishContactAttempt, queuedContactAttempt } from './contactAttempt';
import { retryAfterMs } from '../utils/retryAfter';

const stringifyValue = (value) => {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  return JSON.stringify(value, null, 2);
};

const normalizePayload = (payload, subject) => {
  const customerEmail = payload?.customerEmail || payload?.email || '';
  const normalized = {
    _subject: subject,
    _template: 'table',
    form_type: payload?.formType || 'website',
    name: payload?.customerName || payload?.name || 'LHA customer',
    email: customerEmail,
    _replyto: customerEmail,
  };
  Object.entries(payload || {}).forEach(([key, value]) => {
    if (!['items', 'shippingAddress'].includes(key)) normalized[key] = stringifyValue(value);
  });
  return normalized;
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function retry(operation, attempts = 3) {
  let lastError;
  for (let index = 0; index < attempts; index += 1) {
    try {
      return await operation();
    } catch (error) {
      if (error.retryable === false) throw error;
      lastError = error;
      if (index < attempts - 1) await wait(350 * 2 ** index + Math.floor(Math.random() * 150));
    }
  }
  throw lastError;
}

async function postJson(path, body) {
  const isOrder = path === '/api/order-notification';
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(isOrder ? { 'x-lha-order-retry': 'client' } : {}),
    },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(isOrder ? 55000 : 18000),
  });
  const text = await response.text().catch(() => '');
  if (!response.ok) {
    const delay = response.headers?.get('retry-after');
    const busy = isOrder && (response.status === 429 || (response.status === 503 && delay));
    throw Object.assign(new Error(`${path}:${response.status}`), {
      retryable: !busy && (response.status >= 500 || response.status === 408),
      ...(busy ? { retryAfterMs: retryAfterMs(delay) ?? 60000 } : {}),
    });
  }
  let result = {};
  try {
    result = text ? JSON.parse(text) : {};
  } catch {
    result = {};
  }
  if (isOrder ? result?.ok === false : result?.ok !== true)
    throw new Error(`${path}:provider_rejected`);
  return result;
}

function requirePersistedOrderReceipt(result) {
  const orderNumber = typeof result?.orderNumber === 'string' ? result.orderNumber.trim() : '';
  if (
    result?.ok !== true ||
    result.provider !== 'center-vision' ||
    result.centerVision !== 'synced' ||
    !/^LH-ORD-\d{7,}$/.test(orderNumber) ||
    result.centerVisionOrderPublicId !== orderNumber
  ) {
    throw new Error('order_persistence_not_confirmed');
  }
  return { ...result, orderNumber };
}

const QUEUE_KEY = 'lha-formspree-retry-v3';
const readQueue = () => {
  try {
    const items = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    return Array.isArray(items)
      ? items.filter((item) => item?.id && item.body && typeof item.body === 'object')
      : [];
  } catch {
    return [];
  }
};
const writeQueue = (items) => {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch {
    /* Retain existing data when storage is unavailable. */
  }
};

function requireInquiryReceipt(result) {
  if (
    result?.provider !== 'center-vision' ||
    result.centerVision !== 'synced' ||
    typeof result.inquiryPublicId !== 'string' ||
    !/^INQ-\d{7,}$/.test(result.inquiryPublicId)
  ) {
    throw new Error('inquiry_persistence_not_confirmed');
  }
  return result;
}

let pendingReplay;
async function replayInquiryQueue() {
  let sent = 0;
  for (const item of readQueue()) {
    const { body } = item;
    // A checkout retry needs a confirmed order, never an inquiry receipt.
    if (body.form_type === 'order' || body.formType === 'order' || body.syncPayload != null)
      continue;
    try {
      const attemptId = body.source === 'newsletter' ? undefined : await queuedContactAttempt(item);
      const result = requireInquiryReceipt(
        await postJson('/api/formspree', { ...body, attemptId }),
      );
      if (attemptId && result.attemptId !== attemptId) continue;
      writeQueue(readQueue().filter((queued) => queued.id !== item.id));
      sent++;
    } catch {
      /* An unconfirmed message remains available for another attempt. */
    }
  }
  return { sent, remaining: readQueue().length };
}
export function retryPendingFormspree() {
  if (pendingReplay) return pendingReplay;
  if (!readQueue().length) return Promise.resolve({ sent: 0, remaining: 0 });
  // A second tab rereads the queue after the first tab has recorded its receipts.
  const locks = globalThis.navigator?.locks;
  const work = locks?.request
    ? locks.request('lha-inquiry-replay', replayInquiryQueue)
    : replayInquiryQueue();
  pendingReplay = work.finally(() => {
    pendingReplay = undefined;
  });
  return pendingReplay;
}
export async function sendFormspree(payload, subject = 'Libya Hoops Academy website message') {
  const body = normalizePayload(payload, subject);

  const isOrder = body.form_type === 'order';

  // Orders must complete through the authoritative server route. Do not
  // fall back to notification-only delivery or consider a generic 2xx proof
  // of persistence. Retrying reuses the original order idempotency key.
  if (isOrder) {
    return retry(async () => {
      const result = await postJson('/api/order-notification', body);
      return requirePersistedOrderReceipt(result);
    }, 3);
  }
  // Do not resend an ambiguous non-idempotent submission or store fresh personal data in the browser.
  return requireInquiryReceipt(await postJson('/api/formspree', body));
}

export async function sendContactInquiry(payload, subject) {
  const body = normalizePayload(payload, subject);
  const attemptId = await contactAttempt(body);
  if (!attemptId) return requireInquiryReceipt(await postJson('/api/formspree', body));
  const result = requireInquiryReceipt(await postJson('/api/formspree', { ...body, attemptId }));
  if (result.attemptId !== attemptId) throw new Error('inquiry_attempt_unconfirmed');
  finishContactAttempt(attemptId);
  return result;
}
