import { retireInactiveOrder } from './checkoutSession';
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

async function postJson(path, body, attempt) {
  const isOrder = path === '/api/order-notification';
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(isOrder ? { 'x-lha-order-retry': 'client' } : {}),
    },
    body: JSON.stringify(body),
    credentials: isOrder ? 'same-origin' : 'omit',
    referrerPolicy: 'strict-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(isOrder ? 55000 : 18000),
  });
  const text = await response.text().catch(() => '');
  if (!response.ok) {
    if (isOrder && response.status === 409 && attempt?.accountScope) {
      // Nothing but an explicit acknowledgement for this submitted ID may
      // terminate a checkout. An ambiguous error must keep the original key.
      let receipt;
      try {
        receipt = JSON.parse(text);
      } catch {
        receipt = null;
      }
      if (
        receipt?.ok === false &&
        receipt.error === 'inactive_order' &&
        receipt.retryable === false &&
        receipt.retiredAttempt === attempt.idempotencyKey
      ) {
        await retireInactiveOrder(attempt.accountScope, attempt.idempotencyKey);
      }
    }
    const delay = response.headers?.get('retry-after');
    const busy = response.status === 429 || (response.status === 503 && delay);
    throw Object.assign(new Error(`${path}:${response.status}`), {
      retryable: !busy && (response.status >= 500 || response.status === 408),
      ...(busy ? { retryAfterMs: retryAfterMs(delay) ?? 60000 } : {}),
    });
  }
  // An accepted job or partial response may already contain an order number.
  // Only a final response can acknowledge the attempt or remove a queued row.
  if (response.status !== 200 && response.status !== 201)
    throw new Error(`${path}:receipt_incomplete`);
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
    // Keep unrecognized legacy rows intact when acknowledging a different message.
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
};
function acknowledgeQueuedInquiry(snapshot) {
  const current = readQueue();
  const remaining = current.filter((item) => JSON.stringify(item) !== snapshot);
  if (remaining.length === current.length) return;
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // A later retry uses the same key, including after a failed storage write.
  }
}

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
let replayPausedUntil = 0;
async function replayInquiryQueue() {
  let sent = 0;
  for (const item of readQueue()) {
    if (performance.now() < replayPausedUntil) break;
    const body = item?.body;
    if (!item?.id || !body || typeof body !== 'object' || Array.isArray(body)) continue;
    // Never replay historical opt-ins. An old queue entry cannot prove consent
    // is still current after an account change or an unsubscribe in another tab.
    // Leave it intact, just like checkout rows requiring their own authority.
    if (
      [body.source, body.form_type, body.formType, body.request_type, body.inquiryType].some(
        (value) =>
          typeof value === 'string' && /^newsletter(?:_subscription)?$/i.test(value.trim()),
      ) ||
      [body.form_type, body.formType].some(
        (value) => typeof value === 'string' && value.trim().toLowerCase() === 'order',
      ) ||
      body.syncPayload != null
    )
      continue;
    try {
      const attemptId = await queuedContactAttempt(item);
      // Another tab may have updated or withdrawn a row while we awaited its digest.
      const snapshot = JSON.stringify(item);
      if (!readQueue().some((current) => JSON.stringify(current) === snapshot)) continue;
      const result = requireInquiryReceipt(
        await postJson('/api/formspree', { ...body, attemptId }),
      );
      if (result.attemptId !== attemptId) continue;
      acknowledgeQueuedInquiry(snapshot);
      sent++;
    } catch (error) {
      if (error?.retryAfterMs) {
        replayPausedUntil = performance.now() + error.retryAfterMs;
        break;
      }
      // An unconfirmed message remains available for another attempt.
    }
  }
  return { sent, remaining: readQueue().length };
}

async function replayWithLock() {
  let started = false;
  try {
    const locks = globalThis.navigator?.locks;
    if (!locks?.request) return replayInquiryQueue();
    return await locks.request('lha-inquiry-replay', () => {
      started = true;
      return replayInquiryQueue();
    });
  } catch (error) {
    // Private mode may expose Web Locks yet deny acquisition. Never restart a callback.
    if (started) throw error;
    return replayInquiryQueue();
  }
}

export function retryPendingFormspree() {
  if (pendingReplay) return pendingReplay;
  if (!readQueue().length) return Promise.resolve({ sent: 0, remaining: 0 });
  pendingReplay = replayWithLock().finally(() => {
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
      const result = await postJson('/api/order-notification', body, payload.syncPayload);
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
