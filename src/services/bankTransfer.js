import { completeCheckoutAttempt, retireInactiveOrder } from './checkoutSession.js';
import { purchaseMarker } from './cashJournal.js';
import { convertPrice } from './money.js';
import { safeRead, safeRemove, safeWrite } from './sync/storage.js';
import {
  transferKey,
  transferOrder,
  transferReceipt,
  transferAmount,
} from '../utils/bankTransfer.js';

// Use the same unit rounding and local delivery charge as the bag, even
// when the customer has chosen USD for browsing.
export function transferQuote(items, shippingLyd, rate) {
  try {
    const total = items.reduce(
      (sum, item) => sum + convertPrice(item.price, 'USD', 'LYD', rate) * item.quantity,
      shippingLyd,
    );
    return Number.isSafeInteger(total) && total > 0 ? String(total) : null;
  } catch {
    return null;
  }
}

const key = (scope, order) => 'lha-bank-transfer:' + scope + ':' + order;
const retention = 7 * 86400 * 1000;

// Persist only the checkout ID, cart insertion markers and expected receipt.
// A saved record can locate an order, never authorize it or prove payment.
export function pendingTransfers(scope) {
  const records = [];
  try {
    const prefix = key(scope, '');
    for (const name of Object.keys(localStorage)) {
      if (!name.startsWith(prefix)) continue;
      const row = safeRead(name, null);
      if (row?.until <= Date.now()) {
        safeRemove(name);
        continue;
      }
      if (
        row?.attempt?.scope === scope &&
        transferKey(row.attempt.id) &&
        /^[0-9a-f]{64}$/.test(row.attempt.signature) &&
        transferOrder(row.orderNumber) &&
        name === key(scope, row.orderNumber) &&
        transferAmount(row.amountLyd) &&
        row.until <= Date.now() + retention &&
        Array.isArray(row.lines) &&
        row.lines.length &&
        row.lines.length <= 25 &&
        row.lines.every(
          (line) =>
            typeof line?.key === 'string' &&
            line.key &&
            Number.isInteger(line.quantity) &&
            line.quantity > 0 &&
            line.quantity <= 99,
        )
      )
        records.push(row);
    }
  } catch {
    // A storage outage must not hide other checkout methods.
  }
  return records;
}

async function send(operation, payload, expectedAmount) {
  const response = await fetch('/api/storefront?action=transfer-' + operation, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const data = response.status === 200 ? await response.json() : null;
  const receipt = data?.ok === true && transferReceipt(data, expectedAmount, payload.orderNumber);
  if (!receipt) throw new Error('transfer_unverified');
  return receipt;
}

export async function startTransfer(payload, attempt, sortedItems) {
  const { scope, id, signature, createdWithoutDb } = attempt;
  // A previous verified order may outlive its IDB claim or a failed cart
  // debit. Resolve that receipt before accepting a replacement reservation.
  const prior = pendingTransfers(scope).find((row) => row.attempt.signature === signature);
  if (
    (prior && prior.attempt.id !== id) ||
    !Array.isArray(attempt.generations) ||
    attempt.generations.length !== sortedItems.length
  )
    throw new Error('transfer_attempt_changed');
  const receipt = await send(
    'start',
    { ...payload, accountScope: scope, idempotencyKey: id },
    payload.expectedCashTotalLyd,
  );
  const { orderNumber, amountLyd } = receipt;
  if (prior) {
    if (
      prior.orderNumber !== orderNumber ||
      transferAmount(prior.amountLyd) !== transferAmount(amountLyd)
    )
      throw new Error('transfer_unverified');
    return { receipt, record: prior };
  }
  const record = {
    orderNumber,
    amountLyd,
    until: Date.now() + retention,
    attempt: { scope, id, signature, createdWithoutDb },
    lines: sortedItems.map(({ key, quantity }, index) => ({
      key,
      quantity: Number(quantity),
      ...purchaseMarker({ cartGeneration: attempt.generations[index] }),
    })),
  };
  if (!safeWrite(key(scope, orderNumber), record)) throw new Error('transfer_storage_unavailable');
  return { receipt, record };
}

export function updateTransfer(record, operation, proof = {}) {
  return send(
    operation,
    { orderNumber: record.orderNumber, accountScope: record.attempt.scope, ...proof },
    record.amountLyd,
  );
}

export async function settleTransfer(record, receipt, active, removePurchased) {
  const { attempt, lines, orderNumber } = record;
  const { scope, id } = attempt;
  if (
    !active() ||
    receipt.orderNumber !== orderNumber ||
    transferAmount(receipt.amountLyd) !== transferAmount(record.amountLyd)
  )
    return;
  if (receipt.status === 'paid') {
    // Cart removal is idempotent per order. A failed write must be recoverable
    // even after the checkout ID was committed in another tab.
    await completeCheckoutAttempt(scope, attempt);
    if (!active() || (await removePurchased(lines, orderNumber)) === false) return;
  } else if (['cancelled', 'expired', 'refunded', 'partial_refund'].includes(receipt.status)) {
    await retireInactiveOrder(scope, id, attempt);
  } else return;
  safeRemove(key(scope, orderNumber));
}
