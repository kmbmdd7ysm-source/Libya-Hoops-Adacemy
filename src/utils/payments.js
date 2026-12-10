import { useEffect, useState } from 'react';

const electronic = new Set(['libyan_card', 'international_card', 'digital_wallet']);

export function isPaymentsConfigured(methods = []) {
  return methods.some(method => electronic.has(method));
}

export function usePaymentMethods() {
  const [methods, setMethods] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/commerce-settings?view=payment-methods', {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
    }).then(async response => {
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted && Array.isArray(data.methods)) setMethods(data.methods);
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  return methods;
}

export async function createCheckoutSession(payload, methods = []) {
  if (!isPaymentsConfigured(methods)) {
    throw Object.assign(new Error('Online payments unavailable'), { code: 'not_configured' });
  }
  const response = await fetch('/api/storefront?action=payment', {
    method: 'POST', credentials: 'same-origin', redirect: 'error',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const data = response.ok ? await response.json() : null;
  if (data?.ok !== true || !data.url) throw Object.assign(new Error('Checkout unavailable'), { code: 'session_failed' });
  return { url: data.url };
}
