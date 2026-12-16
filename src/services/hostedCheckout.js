import { retryAfterMs } from '../utils/retryAfter.js';
import { isOrderNumber } from '../utils/eventRegistration.js';
import { completeCheckoutAttempt, retireInactiveOrder } from './checkoutSession.js';
import { purchaseMarker } from './cashJournal.js';
import { hostedBackup, updateHostedBackup } from './hostedJournal.js';
import { rememberTrackingEmail } from './orderVerification.js';
import { captureActivity } from '../utils/analytics.js';

const lifetime = 24 * 60 * 60 * 1000;
const recordKey = (scope, order) => 'lha-hosted-checkout:' + scope + ':' + order;
const validId = (id) =>
  typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

function validRecord(record, scope, order) {
  const now = Date.now();
  const attempt = record?.attempt;
  return (
    isOrderNumber(order) &&
    order.length <= 27 &&
    record?.order === order &&
    typeof scope === 'string' &&
    scope.length > 0 &&
    attempt?.scope === scope &&
    validId(attempt.id) &&
    typeof attempt.signature === 'string' &&
    /^[0-9a-f]{64}$/.test(attempt.signature) &&
    !attempt.intent &&
    Number.isSafeInteger(record.expires) &&
    record.expires > now &&
    record.expires <= now + lifetime &&
    Number.isSafeInteger(record.amountMinor) &&
    record.amountMinor > 0 &&
    Array.isArray(record.lines) &&
    record.lines.length > 0 &&
    record.lines.length <= 25 &&
    record.lines.every(
      (line) =>
        typeof line?.key === 'string' &&
        line.key.length > 0 &&
        Number.isInteger(line.quantity) &&
        line.quantity > 0 &&
        line.quantity <= 99,
    )
  );
}

function sameReceipt(record, other) {
  return (
    record &&
    record.attempt.id === other.attempt.id &&
    record.attempt.signature === other.attempt.signature &&
    record.order === other.order &&
    record.amountMinor === other.amountMinor
  );
}

// A cloned merchant tab can still hold its pre-return session record after
// another tab committed the attempt but failed to debit the bag. Only inherit
// the cleanup flag for the same receipt, never payment proof or cart contents.
function cleanupPending(record) {
  if (record.cleanupPending === true) return true;
  const row = hostedBackup(record.attempt.scope, record.attempt.signature);
  return row?.cleanupPending === true && sameReceipt(row, record);
}

// Only an explicit retry of the same request can reconstruct the original
// lines. Treat a conflicting payment ID as unknown until status is resolved.
function restoreBackup(attempt, items) {
  const row = hostedBackup(attempt.scope, attempt.signature);
  if (!row) return;
  if (row.attempt.id !== attempt.id && row.cleanupPending !== true)
    throw new Error('payment_status_unknown');
  const key = recordKey(attempt.scope, row.order);
  if (sessionStorage.getItem(key) !== null) {
    if (!sameReceipt(readRecord(attempt.scope, row.order), row))
      throw new Error('payment_status_unknown');
    return;
  }
  if (
    !Array.isArray(row.generations) ||
    row.generations.length !== items.length ||
    row.generations.some(
      (cartGeneration) =>
        cartGeneration !== null && !purchaseMarker({ cartGeneration }).cartGeneration,
    )
  )
    throw new Error('payment_status_unknown');
  const restored = {
    order: row.order,
    attempt: row.attempt,
    amountMinor: row.amountMinor,
    expires: row.expires,
    cleanupPending: row.cleanupPending,
    reportable: false,
    lines: items.map(({ key, quantity }, index) => ({
      key,
      quantity,
      ...purchaseMarker({ cartGeneration: row.generations[index] }),
    })),
  };
  if (!validRecord(restored, attempt.scope, row.order)) throw new Error('payment_status_unknown');
  sessionStorage.setItem(key, JSON.stringify(restored));
}

// Persist only the minimal information needed to settle this tab's bag. The
// checkout URL, merchant credentials and Center proof must never be stored here.
export function rememberHostedCheckout(session, attempt, items) {
  if (session.currency !== 'USD' || typeof session.amount !== 'number') return false;
  const { sessionId: order } = session;
  const { scope, id, signature, createdWithoutDb } = attempt;
  const record = {
    order,
    attempt: { scope, id, signature, createdWithoutDb: createdWithoutDb === true },
    reportable: session.reportable === true,
    expires: Date.now() + lifetime,
    amountMinor: Math.round(session.amount * 100),
    lines: items.map((item, index) => ({
      key: item.key,
      quantity: item.quantity,
      ...purchaseMarker(
        attempt.generations ? { cartGeneration: attempt.generations[index] } : item,
      ),
    })),
  };
  if (!validRecord(record, scope, order)) return false;
  const shared = hostedBackup(scope, signature);
  if (shared && (!sameReceipt(shared, record) || shared.cleanupPending)) return false;
  const previous = readRecord(scope, order);
  if (previous) {
    if (!sameReceipt(previous, record) || previous.cleanupPending) return false;
    record.lines = previous.lines;
    record.expires = previous.expires;
    record.reportable = previous.reportable === true && record.reportable;
  }
  try {
    sessionStorage.setItem(recordKey(scope, order), JSON.stringify(record));
    // A session-only return record disappears with the merchant tab.
    // Leave the intent in place for a same-key retry, without redirecting.
    if (!updateHostedBackup(record)) return false;
    rememberTrackingEmail(scope, order, session.email);
    return true;
  } catch {
    // Without a durable return record do not send the customer to the merchant.
    return false;
  }
}

