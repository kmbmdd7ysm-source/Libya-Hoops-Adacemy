import { createHash } from 'node:crypto';
import { customerCookie, readCookie } from './customer-cookie.js';
import { delivery, validScope } from './hosted-payment.js';
import { inquiryEmail } from './inquiry-email.js';
import { amount, normalizeLines, quote } from './local-order.js';
import { validCheckoutTerms } from '../src/utils/checkoutTerms.js';
import {
  bankReference,
  transferAmount,
  transferKey,
  transferOrder,
  transferReceipt,
} from '../src/utils/bankTransfer.js';

function cookieName(scope, order) {
  const owner = createHash('sha256').update(scope).digest('hex').slice(0, 24);
  return '__Host-lha-transfer-' + owner + '-' + order;
}

function start(body) {
  const {
    idempotencyKey,
    checkoutTerms,
    currencyCode,
    locale,
    fullName,
    phone,
    expectedCashTotalLyd,
  } = body;
  const shippingAddress = delivery(body.shippingAddress, 'LY');
  const email = inquiryEmail(body.email);
  if (
    !transferKey(idempotencyKey) ||
    !validCheckoutTerms(checkoutTerms, locale) ||
    currencyCode !== 'USD' ||
    !email ||
    typeof fullName !== 'string' ||
    !fullName.trim() ||
    fullName.length > 160 ||
    typeof phone !== 'string' ||
    phone.length > 80 ||
    /[\r\n\0]/.test(fullName + phone) ||
    !shippingAddress ||
    !transferAmount(expectedCashTotalLyd)
  )
    return null;
  const { lines, hasPhysical } = normalizeLines(body);
  const expectedSubtotal = quote(body.expectedSubtotal);
  const shippingTotal = quote(body.shippingTotal);
  if (!amount(expectedSubtotal) || (!hasPhysical && amount(shippingTotal) !== 0n)) return null;
  return {
    idempotencyKey,
    checkoutTerms,
    email,
    fullName: fullName.trim(),
    phone: phone.trim() || undefined,
    locale,
    shippingAddress,
    currencyCode,
    expectedSubtotal,
    shippingTotal,
    expectedCashTotalLyd,
    lines,
  };
}

export function transferRequest(req, operation) {
  const { accountScope, orderNumber, bankReference: reference, amountLyd } = req.body;
  if (
    !validScope(accountScope) ||
    Object.hasOwn(req.body, 'token') ||
    Object.hasOwn(req.body, 'method')
  )
    return null;
  if (operation === 'start') {
    try {
      return start(req.body);
    } catch {
      return null;
    }
  }
  if (!transferOrder(orderNumber)) return null;
  const token = readCookie(req, cookieName(accountScope, orderNumber));
  if (!token) return null;
  if (operation === 'proof') {
    if (!bankReference(reference) || !transferAmount(amountLyd)) return null;
    return { orderNumber, token, bankReference: reference, amountLyd };
  }
  return { orderNumber, token };
}

export function transferResponse(res, result, scope, request) {
  const token = result?.token;
  const receipt = transferReceipt(
    result,
    request.expectedCashTotalLyd ?? request.amountLyd ?? result?.amountLyd,
    request.orderNumber,
  );
  if (
    !receipt ||
    typeof token !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    (request.token && token !== request.token) ||
    JSON.stringify(receipt).includes(token)
  )
    return res.status(502).json({ ok: false });
  // The central reservation expires independently. Allow a subsequent review
  // to be checked after the initial 24-hour payment window.
  if (!request.token)
    res.setHeader(
      'Set-Cookie',
      customerCookie(cookieName(scope, receipt.orderNumber), token, 7 * 86400),
    );
  return res.status(200).json({ ok: true, ...receipt });
}
