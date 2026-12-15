import { onlineTraining } from '../src/data/onlineTraining.js';

const USD = 'USD';
const MAX_LINES = 10;
const catalog = new Map(onlineTraining.map((program) => [program.id, program]));

function reject(code) {
  throw Object.assign(new Error(code), { code });
}

function toCents(price) {
  const cents = Math.round(price * 100);
  if (
    typeof price !== 'number' ||
    !Number.isSafeInteger(cents) ||
    cents <= 0 ||
    Math.abs(cents / 100 - price) > Number.EPSILON
  ) {
    reject('invalid_catalog_price');
  }
  return cents;
}

/**
 * Server-side pricing for a training-only session. No request-supplied
 * prices, titles, totals, status, or promotions enter the resulting quote.
 * This internal module is not an API route and creates no session or order.
 * @param {{currency?: string, items?: Array<{type: string, id: string, quantity: number, purchaseOption?: string | null}>}} [quote]
 */
export function quoteTrainingCheckout({ currency, items } = {}) {
  if (currency !== USD) reject('unsupported_currency');
  if (!Array.isArray(items) || !items.length || items.length > MAX_LINES) {
    reject('invalid_training_bag');
  }
  const programIds = new Set();
  const lines = items.map((item) => {
    if (item?.type !== 'training' || item.quantity !== 1 || typeof item.id !== 'string') {
      reject('invalid_training_line');
    }
    const program = catalog.get(item.id);
    if (!program || program.available !== true) reject('training_not_available');
    if (programIds.has(program.id)) reject('duplicate_training_program');
    programIds.add(program.id);
    const options = program.purchaseOptions ?? [];
    const option = options.find(({ id }) => id === item.purchaseOption);
    if ((options.length > 0 && !option) || (options.length === 0 && item.purchaseOption != null)) {
      reject('invalid_training_option');
    }
    const unitAmount = toCents(option?.price ?? program.price);
    return Object.freeze({
      programId: program.id,
      optionId: option?.id ?? null,
      label: option ? `${program.title.en} (${option.label.en})` : program.title.en,
      quantity: 1,
      unitAmount,
    });
  });
  const amount = lines.reduce((sum, line) => sum + line.unitAmount, 0);
  if (!Number.isSafeInteger(amount)) reject('invalid_catalog_total');
  return Object.freeze({
    currency: USD,
    amount,
    lines: Object.freeze(lines),
    paymentStatus: 'unpaid',
  });
}

/**
 * Only call with a persisted, server-created pending order and an event that
 * the chosen adapter already verified against the provider. This comparator
 * neither verifies webhooks nor updates orders/grants access.
 */
export function matchesVerifiedTrainingSettlement(order, verifiedPayment) {
  if (!order || !verifiedPayment || order.paymentStatus !== 'unpaid') return false;
  if (verifiedPayment.status !== 'settled') return false;
  if (!Number.isSafeInteger(order.amount) || order.amount <= 0 || order.currency !== USD) {
    return false;
  }
  const referenceFields = ['orderId', 'sessionId', 'merchantAccountId', 'mode'];
  if (!referenceFields.every((field) => typeof order[field] === 'string' && order[field])) {
    return false;
  }
  if (!['test', 'live'].includes(order.mode)) return false;
  return (
    referenceFields.every((field) => order[field] === verifiedPayment[field]) &&
    order.amount === verifiedPayment.amount &&
    order.currency === verifiedPayment.currency
  );
}
