import { isOrderNumber } from './eventRegistration.js';

export const transferOrder = (order) => isOrderNumber(order) && order.length <= 27;
export const transferKey = (key) =>
  typeof key === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key);
export const bankReference = (value) =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{5,63}$/.test(value);

// Compare exact dinars and dirhams. Do not round a submitted payment to match a quote.
export function transferAmount(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,15})(?:\.\d{1,3})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const amount = whole + '.' + fraction.padEnd(3, '0');
  return amount === '0.000' ? null : amount;
}

const instruction = (value) =>
  typeof value === 'string' &&
  value.trim() &&
  value.length <= 240 &&
  !/[<>\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value);

// The page and the gateway each verify the expected order and exact local amount.
// Return a new object so no provider credentials or staff fields can escape.
export function transferReceipt(result, expectedAmount, expectedOrder = undefined) {
  const { orderNumber, amountLyd, status, expiresAt, currency, reference } = result ?? {};
  if (
    !transferOrder(orderNumber) ||
    (result.ok !== undefined && result.ok !== true) ||
    (expectedOrder !== undefined && orderNumber !== expectedOrder) ||
    reference !== orderNumber ||
    currency !== 'LYD' ||
    !transferAmount(amountLyd) ||
    transferAmount(amountLyd) !== transferAmount(expectedAmount) ||
    !['pending', 'review', 'paid', 'cancelled', 'expired', 'refunded', 'partial_refund'].includes(
      status,
    ) ||
    typeof expiresAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(expiresAt) ||
    !Number.isFinite(Date.parse(expiresAt)) ||
    new Date(expiresAt).toISOString().slice(0, 19) !== expiresAt.slice(0, 19)
  )
    return null;
  const receipt = { orderNumber, amountLyd, status, expiresAt, currency, reference };
  if (status === 'pending') {
    const { bankName, beneficiary, accountNumber } = result.instructions ?? {};
    if (![bankName, beneficiary, accountNumber].every(instruction)) return null;
    return { ...receipt, instructions: { bankName, beneficiary, accountNumber } };
  }
  return receipt;
}
