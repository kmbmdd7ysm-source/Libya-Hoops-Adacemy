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
      lastError = error;
      if (index < attempts - 1) await wait(350 * 2 ** index);
    }
  }
  throw lastError;
}

async function postJson(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const text = await response.text().catch(() => '');
  if (!response.ok) {
    throw Object.assign(new Error(`${path}:${response.status}`), { httpStatus: response.status });
  }
  let result = {};
  try {
    result = text ? JSON.parse(text) : {};
  } catch {
    result = {};
  }
  if (result.ok === false) throw new Error(`${path}:provider_rejected`);
  return result;
}

function requirePersistedOrderReceipt(result) {
  const orderNumber = typeof result?.orderNumber === 'string' ? result.orderNumber.trim() : '';
  if (
    result?.ok !== true ||
    result.provider !== 'center-vision' ||
    result.centerVision !== 'synced' ||
    !orderNumber ||
    result.centerVisionOrderPublicId !== orderNumber
  ) {
    throw new Error('order_persistence_not_confirmed');
  }
  return { ...result, orderNumber };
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
  // Support is sent once through the site's API. No direct-provider route,
  // persistent queue, or hidden resends: the visitor can choose to retry.
  const result = await postJson('/api/formspree', body);
  if (result?.ok !== true || result.provider !== 'formspree') {
    throw new Error('support_delivery_not_confirmed');
  }
  return result;
}
