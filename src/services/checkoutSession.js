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
export function finishGuestCart(userId) { write('lha-cart-handoff:' + userId, null); }

export function readCheckoutCart(userId) {
  const saved = readScoped(STORAGE_KEYS.cart,userId,[]);
  const existing = Array.isArray(saved) ? saved : [];
  if (!userId || !(read(handoff) > Date.now())) return existing;
  const guest = readScoped(STORAGE_KEYS.cart, null, []);
  if (!Array.isArray(guest)) return existing;
  const merged = mergeCartSnapshots(guest, existing);
  if (writeScoped(STORAGE_KEYS.cart, userId, merged) && rememberGuestTransfer(userId, existing, guest)) {
    write(handoff, null);
    writeScoped(STORAGE_KEYS.cart, null, []);
    clearCheckoutDraft(null);
  }
  return merged;
}

export async function checkoutAttempt(request, userId, prior) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(request)),
  );
  const signature = Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join(
    '',
  );
  const key = 'lha-checkout-attempt:' + (userId || 'guest');
  const last = prior || read(key);
  const attempt = last?.signature === signature ? last : { signature, id: crypto.randomUUID() };
  write(key, attempt);
  return attempt;
}
export function clearCheckoutAttempt(userId) {
  write('lha-checkout-attempt:' + (userId || 'guest'), null);
}
