import { mergeCartSnapshots } from './sync/protocol';
import { readScoped, writeScoped } from './sync/storage';
import { rememberGuestTransfer } from './sync/customerEdits';
import { STORAGE_KEYS } from '../config';
import { canonicalVariantSku } from '../utils/variantSku';
import { readCartLines } from '../utils/cartLines';

const duration = 30 * 60 * 1000;
function isCurrent(expires) {
  const now = Date.now();
  return Number.isFinite(expires) && expires > now && expires <= now + duration;
}
function read(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
}
const draftKey = (userId) => 'lha-checkout-form:' + (userId || 'guest');
const draftFields = [
  'email',
  'firstName',
  'lastName',
  'country',
  'address',
  'apartment',
  'city',
  'state',
  'postal',
  'phone',
];
function checkoutForm(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const fields = draftFields.filter((key) => typeof value[key] === 'string');
  return fields.length ? Object.fromEntries(fields.map((key) => [key, value[key]])) : null;
}
export function readCheckoutDraft(userId) {
  const saved = read(draftKey(userId));
  const form = checkoutForm(saved?.form);
  if (form && isCurrent(saved.expires)) return form;
  write(draftKey(userId), null);
  return null;
}
export function saveCheckoutDraft(userId, form) {
  const fields = checkoutForm(form);
  write(draftKey(userId), fields ? { form: fields, expires: Date.now() + duration } : null);
}
export function clearCheckoutDraft(userId) {
  write(draftKey(userId), null);
}
const handoff = 'lha-checkout-sign-in';
export function prepareCheckoutSignIn() {
  write(handoff, Date.now() + duration);
}
export function pendingGuestCart(userId) {
  const entry = read('lha-cart-handoff:' + userId);
  return isCurrent(entry?.expires) ? readCartLines(entry.cart) : [];
}
export function finishGuestCart(userId) {
  write('lha-cart-handoff:' + userId, null);
}

export function readCheckoutCart(userId) {
  const saved = readScoped(STORAGE_KEYS.cart, userId, []);
  const existing = readCartLines(saved);
  if (!userId || !isCurrent(read(handoff))) return existing;
  const guest = readCartLines(readScoped(STORAGE_KEYS.cart, null, []));
  const merged = mergeCartSnapshots(guest, existing);
  if (
    writeScoped(STORAGE_KEYS.cart, userId, merged) &&
    rememberGuestTransfer(userId, existing, guest)
  ) {
    write(handoff, null);
    writeScoped(STORAGE_KEYS.cart, null, []);
    clearCheckoutDraft(null);
  }
  return merged;
}

// Each read/write transaction serializes tabs on this origin. The record contains
// only a request digest and random attempt IDs, never checkout form fields.
/** @param {string} key @param {Function} update @param {{intentKey?: string, priorId?: string, finishing?: boolean}} [options] */
async function updateAttempt(key, update, { intentKey, finishing = false, priorId } = {}) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('lha-checkout', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('attempts');
    // Another tab can hold the previous database version open indefinitely.
    // Fall back to the same tab's attempt and close any late connection.
    let abandoned = false;
    const unavailable = () => {
      abandoned = true;
      clearTimeout(timer);
      reject(new Error('checkout_storage_unavailable'));
    };
    const timer = setTimeout(unavailable, 4000);
    open.onblocked = open.onerror = unavailable;
    open.onsuccess = () => {
      clearTimeout(timer);
      if (abandoned) open.result.close();
      else resolve(open.result);
    };
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('attempts', 'readwrite');
      const store = tx.objectStore('attempts');
      let result;
      function updateRecord(recordKey, clearIndex = false) {
        const get = store.get(recordKey);
        get.onsuccess = () => {
          const change = update(get.result, recordKey);
          result = change.result;
          if (change.record) {
            store.put(change.record, recordKey);
            if (clearIndex) store.delete(intentKey);
          }
        };
      }
      function resolveRecord() {
        if (!intentKey) return updateRecord(key);
        const lookup = store.get(intentKey);
        lookup.onsuccess = () => {
          if (finishing) {
            return updateRecord(key, lookup.result === key);
          }
          // Both versions complete the same record, including an in-flight order
          // started by a tab that still uses the previous quote-based key.
          const recordKey = lookup.result || key;
          if (!lookup.result) store.put(recordKey, intentKey);
          updateRecord(recordKey);
        };
      }
      if (priorId && intentKey && !finishing) {
        const priorRecord = store.get(key);
        priorRecord.onsuccess = () => {
          // A late reply belongs to its original order even if another tab
          // already started an identical purchase.
          if (priorRecord.result?.completed === priorId) updateRecord(key);
          else resolveRecord();
        };
      } else resolveRecord();
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('checkout_storage_unavailable'));
    });
  } finally {
    db.close();
  }
}

async function digest(request) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(request)),
  );
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
}

export function cashOrderIdentity({ customer, shipping, items }) {
  const text = (value) => String(value ?? '').trim();
  const quantities = new Map();
  for (const item of items) {
    const sku = canonicalVariantSku(text(item.sku).toUpperCase());
    quantities.set(sku, (quantities.get(sku) || 0) + Number(item.quantity));
  }
  return {
    email: text(customer.email).toLowerCase(),
    name: text(customer.name),
    phone: text(customer.phone),
    delivery: [
      'firstName',
      'lastName',
      'line1',
      'apartment',
      'city',
      'state',
      'postal',
      'country',
    ].map((field) => text(shipping?.[field])),
    lines: Array.from(quantities).sort(([a], [b]) => a.localeCompare(b, 'en')),
  };
}

export async function checkoutAttempt(
  request,
  userId,
  prior,
  previousRequest = undefined,
  cashIntent = undefined,
) {
  const signature = await digest(request);
  const intent = cashIntent ? await digest(cashIntent) : undefined;
  const key = 'lha-checkout-attempt:' + (userId || 'guest');
  const last = prior || read(key);
  const matches =
    last &&
    (intent && last.intent
      ? last.intent === intent
      : last.signature === signature ||
        (previousRequest && last.signature === (await digest(previousRequest))));
  const candidate = matches ? last.id : crypto.randomUUID();
  const recordKey =
    key + ':' + (matches && intent && last.intent === intent ? last.signature : signature);
  let attempt;
  try {
    attempt = await updateAttempt(
      recordKey,
      (record, storedKey) => {
        const result = { signature: storedKey.slice(key.length + 1), id: candidate, intent };
        if (matches && candidate === record?.completed) return { result };
        if (record?.active) return { result: { ...result, id: record.active } };
        return { result, record: { active: candidate, completed: record?.completed } };
      },
      {
        intentKey: intent ? key + ':cod:' + intent : undefined,
        priorId: matches ? candidate : undefined,
      },
    );
  } catch {
    attempt = { signature: recordKey.slice(key.length + 1), id: candidate, intent };
  }
  write(key, attempt);
  return attempt;
}

export async function completeCheckoutAttempt(userId, attempt) {
  const key = 'lha-checkout-attempt:' + (userId || 'guest');
  let first;
  try {
    first = await updateAttempt(
      key + ':' + attempt.signature,
      (record) => {
        if (record && record.active !== attempt.id) return { result: false };
        return { result: true, record: { completed: attempt.id } };
      },
      { intentKey: attempt.intent ? key + ':cod:' + attempt.intent : undefined, finishing: true },
    );
  } catch {
    first = true;
  }
  if (read(key)?.id === attempt.id) write(key, null);
  return first;
}
