import { customerCookie, readCookie } from './customer-cookie.js';
import { isOrderNumber } from '../src/utils/eventRegistration.js';
import { trainingOrderLine } from '../src/utils/trainingLine.js';
import { validCheckoutTerms } from '../src/utils/checkoutTerms.js';

const proofName = (order) => '__Host-lha-pay-' + order;
export const validScope = (scope) =>
  typeof scope === 'string' && scope.length > 0 && scope.length <= 128;
const text = (value, limit) =>
  typeof value === 'string' && value.length <= limit && !/[\r\n\0]/.test(value);
const validAttempt = (key) =>
  typeof key === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key);

// Only exact USD cents are eligible. Allow arithmetic residue from adding JS numbers.
function cents(value) {
  if (typeof value !== 'number') return null;
  const minor = Math.round(value * 100);
  return Number.isSafeInteger(minor) &&
    value >= 0 &&
    Math.abs(value - minor / 100) <= Math.min(1e-8, 4 * Number.EPSILON * value)
    ? minor
    : null;
}

export function delivery(shipping, country) {
  if (
    country !== 'LY' ||
    shipping?.country !== country ||
    (shipping.countryCode != null && shipping.countryCode !== country) ||
    (shipping.address != null && shipping.address !== shipping.line1)
  )
    return null;
  const address = { country };
  for (const key of ['firstName', 'lastName', 'city', 'line1', 'apartment', 'state', 'postal']) {
    const value = shipping[key] ?? '';
    if (!text(value, 240)) return null;
    if (value.trim()) address[key] = value.trim();
  }
  return address.firstName && address.lastName && address.city && address.line1 ? address : null;
}

export function hostedPayment(body, items, email) {
  const { idempotencyKey, method, country, customer, locale } = body;
  if (
    !email ||
    !validAttempt(idempotencyKey) ||
    !validScope(body.accountScope) ||
    !['libyan_card', 'international_card', 'digital_wallet'].includes(method) ||
    !['ar', 'en'].includes(locale) ||
    (body.checkoutTerms !== undefined && !validCheckoutTerms(body.checkoutTerms, locale)) ||
    !text(country, 2) ||
    !/^[A-Z]{2}$/.test(country) ||
    (method === 'libyan_card' && country !== 'LY') ||
    body.currency !== 'USD' ||
    body.displayCurrency !== 'USD' ||
    body.expectedCashTotalLyd !== undefined ||
    !text(customer.name, 160) ||
    !text(customer.phone, 80)
  )
    return null;
  const lines = [];
  let physical = false;
  let subtotal = 0;
  for (const [index, item] of items.entries()) {
    const { type, unitPrice } = body.items[index];
    const price = cents(unitPrice);
    if (!price || item.registrationId) return null;
    subtotal += price * item.quantity;
    if (type === 'training') {
      const line = trainingOrderLine({
        productId: item.id,
        publicationRevision: body.items[index].publicationRevision,
        purchaseOption: item.purchaseOption,
        quantity: item.quantity,
        type,
        fulfillmentType: 'digital_training',
        unitPrice,
      });
      if (!line) return null;
      lines.push(line);
    } else {
      if (type !== 'product' || item.sku.startsWith('LHA-ONLINE-') || item.purchaseOption != null)
        return null;
      physical = true;
      lines.push({ sku: item.sku, quantity: item.quantity });
    }
  }
  const shipping = cents(body.shippingTotal);
  const shippingAddress = physical ? delivery(body.shipping, country) : { country };
  const fullName = customer.name.trim();
  if (
    !shippingAddress ||
    (physical && !fullName) ||
    (!physical && (body.shipping != null || shipping !== 0)) ||
    shipping == null ||
    subtotal !== cents(body.expectedSubtotal) ||
    subtotal + shipping !== cents(body.quotedTotal)
  )
    return null;
  // Send only identifiers and quotes. Center Vision computes all prices and entitlement.
  return {
    idempotencyKey,
    ...(body.checkoutTerms === undefined ? {} : { checkoutTerms: body.checkoutTerms }),
    method,
    email,
    fullName: fullName || 'LHA customer',
    phone: customer.phone.trim() || undefined,
    locale,
    shippingAddress,
    currencyCode: 'USD',
    expectedSubtotal: (subtotal / 100).toFixed(2),
    shippingTotal: (shipping / 100).toFixed(2),
    lines,
  };
}

export function statusRequest(req, body) {
  if (
    !validScope(body.accountScope) ||
    !isOrderNumber(body.orderNumber) ||
    body.orderNumber.length > 27
  )
    return null;
  const statusToken = readCookie(req, proofName(body.orderNumber));
  return statusToken ? { orderNumber: body.orderNumber, statusToken } : null;
}

export function statusReceipt(result, order) {
  if (
    result?.orderNumber !== order ||
    !['paid', 'pending', 'cancelled', 'expired', 'refunded', 'partially_refunded'].includes(
      result.status,
    ) ||
    result.currencyCode !== 'USD' ||
    !Number.isSafeInteger(result.amountMinor) ||
    result.amountMinor < 1
  )
    return null;
  return {
    ok: true,
    orderNumber: order,
    status: result.status,
    amountMinor: result.amountMinor,
    currencyCode: result.currencyCode,
  };
}

export function hostedSession(res, result, url) {
  const { orderNumber, statusToken } = result;
  if (
    !isOrderNumber(orderNumber) ||
    orderNumber.length > 27 ||
    typeof statusToken !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(statusToken)
  )
    return res.status(502).json({ ok: false });
  // A return URL is public. Keep the independent proof inaccessible to scripts and
  // scoped per order so another tab cannot overwrite this payment's verification.
  res.setHeader('Set-Cookie', customerCookie(proofName(orderNumber), statusToken, 86400));
  return res.status(200).json({ ok: true, url, sessionId: orderNumber });
}
