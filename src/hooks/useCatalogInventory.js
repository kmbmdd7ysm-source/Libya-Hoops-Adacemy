import { publicInventory } from '../utils/publicInventory';
import { useSyncExternalStore } from 'react';

let snapshot = null;
let interval;
let request;
const listeners = new Set();

async function refresh() {
  if (document.visibilityState === 'hidden') return;
  request?.abort();
  const controller = new AbortController();
  request = controller;
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('/api/center-vision-inventory', {
      cache: 'no-store',
      signal: controller.signal,
      redirect: 'error',
    });
    // A rejected central inventory must not enable catalog quantities on a cold start.
    if (!response.ok && response.status !== 502) return;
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

function subscribe(notify) {
  listeners.add(notify);
  if (listeners.size === 1) {
    void refresh();
    window.addEventListener('online', refresh);
    interval = setInterval(refresh, 120_000);
    document.addEventListener('visibilitychange', refresh);
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearInterval(interval);
      window.removeEventListener('online', refresh);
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