function readRecord(scope, order) {
  try {
    const record = JSON.parse(sessionStorage.getItem(recordKey(scope, order)));
    if (validRecord(record, scope, order)) return record;
  } catch {
    // Missing, corrupt or locked storage cannot authorize a bag change.
  }
}

function readStatus({ order, attempt: { scope } }, signal) {
  const timeout = AbortSignal.timeout(15000);
  return fetch('/api/storefront?action=payment-status', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderNumber: order, accountScope: scope }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}
function matchesReceipt(saved, result) {
  return (
    result?.ok === true &&
    result.orderNumber === saved.order &&
    result.amountMinor === saved.amountMinor &&
    result.currencyCode === 'USD'
  );
}
async function reconcile(saved, status, { userId, active, removePurchased, confirmed }) {
  const {
    order,
    attempt: { scope },
  } = saved;
  if (status === 'paid') {
    // A return can be interrupted while the checkout store commits.
    // Keep the receipt's lines until the idempotent cart write succeeds.
    // A resumed return must still pass the remote payment check above.
    const retryDebit = cleanupPending(saved);
    const pending = { ...saved, cleanupPending: true };
    // A cloned tab can see the completed attempt in IndexedDB but not this
    // tab's session. Publish the unfinished debit before committing the ID.
    if (!updateHostedBackup(pending)) return;
    sessionStorage.setItem(recordKey(scope, order), JSON.stringify(pending));
    const first = await completeCheckoutAttempt(userId, saved.attempt);
    if (active() && (first || retryDebit)) {
      if ((await removePurchased(saved.lines, order)) === false) return;
      if (first) confirmed?.();
    }
  } else if (['cancelled', 'expired', 'refunded', 'partially_refunded'].includes(status)) {
    await retireInactiveOrder(scope, saved.attempt.id, saved.attempt);
  } else return;
  if (!active()) return;
  sessionStorage.removeItem(recordKey(scope, order));
  updateHostedBackup(saved, true);
  return true;
}

// A browser can close the merchant page before either return route runs.
// Resolve the same payment before sending another session request.
// No new payment may start on an unknown or mismatched status.
export async function resumeHostedCheckout({ attempt, userId, active, removePurchased, items }) {
  const scope = userId || 'guest';
  if (attempt.scope !== scope) throw new Error('payment_scope_changed');
  if (items) restoreBackup(attempt, items);
  const prefix = recordKey(scope, '');
  for (const key of Object.keys(sessionStorage)) {
    if (!key.startsWith(prefix)) continue;
    const order = key.slice(prefix.length);
    const saved = readRecord(scope, order);
    if (
      !saved ||
      saved.attempt.signature !== attempt.signature ||
      (saved.attempt.id !== attempt.id && !cleanupPending(saved))
    )
      continue;
    const current = () => active() && readRecord(scope, order)?.attempt.id === saved.attempt.id;
    const confirmed = saved.reportable === true ? captureActivity('order_confirmed') : null;
    const response = await readStatus(saved);
    const result = response.status === 200 ? await response.json() : null;
    if (!current() || !matchesReceipt(saved, result)) throw new Error('payment_status_unknown');
    if (result.status === 'pending' && !cleanupPending(saved)) return;
    if (
      !(await reconcile(saved, result.status, {
        userId,
        active: current,
        removePurchased,
        confirmed,
      }))
    )
      throw new Error('payment_status_unknown');
    return { order, status: result.status };
  }
}

// A successful navigation, the query string and the provider's redirect state
// say nothing about settlement. Check independently with Center on either return.
export function watchHostedCheckout({ order, userId, removePurchased, onResult }) {
  const scope = userId || 'guest';
  const saved = readRecord(scope, order);
  if (!saved) return;
  const confirmed = saved.reportable === true ? captureActivity('order_confirmed') : null;
  const abort = new AbortController();
  const active = () =>
    !abort.signal.aborted && readRecord(scope, order)?.attempt.id === saved.attempt.id;
  let timer;
  const delays = [2000, 5000, 10000, 20000];
  // Retry the status read only. A network return may wake a disconnected
  // read, but it must never shorten a server-directed pause or renew the budget.
  function clearWait() {
    clearTimeout(timer);
    window.removeEventListener('online', resume);
  }
  function resume() {
    clearWait();
    if (active()) void verify();
  }
  function defer(minimum = 0, disconnected = false) {
    if (!active() || !delays.length) return;
    const delay = Math.max(minimum, delays.shift());
    if (disconnected) window.addEventListener('online', resume, { once: true });
    timer = setTimeout(resume, delay);
  }
  async function verify() {
    let response;
    try {
      response = await readStatus(saved, abort.signal);
    } catch (error) {
      if (error instanceof TypeError || error?.name === 'TimeoutError') defer(0, true);
      return;
    }
    if (response.status === 429 || response.status === 503) {
      const wait = retryAfterMs(response.headers.get('Retry-After'));
      if (wait !== null) defer(wait);
      return;
    }
    if ([408, 502, 504].includes(response.status)) {
      defer(retryAfterMs(response.headers.get('Retry-After')) ?? 0);
      return;
    }
    if (response.status !== 200) return;
    try {
      const result = await response.json();
      if (!active() || !matchesReceipt(saved, result)) return;
      if (result.status === 'pending') {
        defer();
        return;
      }
      if (await reconcile(saved, result.status, { userId, active, removePurchased, confirmed }))
        onResult(result.status);
    } catch {
      // Keep the original attempt for a reload after a timeout or lost reply.
    }
  }
  void verify();
  return () => {
    clearWait();
    abort.abort();
  };
}
