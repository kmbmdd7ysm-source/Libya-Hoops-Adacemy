import { isOrderNumber } from '../../utils/eventRegistration.js';
const GUEST = 'guest';
export const safeRead = (key, fallback, unavailable = fallback, damaged = unavailable) => {
  let raw;
  try {
    raw = globalThis.localStorage?.getItem(key);
  } catch {
    return unavailable;
  }
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw) ?? fallback;
  } catch {
    return damaged;
  }
};
export const safeWrite = (key, value) => {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
export const safeRemove = (key) => {
  try {
    globalThis.localStorage?.removeItem(key);
    return true;
  } catch {
    return false;
  }
};
export const scopeKey = (base, userId) => `${base}:${userId ? `user:${userId}` : GUEST}`;
export function watchGuestLists(bases, receive) {
  const byKey = new Map(bases.map((base) => [scopeKey(base, null), base]));
  function onStorage(event) {
    if (event.storageArea && event.storageArea !== globalThis.localStorage) return;
    if (event.key === null) {
      for (const base of bases) receive(base);
    } else if (byKey.has(event.key)) {
      receive(byKey.get(event.key));
    }
  }
  globalThis.addEventListener?.('storage', onStorage);
  return () => globalThis.removeEventListener?.('storage', onStorage);
}
const guestBag = scopeKey('lha-cart', null);
// A nonempty guest bag carries the proof of its last unacknowledged debits
// in the SAME localStorage write as the quantities. Keep the historical
// array format. Never send this storage-only field to an account or UI.
export const readScoped = (base, userId, fallback, unavailable = fallback) => {
  const key = scopeKey(base, userId);
  const value = safeRead(key, fallback, unavailable);
  if (key === guestBag && value?.[0]?.guestDebits !== undefined) delete value[0].guestDebits;
  return value;
};
export function guestDebits() {
  const cart = safeRead(guestBag, [], null);
  if (!Array.isArray(cart)) return null;
  const ids = cart[0]?.guestDebits;
  if (ids === undefined) return [];
  return Array.isArray(ids) && ids.length <= 128 && ids.every(isOrderNumber) ? ids : null;
}
// A denied read must defer a guest write. A malformed saved list can be
// replaced on the next explicit edit, preserving the visible in-memory list.
export const readGuestList = (base) => safeRead(scopeKey(base, null), [], null, false);
export const writeScoped = (base, userId, value, debit = undefined) => {
  const key = scopeKey(base, userId);
  if (key === guestBag && Array.isArray(value) && value.length) {
    const previous = guestDebits();
    if (!previous) return false;
    if (previous.length || debit) {
      const acknowledged = readScoped('lha-purchased', null, [], null);
      if (!Array.isArray(acknowledged)) return false;
      const pending = previous.filter((id) => !acknowledged.includes(id));
      if (debit) pending.push(debit);
      if (pending.length > 128) return false;
      if (pending.length)
        return safeWrite(key, [{ ...value[0], guestDebits: pending }, ...value.slice(1)]);
    }
  }
  return safeWrite(key, value);
};
export const clearUserScope = (bases, userId) => {
  if (!userId) return;
  bases.forEach((base) => safeRemove(scopeKey(base, userId)));
};
export const createTabId = () =>
  globalThis.crypto?.randomUUID?.() || `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export function createChannel(name, onMessage) {
  const tabId = createTabId();
  const seen = new Set();
  let bc = null;
  const dispatch = (msg) => {
    if (!msg || msg.originTabId === tabId || seen.has(msg.messageId)) return;
    seen.add(msg.messageId);
    if (seen.size > 250) seen.delete(seen.values().next().value);
    onMessage?.(msg);
  };
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(name);
      bc.onmessage = (e) => dispatch(e.data);
    } catch {
      /* Cross-tab storage events remain available on supported browsers. */
    }
  }
  const storageListener = (e) => {
    if (e.key !== `__bc__:${name}` || !e.newValue) return;
    try {
      dispatch(JSON.parse(e.newValue));
    } catch {}
  };
  globalThis.addEventListener?.('storage', storageListener);
  return {
    tabId,
    post(type, payload, extra = {}) {
      const msg = {
        messageId: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`,
        originTabId: tabId,
        timestamp: Date.now(),
        type,
        payload,
        ...extra,
      };
      // dispatch already ignores our tab. Keep the bounded deduplication
      // window for incoming messages only, including long write-only sessions.
      try {
        bc?.postMessage(msg);
      } catch {
        /* Continue with the storage event. */
      }
      try {
        localStorage.setItem(`__bc__:${name}`, JSON.stringify(msg));
        localStorage.removeItem(`__bc__:${name}`);
      } catch {}
      return msg;
    },
    close() {
      bc?.close();
      globalThis.removeEventListener?.('storage', storageListener);
    },
  };
}
