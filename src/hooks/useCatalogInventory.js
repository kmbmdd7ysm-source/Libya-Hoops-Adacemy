import { useSyncExternalStore } from 'react';
import { toConfirmedInventory } from '../utils/confirmedInventory';

let snapshot = null;
let confirmedSnapshot = null;
let confirmationTimer;
let interval;
let request;
const listeners = new Set();

const publish = () => listeners.forEach((notify) => notify());

function setConfirmation(value) {
  clearTimeout(confirmationTimer);
  confirmedSnapshot = value;
  if (value != null) {
    confirmationTimer = setTimeout(() => {
      confirmedSnapshot = null;
      publish();
    }, 180_000);
  }
}

async function refresh() {
  if (request || document.visibilityState === 'hidden') return;
  const controller = new AbortController();
  request = controller;
  try {
    const response = await fetch('/api/center-vision-inventory', {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Inventory could not be confirmed');
    const data = await response.json();
    if (controller.signal.aborted) return;
    if (data.authority !== 'center-vision') {
      snapshot = null;
    } else {
      if (!Array.isArray(data.variants)) throw new Error('Inventory response is incomplete');
      snapshot = Object.fromEntries(
        data.variants
          .filter((v) => typeof v?.sku === 'string' && Number.isFinite(v.available))
          .map((v) => [v.sku, Math.max(0, Math.trunc(v.available))]),
      );
    }
    setConfirmation(toConfirmedInventory(data));
    publish();
  } catch {
    // Preserve the existing catalog/cart snapshot, but never use it as a current stock claim.
    if (!controller.signal.aborted && confirmedSnapshot != null) {
      setConfirmation(null);
      publish();
    }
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
      setConfirmation(null);
      request?.abort();
      request = null;
      document.removeEventListener('visibilitychange', refresh);
    }
  };
}

const getSnapshot = () => snapshot;
const getConfirmedSnapshot = () => confirmedSnapshot;
const skip = () => () => {};
const emptySnapshot = () => null;

export function useCatalogInventory(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : skip, getSnapshot, emptySnapshot);
}

export function useConfirmedCatalogInventory(enabled = true) {
  return useSyncExternalStore(
    enabled ? subscribe : skip,
    enabled ? getConfirmedSnapshot : emptySnapshot,
    emptySnapshot,
  );
}

export const stockOf = (variant, authoritativeStock) =>
  authoritativeStock == null ? Number(variant.stock) || 0 : (authoritativeStock[variant.sku] ?? 0);
