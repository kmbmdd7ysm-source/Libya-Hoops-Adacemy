import { useSyncExternalStore } from 'react';

let snapshot = null;
let interval;
let request;
const listeners = new Set();

async function refresh() {
  if (request || document.visibilityState === 'hidden') return;
  const controller = new AbortController();
  request = controller;
  try {
    const response = await fetch('/api/center-vision-inventory', {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) return;
    const data = await response.json();
    if (controller.signal.aborted) return;
    if (data.authority !== 'center-vision') {
      snapshot = null;
    } else {
      if (!Array.isArray(data.variants)) return;
      snapshot = Object.fromEntries(
        data.variants
          .filter((v) => typeof v.sku === 'string' && Number.isFinite(v.available))
          .map((v) => [v.sku, Math.max(0, Math.trunc(v.available))]),
      );
    }
    listeners.forEach((notify) => notify());
  } catch {
    // A temporary outage keeps the most recent inventory for this visit.
  } finally {
    if (request === controller) request = null;
  }
}

function subscribe(notify) {
  listeners.add(notify);
  if (listeners.size === 1) {
    void refresh();
    interval = setInterval(refresh, 120_000);
    document.addEventListener('visibilitychange', refresh);
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearInterval(interval);
      request?.abort();
      request = null;
      document.removeEventListener('visibilitychange', refresh);
    }
  };
}

const getSnapshot = () => snapshot;
const skip = () => () => {};
export function useCatalogInventory(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : skip, getSnapshot, () => null);
}

export const stockOf = (variant, authoritativeStock) =>
  authoritativeStock == null ? Number(variant.stock) || 0 : (authoritativeStock[variant.sku] ?? 0);
