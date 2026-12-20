import { customerLists, sameCustomerList } from './customerSnapshot';
import { mutationId } from './protocol';
import { safeRead, safeRemove, safeWrite } from './storage';
import { queueRead, removeMutation } from './offlineQueue';

// One key per edit prevents two tabs from overwriting each other's offline work.
const prefix = (uid) => 'lha-customer-edit-v1:' + encodeURIComponent(uid) + ':';
const volatileEdits = new Map();
let sequence = 0;

export function discardCustomerEdits(uid) {
  for (const key of volatileEdits.keys())
    if (key.startsWith(prefix(uid))) volatileEdits.delete(key);
}

// Keep receipt and quantity together across lost responses and 409 retries.
export function rememberPurchase(uid, number, lines, cart) {
  const id = mutationId();
  return safeWrite(prefix(uid) + id, {
    id,
    createdAt: Date.now(),
    sequence: ++sequence,
    base: { cart },
    payload: { cart: [] },
    purchase: {
      number,
      lines: lines.map(({ key, quantity, cartGeneration }) => ({ key, quantity, cartGeneration })),
    },
  });
}

export function rememberClear(uid) {
  const id = mutationId();
  const edit = {
    id,
    createdAt: Date.now(),
    sequence: ++sequence,
    clear: true,
    base: {},
    payload: {},
  };
  const key = prefix(uid) + id;
  if (!safeWrite(key, edit)) volatileEdits.set(key, edit);
}

export function bindClear(uid, edit, state) {
  if (edit.bound) return;
  // Freeze the target set on first read. A new revision must not widen it.
  const before = (item) => !(Date.parse(item.updatedAt || item.viewedAt) > edit.createdAt);
  const wishlist = (state.wishlist ?? []).filter(before);
  const recentlyViewed = (state.recentlyViewed ?? []).filter(before);
  Object.assign(edit, {
    base: { wishlist, recentlyViewed },
    payload: { wishlist: [], recentlyViewed: [] },
    bound: true,
  });
  const key = prefix(uid) + edit.id;
  if (!safeWrite(key, edit)) volatileEdits.set(key, edit);
}

export function rememberCustomerEdit(uid, previous, next) {
  const fields = customerLists.filter(
    (field) => !sameCustomerList(field, previous[field], next[field]),
  );
  if (!fields.length) return false;
  const subset = (state) => Object.fromEntries(fields.map((field) => [field, state[field] || []]));
  const edit = {
    id: mutationId(),
    createdAt: Date.now(),
    sequence: ++sequence,
    // Earlier clients could commit an untagged product without a receipt.
    // Never treat those old journals as replay-safe quantity operations.
    legacyUnitDeltas: true,
    base: subset(previous),
    payload: subset(next),
  };
  const key = prefix(uid) + edit.id;
  if (!safeWrite(key, edit)) volatileEdits.set(key, edit);
  return true;
}

// A checkout login can outlive its tab. Keep a separate recoverable copy until
// the account revision has acknowledged the transfer, even if the bag cache changes.
export function rememberGuestTransfer(uid, existing, guest) {
  if (!guest.length) return true;
  const byKey = (item) => (item.type === 'training' ? 'training:' + item.id : item.key);
  const incoming = new Map();
  for (const item of guest) if (item?.id && item.key) incoming.set(byKey(item), item);
  const base = existing.filter((item) => {
    if (!item?.id) return false;
    const changed = incoming.get(byKey(item));
    return changed && !sameCustomerList('cart', [item], [changed]);
  });
  const id = mutationId();
  return safeWrite(prefix(uid) + id, {
    id,
    guestTransfer: true,
    createdAt: Date.now(),
    sequence: ++sequence,
    base: { cart: base },
    payload: { cart: [...incoming.values()] },
  });
}

// Lifecycle checkpoints only visit volatile keys. Never scan the whole origin
// or trigger a network write while the browser is suspending this document.
/** @param {Map<string, any>} [entries] */
export function persistVolatileEdits(uid, entries) {
  const start = prefix(uid);
  for (const [key, edit] of volatileEdits) {
    if (!key.startsWith(start)) continue;
    entries?.set(key, edit);
    // The browser may have unlocked storage while the API was still offline.
    // Reuse the original key and sequence so the edit can survive a reload.
    if (safeWrite(key, edit)) volatileEdits.delete(key);
  }
}

export function pendingCustomerEdits(uid) {
  const legacy = queueRead(uid).filter(
    (row) => row.type === 'state' && row.userId === uid && row.payload,
  );
  const entries = new Map();
  const start = prefix(uid);
  try {
    const storage = globalThis.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(start)) {
        const edit = safeRead(key, null);
        if (edit?.base && edit.payload && key === start + edit.id) entries.set(key, edit);
      }
    }
  } catch {
    /* Storage can be unavailable until the browser is unlocked. */
  }
  persistVolatileEdits(uid, entries);
  const edits = [...entries.values()].sort(
    (a, b) => a.createdAt - b.createdAt || a.sequence - b.sequence || a.id.localeCompare(b.id),
  );
  return { legacy, edits };
}

export function acknowledgeCustomerEdits(uid, batch) {
  for (const item of batch.legacy) removeMutation(uid, item.id);
  for (const item of batch.edits) {
    const key = prefix(uid) + item.id;
    safeRemove(key);
    volatileEdits.delete(key);
  }
}
