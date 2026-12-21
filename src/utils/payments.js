import { isSupportedCountryCode } from '../data/countries';
import { currentCommerceSetting } from '../services/commerceSettings';
import { useCommerceSetting } from '../hooks/useCommerceSetting';

const electronic = new Set(['libyan_card', 'international_card', 'digital_wallet']);

export function isPaymentsConfigured(methods = []) {
  return Array.isArray(methods) && methods.some((method) => electronic.has(method));
}

// Only advertise methods supported for the actual order country and currency.
export function hostedPaymentMethod(methods, country, currency) {
  if (
    !isPaymentsConfigured(methods) ||
    !isSupportedCountryCode(country) ||
    country !== country.toUpperCase() ||
    currency !== 'USD'
  )
    return null;
  if (country === 'LY' && methods.includes('libyan_card')) return 'libyan_card';
  if (methods.includes('international_card')) return 'international_card';
  return methods.includes('digital_wallet') ? 'digital_wallet' : null;
}

export function bankTransferEnabled(settings, country) {
  return (
    country === 'LY' &&
    currentCommerceSetting(settings) &&
    Array.isArray(settings?.methods) &&
    settings.methods.includes('bank_transfer')
  );
}

// The legacy cash method covers goods only. Training needs a separate
// capability from Center Vision and must never authorize a card session.
export function isTrainingCashConfigured(settings, countryCode) {
  return (
    countryCode === 'LY' &&
    currentCommerceSetting(settings) &&
    Array.isArray(settings?.methods) &&
    settings.methods.includes('cash_on_delivery') &&
    Array.isArray(settings.trainingCashCountries) &&
    settings.trainingCashCountries.includes('LY')
  );
}

const noSettings = Object.freeze({ methods: Object.freeze([]) });
const parseSettings = (data) => (Array.isArray(data?.methods) ? data : noSettings);
export function usePaymentSettings(onPending, enabled = true) {
  return useCommerceSetting(
    'payment-methods',
    parseSettings,
    noSettings,
    enabled,
    180_000,
    onPending,
  );
}
export function usePaymentMethods() {
  return usePaymentSettings().methods;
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
  return { url: data.url, ...(data.sessionId ? { sessionId: data.sessionId } : {}) };
}
