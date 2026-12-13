import { useCommerceSetting } from '../hooks/useCommerceSetting';

const electronic = new Set(['libyan_card', 'international_card', 'digital_wallet']);

export function isPaymentsConfigured(methods = []) {
  return Array.isArray(methods) && methods.some((method) => electronic.has(method));
}

const noMethods = Object.freeze([]);
const parseMethods = (data) => (Array.isArray(data?.methods) ? data.methods : noMethods);
export function usePaymentMethods() {
  return useCommerceSetting('payment-methods', parseMethods, noMethods);
}

export async function createCheckoutSession(payload, methods = []) {
  if (!isPaymentsConfigured(methods)) {
    throw Object.assign(new Error('Online payments unavailable'), { code: 'not_configured' });
  }
  const response = await fetch('/api/storefront?action=payment', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const data = response.ok ? await response.json() : null;
  if (data?.ok !== true || typeof data.url !== 'string')
    throw Object.assign(new Error('Checkout unavailable'), { code: 'session_failed' });
  let destination;
  try {
    destination = new URL(data.url);
  } catch {
    /* The gateway must return an absolute URL. */
  }
  if (destination?.protocol !== 'https:' || destination.username || destination.password)
    throw Object.assign(new Error('Checkout unavailable'), { code: 'session_failed' });
  return { url: data.url };
}
