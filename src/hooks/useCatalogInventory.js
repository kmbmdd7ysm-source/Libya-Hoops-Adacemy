import { publicInventory, rememberEditions } from '../utils/publicInventory';
import { publicReadRecovery } from '../utils/retryAfter';
import { useSyncExternalStore } from 'react';
import { canonicalVariantSku } from '../utils/variantSku';

let snapshot = null;
// Keep the enumerable SKU -> quantity contract intact. Prices and lifetimes
// belong to exactly one validated response and expire with it.
const details = new WeakMap();
const STALE = Object.freeze({});
const POLL_MS = 120_000;
const MAX_AGE_MS = POLL_MS + 15_000;
let expiry;
let interval;
let request;
let recovery;
let offline;
const listeners = new Set();

export function inventoryState(stock) {
  if (stock == null) return 'unknown';
  const record = details.get(stock);
  const now = Date.now();
  if (stock === STALE || (record && (now < record.received || now >= record.expires)))
    return 'stale';
  return 'fresh';
}

export function inventoryPrice(variant, stock) {
  return inventoryState(stock) === 'fresh'
    ? (details.get(stock)?.prices.get(canonicalVariantSku(variant?.sku)) ?? null)
    : null;
}

function expire() {
  clearTimeout(expiry);
  if (snapshot === null || snapshot === STALE) return;
  const remaining = details.get(snapshot)?.expires - Date.now();
  if (remaining > 0 && remaining <= MAX_AGE_MS) {
    expiry = setTimeout(expire, remaining);
    return;
  }
  snapshot = STALE;
  listeners.forEach((notify) => notify());
}

async function refresh(isRetry = false) {
  if (offline || document.visibilityState === 'hidden' || !recovery.ready()) return;
  request?.abort();
  const controller = new AbortController();
  request = controller;
  notifyPending();
  const timer = setTimeout(() => controller.abort(), 15000);
  controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  try {
    const response = await fetch('/api/center-vision-inventory', {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: controller.signal,
      redirect: 'error',
    });
    // A rejected central inventory must not enable catalog quantities on a cold start.
    if (controller.signal.aborted) return;
    if (!response.ok && response.status !== 502) {
      recovery.defer(response, isRetry);
      return;
    }
    const raw = await response.json();
    if (controller.signal.aborted) return;
    const data = response.ok ? publicInventory(raw) : null;
    if (data) {
      clearTimeout(expiry);
      if (data.authority === 'center-vision') {
        snapshot = Object.freeze(
          Object.fromEntries(data.variants.map((row) => [row.sku, row.available])),
        );
        rememberEditions(snapshot, data);
        const received = Date.now();
        details.set(snapshot, {
          received,
          expires: received + MAX_AGE_MS,
          prices: new Map(data.variants.map((row) => [row.sku, row.price])),
        });
        expire();
      } else snapshot = null;
    } else if (
      snapshot === null &&
      (raw?.authority === 'center-vision' || raw?.error === 'invalid_inventory_response')
    ) {
      snapshot = STALE;
    } else return;
    listeners.forEach((notify) => notify());
  } catch {
    // A temporary outage keeps the most recent inventory for this visit.
  } finally {
    clearTimeout(timer);
    if (request === controller) {
      request = null;
      notifyPending();
    }
  }
}

function onVisible() {
  expire();
  void refresh();
}
function onOnline() {
  offline = false;
  void refresh();
}
function onOffline() {
  offline = true;
  request?.abort();
  request = null;
  notifyPending();
}

// Only the product view needs request progress. Don't invalidate inventory
// snapshots or start another poll just to display that status.
const pendingListeners = new Set();
const notifyPending = () => pendingListeners.forEach((notify) => notify());
const pending = () => !listeners.size || Boolean(request);
function watchPending(notify) {
  pendingListeners.add(notify);
  return () => pendingListeners.delete(notify);
}
export function useInventoryPending() {
  return useSyncExternalStore(watchPending, pending, () => true);
}

function subscribe(notify) {
  listeners.add(notify);
  if (listeners.size === 1) {
    expire();
    offline = navigator.onLine === false;
    recovery = publicReadRecovery(() => refresh(true));
    void refresh();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    interval = setInterval(() => {
      if (!request || request.signal.aborted) void refresh();
    }, POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearInterval(interval);
      clearTimeout(expiry);
      recovery.stop();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      request?.abort();
      request = null;
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
}

const getSnapshot = () => (inventoryState(snapshot) === 'stale' ? STALE : snapshot);
const skip = () => () => {};
export function useCatalogInventory(enabled = true) {
  const stock = useSyncExternalStore(enabled ? subscribe : skip, getSnapshot, () => null);
  return enabled ? stock : null;
}

export function stockOf(variant, authoritativeStock) {
  if (authoritativeStock == null) return Number(variant.stock) || 0;
  if (inventoryState(authoritativeStock) === 'stale') return 0;
  if (!Object.hasOwn(authoritativeStock, variant.sku)) return 0;
  return authoritativeStock[variant.sku] ?? 0;
}
