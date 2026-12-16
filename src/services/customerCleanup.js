import { STORAGE_KEYS } from '../config';
import {
  clearCheckoutDraft,
  finishGuestCart,
  releaseCheckoutClaim,
  hasPendingCashAttempt,
} from './checkoutSession';
import { discardCustomerEdits } from './sync/customerEdits';
import { discardPreferenceEdits } from './sync/commercePreferenceSync';
import { queueClear } from './sync/offlineQueue';
import { clearUserScope, safeRemove, scopeKey } from './sync/storage';

const preferences = ['lha-commerce-edit-preferredCountry', 'lha-commerce-edit-preferredCurrency'];
const privateLists = [
  STORAGE_KEYS.cart,
  STORAGE_KEYS.wishlist,
  STORAGE_KEYS.compare,
  STORAGE_KEYS.recentlyViewed,
  'lha-display-currency',
  'lha-checkout-country',
  'lha-commerce-preference-pending',
  'lha-purchased',
  ...preferences,
];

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
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) safeRemove(key);
    }
  } catch {
    // Blocked storage must never prevent invalidating the session in memory.
  }
}
