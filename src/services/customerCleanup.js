import { STORAGE_KEYS } from '../config';
import { clearCheckoutDraft, finishGuestCart, releaseCheckoutClaim } from './checkoutCart';
import { hasPendingCashAttempt } from './cashJournal';
import { discardCustomerEdits } from './sync/customerEdits';
import { discardPreferenceEdits } from './sync/commercePreferenceSync';
import { queueClear } from './sync/offlineQueue';
import {
  clearUserScope,
  createTabId,
  safeRead,
  safeRemove,
  safeWrite,
  scopeKey,
} from './sync/storage';

const preferences = ['lha-commerce-edit-preferredCountry', 'lha-commerce-edit-preferredCurrency'];
const privateLists = [
  STORAGE_KEYS.cart,
  STORAGE_KEYS.wishlist,
  STORAGE_KEYS.compare,
  STORAGE_KEYS.recentlyViewed,
  'lha-display-currency',
  'lha-checkout-country',
  'lha-commerce-preference-pending',
  'lha-commerce-version-country',
  'lha-commerce-version-currency',
  'lha-purchased',
  ...preferences,
];

// A suspended document may miss both the broadcast and storage events. Give
// tabs sharing this origin an opaque lifetime token while the account exists.
// After deletion the shared marker carries no account ID or customer data.
// Missing/denied storage or an expired session alone never proves deletion.
const lifetime = 'lha-customer-lifetime:';
const unreadable = Symbol('lifetime storage unavailable');
const validLifetime = (token) => typeof token === 'string' && /^[A-Za-z0-9-]{16,80}$/.test(token);
const revoked = (token) => 'lha-revoked-lifetime:' + token;
export function rememberCustomerLifetime(uid) {
  const key = lifetime + uid;
  try {
    const stored = safeRead(key, null, unreadable, null);
    // A failed read does not mean that another tab never obtained a token.
    // Overwriting it would strand that tab after a subsequent deletion.
    if (stored === unreadable) return;
    const existing = validLifetime(stored);
    const token = existing ? stored : createTabId();
    if (existing || safeWrite(key, token)) sessionStorage.setItem(key, token);
  } catch {
    // In-memory lifecycle events still work with session storage blocked.
  }
}

export function revokedCustomers() {
  const ids = [];
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (!key.startsWith(lifetime)) continue;
      try {
        const token = sessionStorage.getItem(key);
        if (validLifetime(token) && safeRead(revoked(token), false) === true)
          ids.push(key.slice(lifetime.length));
      } catch {
        // One unreadable account must not block cleanup for another.
      }
    }
  } catch {
    // Retry when storage becomes available on resume.
  }
  return ids;
}

function revokeLifetime(uid) {
  const key = lifetime + uid;
  const token = safeRead(key, null, unreadable, null);
  // Preserve the shared key until a retry can read it and publish revocation.
  if (token !== unreadable && (!validLifetime(token) || safeWrite(revoked(token), true)))
    safeRemove(key);
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Repeated cleanup for the same confirmed deletion is harmless.
  }
}

// Terminating a session must not discard unsynced changes. Only a confirmed
// account deletion retires its offline journal. Never erase payment attempts,
// hosted return records or IndexedDB checkout identities with profile data.
export function clearCustomerStorage(uid, deleted) {
  if (typeof uid !== 'string' || !uid || uid === 'guest') return;
  if (deleted || !hasPendingCashAttempt(uid)) clearCheckoutDraft(uid);
  if (!deleted) return;
  finishGuestCart(uid);
  releaseCheckoutClaim(uid);
  discardCustomerEdits(uid);
  discardPreferenceEdits(uid);
  clearUserScope(privateLists, uid);
  queueClear(uid);
  safeRemove('lha-addresses-v2:' + uid);
  for (const field of preferences) safeRemove(scopeKey(field, uid) + ':saved');
  try {
    const prefix = 'lha-customer-edit-v1:' + encodeURIComponent(uid) + ':';
    const suffix = scopeKey('', uid);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (
        key?.startsWith(prefix) ||
        ((key?.startsWith('lha.catalog.') || key?.startsWith('lha.training-plan.')) &&
          key.endsWith(suffix))
      )
        safeRemove(key);
    }
  } catch {
    // Blocked storage must never prevent invalidating the session in memory.
  }
  revokeLifetime(uid);
}
