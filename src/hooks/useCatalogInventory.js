import { publicInventory } from '../utils/publicInventory';
import { publicReadRecovery } from '../utils/retryAfter';
import { useSyncExternalStore } from 'react';

let snapshot = null;
let interval;
let request;
let recovery;
let offline;
const listeners = new Set();

async function refresh(isRetry = false) {
  if (offline || document.visibilityState === 'hidden' || !recovery.ready()) return;
  request?.abort();
  const controller = new AbortController();
  request = controller;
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
      snapshot =
        data.authority === 'center-vision'
          ? Object.fromEntries(data.variants.map((row) => [row.sku, row.available]))
          : null;
    } else if (
      snapshot === null &&
      (raw?.authority === 'center-vision' || raw?.error === 'invalid_inventory_response')
    ) {
      snapshot = {};
    } else return;
    listeners.forEach((notify) => notify());
  } catch {
    // A temporary outage keeps the most recent inventory for this visit.
  } finally {
    clearTimeout(timer);
    if (request === controller) request = null;
  }
}

function onVisible() {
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
}

function subscribe(notify) {
  listeners.add(notify);
  if (listeners.size === 1) {
    offline = navigator.onLine === false;
    recovery = publicReadRecovery(() => refresh(true));
    void refresh();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    interval = setInterval(() => {
      if (!request || request.signal.aborted) void refresh();
    }, 120_000);
    document.addEventListener('visibilitychange', onVisible);
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearInterval(interval);
      recovery.stop();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      request?.abort();
      request = null;
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
}

const getSnapshot = () => snapshot;
const skip = () => () => {};
export function useCatalogInventory(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : skip, getSnapshot, () => null);
}

export function stockOf(variant, authoritativeStock) {
  if (authoritativeStock == null) return Number(variant.stock) || 0;
  if (!Object.hasOwn(authoritativeStock, variant.sku)) return 0;
  return authoritativeStock[variant.sku] ?? 0;
}
