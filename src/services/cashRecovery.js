import {
  completeCheckoutAttempt,
  matchesCashAttempt,
  retireInactiveOrder,
} from './checkoutSession';
import { safeRead, safeWrite } from './sync/storage';
import { retryAfterMs } from '../utils/retryAfter';

import { readJournal, forgetCashAttempt, journalKey } from './cashJournal';
const pauseKey = (scope) => 'lha-cash-pause:' + scope;

// Same-tab writes do not generate a storage event. Notify other mounted
// flows only after the active sender has updated its durable journal.
const activeIds = new Set();
const listeners = new Set();

export function beginCashSubmission({ id, scope }) {
  if (activeIds.has(id)) return;
  activeIds.add(id);
  return () => {
    activeIds.delete(id);
    for (const notify of listeners) notify(scope);
  };
}

export function watchCashSubmission(scope, onUpdate) {
  const notify = (owner) => {
    if (owner === scope) onUpdate();
  };
  function storage(event) {
    if (
      event.key === journalKey(scope) &&
      event.newValue &&
      readJournal(scope).some((row) => row.number)
    )
      onUpdate();
  }
  listeners.add(notify);
  window.addEventListener('storage', storage);
  return () => {
    listeners.delete(notify);
    window.removeEventListener('storage', storage);
  };
}

const paused = new Map();
const active = (time, lifetime) =>
  Number.isSafeInteger(time) && time > Date.now() && time <= Date.now() + lifetime;

export function checkoutPaused(scope) {
  const until = safeRead(pauseKey(scope), null);
  if (active(until, 3600000) || active(paused.get(scope), 3600000)) return true;
  paused.delete(scope);
  return false;
}

export function checkoutFailure(scope, error) {
  if (Number.isFinite(error?.retryAfterMs) && error.retryAfterMs > 0) {
    const deadline = Date.now() + Math.min(3600000, Math.ceil(error.retryAfterMs));
    paused.set(scope, deadline);
    safeWrite(pauseKey(scope), deadline);
    return 'busy';
  }
  return error?.retryable === false ? 'rejected' : 'uncertain';
}

// Keep the ID active across the asynchronous cart write. The cart serializes
// and deduplicates by receipt number, so replay after a crash is safe.
export async function settleCashAttempt(attempt, lines, number, removePurchased) {
  if ((await removePurchased(lines, number)) === false) return null;
  const first = await completeCheckoutAttempt(attempt.scope, attempt);
  forgetCashAttempt(attempt);
  return first;
}

export async function recoverCashAttempt({ scope, form, locale, blocked, signal }) {
  if (
    checkoutPaused(scope) ||
    !form?.email ||
    !form.address ||
    !form.city ||
    (form.country && form.country.toUpperCase() !== 'LY')
  )
    return;
  const email = form.email.trim().toLowerCase();
  const customer = {
    email,
    name: [form.firstName, form.lastName].join(' ').trim(),
    phone: form.phone,
  };
  const { firstName, lastName, city, address, apartment, state, postal, phone } = form;
  const shipping = {
    firstName,
    lastName,
    city,
    address,
    line1: address,
    apartment,
    state,
    postal,
    phone,
    country: 'LY',
    locale,
  };
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(25000)]);
  for (const row of readJournal(scope)) {
    if (activeIds.has(row.attempt.id) || (!blocked && !row.number)) continue;
    const { attempt, lines } = row;
    if (!(await matchesCashAttempt(scope, attempt, { customer, shipping, items: lines }))) continue;
    if (deadline.aborted) return;
    const response = await fetch('/api/order-notification?action=recover', {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      signal: deadline,
      body: JSON.stringify({
        paymentMethod: 'Cash on Delivery',
        customerName: customer.name,
        customerPhone: phone,
        canonicalSubtotal: row.subtotal,
        canonicalShippingTotal: row.shipping,
        syncPayload: {
          accountScope: scope,
          email,
          idempotencyKey: attempt.id,
          currency: 'USD',
          paymentMethod: 'cash_on_delivery',
          shipping,
          items: lines.map((line) => {
            const central = { ...line };
            delete central.cartGeneration;
            return central;
          }),
        },
      }),
    });
    if (deadline.aborted) return;
    if ([429, 503].includes(response.status)) {
      const delay = retryAfterMs(response.headers.get('Retry-After'));
      checkoutFailure(scope, { retryAfterMs: delay ?? 60000 });
      return;
    }
    // A later cart that never reached Center cannot rule out an older
    // purchase for the same owner. Check each distinct attempt at most once.
    if (response.status === 404) continue;
    if (![200, 409].includes(response.status)) return;
    const receipt = await response.json();
    if (deadline.aborted) return;
    if (response.status === 409) {
      if (
        receipt?.ok === false &&
        receipt.retryable === false &&
        receipt.error === 'inactive_order' &&
        receipt.retiredAttempt === attempt.id
      ) {
        await retireInactiveOrder(scope, attempt.id, attempt);
        continue;
      }
      return;
    }
    if (
      receipt?.ok !== true ||
      receipt.provider !== 'center-vision' ||
      receipt.centerVision !== 'synced' ||
      receipt.duplicate !== true ||
      typeof receipt.orderNumber !== 'string' ||
      !/^LH-ORD-\d{7,}$/.test(receipt.orderNumber) ||
      receipt.centerVisionOrderPublicId !== receipt.orderNumber ||
      (row.number && row.number !== receipt.orderNumber)
    )
      return;
    return { attempt, lines, number: receipt.orderNumber };
  }
}
