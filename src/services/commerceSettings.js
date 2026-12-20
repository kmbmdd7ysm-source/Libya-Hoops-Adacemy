// Keep lifetimes on the response identity. A click handler can still hold
// the previous snapshot while React is rendering its replacement.
const lifetimes = new WeakMap();
export const commerceRefreshMs = 120_000;
export function trackCommerceSetting(value, lifetime) {
  lifetimes.set(value, { received: Date.now(), lifetime });
}
export function currentCommerceSetting(value) {
  const record = lifetimes.get(value);
  if (!record) return true;
  const age = Date.now() - record.received;
  return age >= 0 && age < record.lifetime;
}

export function validateUsdToLydRate(value) {
  if (
    typeof value !== 'number' &&
    !(typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()))
  ) {
    throw new Error('invalid_exchange_rate');
  }
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('invalid_exchange_rate');
  return rate;
}

export async function fetchUsdToLydRate(signal = undefined, onUnavailable) {
  const response = await fetch('/api/commerce-settings', {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal: signal ?? AbortSignal.timeout(8000),
    redirect: 'error',
  });
  if (!response.ok) {
    onUnavailable?.(response);
    throw new Error('commerce_settings_unavailable');
  }
  const data = await response.json();
  if (data?.ok !== true) throw new Error('commerce_settings_unavailable');
  return validateUsdToLydRate(data.usdToLydRate);
}
