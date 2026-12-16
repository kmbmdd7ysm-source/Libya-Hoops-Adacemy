import {
  isOrderNumber,
  isEventRegistrationId,
  isFreeEventReview,
  validEventPrice,
} from '../src/utils/eventRegistration.js';
import { publicOrderReceipt } from './order-receipt.js';

// A single place is billed at the same Decimal(20,4) amount in all four fields.
// Compare the validated decimals as strings so close amounts cannot round to a match.
function canonicalAmount(value) {
  const [whole, fraction = ''] = String(value).split('.');
  return whole.replace(/^0+(?=\d)/, '') + '.' + fraction.replace(/0+$/, '');
}

export async function eventReceipt(base, result, email, signal) {
  if (!isEventRegistrationId(result?.registrationPublicId)) return null;
  const { registrationPublicId, status, price, currencyCode, orderPublicId } = result;
  if (Object.hasOwn(result, 'reviewPending')) {
    if (!isFreeEventReview(result)) return null;
    return {
      registrationPublicId,
      status,
      price,
      currencyCode,
      orderPublicId,
      reviewPending: true,
    };
  }
  if (orderPublicId != null && !isOrderNumber(orderPublicId)) return null;
  if (status === 'WAITLISTED' || status === 'CONFIRMED') {
    if (status === 'WAITLISTED' && orderPublicId != null) return null;
    if (price != null && !validEventPrice(price)) return null;
    if (
      currencyCode != null &&
      (typeof currencyCode !== 'string' || !/^[A-Z]{3}$/.test(currencyCode))
    )
      return null;
    return { registrationPublicId, status, price, currencyCode, orderPublicId };
  }
  if (status !== 'PENDING' || !isOrderNumber(orderPublicId)) return null;
  // On repeat registration the event may have been repriced since this order was created.
  const response = await fetch(base + '/v1/public/store/lha/order-lookup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ orderNumber: orderPublicId, email }),
    redirect: 'error',
    cache: 'no-store',
    signal,
  });
  if (!response.ok) return null;
  const order = publicOrderReceipt(await response.json());
  if (
    order?.publicId !== orderPublicId ||
    order.currencyCode !== 'USD' ||
    !['CONFIRMED', 'PROCESSING'].includes(order.status) ||
    order.paymentStatus !== 'UNPAID' ||
    order.lines.length !== 1 ||
    order.lines[0].sku != null ||
    Number(order.lines[0].quantity) !== 1 ||
    Number(order.shippingTotal) !== 0 ||
    !validEventPrice(order.total) ||
    Number(order.total) <= 0 ||
    new Set(
      [order.total, order.subtotal, order.lines[0].unitPrice, order.lines[0].lineTotal].map(
        canonicalAmount,
      ),
    ).size !== 1
  )
    return null;
  return {
    registrationPublicId,
    status,
    price: order.total,
    currencyCode: order.currencyCode,
    orderPublicId,
  };
}
