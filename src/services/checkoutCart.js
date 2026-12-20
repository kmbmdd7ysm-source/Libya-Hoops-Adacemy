import { mergeCartSnapshots } from './sync/protocol';
import { readScoped, writeScoped } from './sync/storage';
import { rememberGuestTransfer } from './sync/customerEdits';
import { STORAGE_KEYS } from '../config';
import { readCartLines } from '../utils/cartLines';

// Kept synchronous for the initial guest/account handoff. Transaction journals
// stay in the checkout chunk and are never required to restore a cart.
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
    return true;
  } catch {
    return false;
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
let draftRevision = 0;
export function saveCheckoutDraft(userId, form) {
  const fields = checkoutForm(form);
  const revision = ++draftRevision;
  const saved = write(
    draftKey(userId),
    fields ? { form: fields, expires: Date.now() + duration, revision } : null,
  );
  return saved && fields ? revision : null;
}
export function currentCheckoutDraft(userId, revision) {
  return !!revision && read(draftKey(userId))?.revision === revision;
}
export function clearCheckoutDraft(userId, revision = undefined) {
  if (revision !== undefined && !currentCheckoutDraft(userId, revision)) return;
  write(draftKey(userId), null);
}
const handoff = 'lha-checkout-sign-in';
let pendingClaim;
export function prepareCheckoutSignIn() {
  pendingClaim = undefined;
  write(handoff, Date.now() + duration);
}
// A reset link can be opened in an unrelated browser. Only an explicit
// checkout handoff in this tab may move a guest draft to a verified owner.
// Keep existing account drafts and the original expiry, never transfer consent.
export function resumeRecoveredCheckout(user) {
  const expires = read(handoff);
  if (!isCurrent(expires)) return;
  const draft = read(draftKey(null));
  const form = checkoutForm(draft?.form);
  if (
    !user?.id ||
    !user.email_confirmed_at ||
    (form?.email && form.email.trim().toLowerCase() !== user.email.trim().toLowerCase())
  ) {
    write(handoff, null);
    return;
  }
  // Claim before navigation so a different login cannot inherit this transfer.
  if (!write(handoff, { expires, userId: user.id })) {
    write(handoff, null);
    return;
  }
  if (!form?.email || !isCurrent(draft.expires) || readCheckoutDraft(user.id)) return;
  if (
    !write(draftKey(user.id), {
      form: { ...form, email: user.email },
      expires: draft.expires,
      revision: ++draftRevision,
    })
  )
    write(handoff, null);
}
export function releaseCheckoutClaim(userId) {
  if (!userId) return;
  if (pendingClaim?.userId === userId) pendingClaim = undefined;
  if (read(handoff)?.userId === userId) write(handoff, null);
}
export function pendingGuestCart(userId) {
  const entry = read('lha-cart-handoff:' + userId);
  return isCurrent(entry?.expires) ? readCartLines(entry.cart) : [];
}
export function finishGuestCart(userId) {
  write('lha-cart-handoff:' + userId, null);
}

export function readCheckoutCart(userId) {
  const saved = readScoped(STORAGE_KEYS.cart, userId, [], null);
  const existing = readCartLines(saved);
  if (!userId) return existing;
  const transfer = pendingClaim ?? read(handoff);
  const expires = transfer?.expires ?? transfer;
  if (!isCurrent(expires)) return existing;
  // A failed edit write leaves the guest bag intact. Only the login that
  // claimed it may retry the transfer, even if the account changes in this tab.
  if (typeof transfer === 'number') {
    if (!write(handoff, { expires, userId })) {
      // A quota error can leave the unscoped login marker readable. Retire
      // that marker and let only the original login retry in this tab.
      pendingClaim = { expires, userId };
      write(handoff, null);
      return existing;
    }
  } else if (transfer.userId !== userId) return existing;
  const source = readScoped(STORAGE_KEYS.cart, null, [], null);
  // If storage is locked we cannot distinguish a missing item from a
  // customer deletion. Keep both snapshots and the scoped claim intact.
  if (!Array.isArray(saved) || !Array.isArray(source)) return existing;
  const guest = readCartLines(source);
  const merged = mergeCartSnapshots(guest, existing);
  if (
    // Persist the original comparison base before replacing the account cache.
    rememberGuestTransfer(userId, existing, guest) &&
    writeScoped(STORAGE_KEYS.cart, userId, merged)
  ) {
    pendingClaim = undefined;
    write(handoff, null);
    writeScoped(STORAGE_KEYS.cart, null, []);
    clearCheckoutDraft(null);
  }
  return merged;
}

export { read as readCheckoutValue, write as writeCheckoutValue };
