import { mergeCartSnapshots } from './sync/protocol';
import { readScoped, writeScoped } from './sync/storage';
import { rememberGuestTransfer } from './sync/customerEdits';
import { STORAGE_KEYS } from '../config';

const duration = 30 * 60 * 1000;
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
export function readCheckoutDraft(userId) {
  const saved = read(draftKey(userId));
  if (saved && saved.expires > Date.now()) return saved.form;
  write(draftKey(userId), null);
  return null;
}
export function saveCheckoutDraft(userId, form) {
  write(draftKey(userId), { form, expires: Date.now() + duration });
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
  return entry?.expires > Date.now() && Array.isArray(entry.cart) ? entry.cart : [];
}
export function finishGuestCart(userId) {
  write('lha-cart-handoff:' + userId, null);
}

export function readCheckoutCart(userId) {
  const saved = readScoped(STORAGE_KEYS.cart, userId, []);
  const existing = Array.isArray(saved) ? saved : [];
  if (!userId || !(read(handoff) > Date.now())) return existing;
  const guest = readScoped(STORAGE_KEYS.cart, null, []);
  if (!Array.isArray(guest)) return existing;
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
async function updateAttempt(key, update) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('lha-checkout', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('attempts');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('attempts', 'readwrite');
      const store = tx.objectStore('attempts');
      const get = store.get(key);
      let result;
      get.onsuccess = () => {
        const change = update(get.result);
        result = change.result;
        if (change.record) store.put(change.record, key);
      };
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

export async function checkoutAttempt(request, userId, prior, previousRequest = undefined) {
  const signature = await digest(request);
  const key = 'lha-checkout-attempt:' + (userId || 'guest');
  const last = prior || read(key);
  const matches =
    last &&
    (last.signature === signature ||
      (previousRequest && last.signature === (await digest(previousRequest))));
  const candidate = matches ? last.id : crypto.randomUUID();
  let id;
  try {
    id = await updateAttempt(key + ':' + signature, (record) => {
      if (matches && candidate === record?.completed) return { result: candidate };
      if (record?.active) return { result: record.active };
      return { result: candidate, record: { active: candidate, completed: record?.completed } };
    });
  } catch {
    id = candidate; // Isolated browsers can still retry within this tab.
  }
  const attempt = { signature, id };
  write(key, attempt);
  return attempt;
}

export async function completeCheckoutAttempt(userId, attempt) {
  const key = 'lha-checkout-attempt:' + (userId || 'guest');
  let first;
  try {
    first = await updateAttempt(key + ':' + attempt.signature, (record) => {
      if (record && record.active !== attempt.id) return { result: false };
      return { result: true, record: { completed: attempt.id } };
    });
  } catch {
    first = true;
  }
  if (read(key)?.id === attempt.id) write(key, null);
  return first;
}
