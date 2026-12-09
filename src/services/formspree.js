export const FORMSPREE_ENDPOINT =
  import.meta.env.VITE_FORM_ENDPOINT?.trim() || 'https://formspree.io/f/mqerbqvd';

const stringifyValue = (value) => {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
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
    try { return await operation(); }
    catch (error) {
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
  if (!response.ok) throw new Error(`${path}:${response.status}:${text.slice(0, 300)}`);
  let result = {};
  try { result = text ? JSON.parse(text) : {}; } catch { result = {}; }
  if ((path === '/api/order-notification' ? result?.ok === false : result?.ok !== true)) throw new Error(`${path}:provider_rejected`);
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

async function postDirect(body) {
  const form = new URLSearchParams();
  Object.entries(body).forEach(([key, value]) => form.set(key, value));
  const response = await fetch(FORMSPREE_ENDPOINT, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    },
    body: form.toString(),
    cache: 'no-store',
  });
  const detail = await response.text().catch(() => '');
  if (!response.ok) throw new Error(`formspree:${response.status}:${detail.slice(0, 300)}`);
  const receipt=JSON.parse(detail);
  if(receipt?.ok!==true && receipt?.success!==true) throw new Error('formspree:unconfirmed');
  return { ok: true, provider: 'formspree-direct' };
}

const QUEUE_KEY = 'lha-formspree-retry-v3';
const readQueue = () => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; } };
const writeQueue = (items) => localStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-25)));
const queuePayload = (body) => writeQueue([...readQueue(), { id: crypto.randomUUID?.() || String(Date.now()), body }]);

let pendingReplay;
export function retryPendingFormspree() {
  if(pendingReplay) return pendingReplay;
  pendingReplay=(async()=>{
    let sent=0;
    for(const item of readQueue()){
      try {
        await retry(()=>postJson('/api/formspree',item.body),2);
        writeQueue(readQueue().filter(queued=>queued.id!==item.id));sent++;
      } catch { /* Keep this message for the next connection. */ }
    }
    return {sent,remaining:readQueue().length};
  })().finally(()=>{pendingReplay=null;});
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
  try { return await retry(() => postJson('/api/formspree', body), 3); }
  catch { /* Try the alternate delivery route. */ }
  try { return await retry(() => postDirect(body), 2); }
  catch { /* Retain this request for the existing offline replay. */ }

  queuePayload(body);
  return {ok:false,queued:true};
}
