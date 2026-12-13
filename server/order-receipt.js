// Both the public lookup and the authenticated history return the same receipt fields.
// Validate the serialized values before rounding or coercion can hide a
// malformed Prisma Decimal(20,4) amount or Decimal(12,3) line quantity.
const decimal = (value, pattern) =>
  (typeof value === 'number' || typeof value === 'string') && pattern.test(String(value));
const amount = (value) => decimal(value, /^\d{1,16}(?:\.\d{1,4})?$/);

const status = (value) => typeof value === 'string' && /^[a-z][a-z0-9_]*$/i.test(value);

function validOrderDate(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}(?:$|T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$)/.test(value)
  )
    return false;
  const day = value.slice(0, 10);
  const midnight = Date.parse(day);
  return (
    Number.isFinite(midnight) &&
    new Date(midnight).toISOString().slice(0, 10) === day &&
    Number.isFinite(Date.parse(value))
  );
}

export function publicOrderReceipt(row) {
  if (
    !row ||
    typeof row.publicId !== 'string' ||
    !/^LH-ORD-\d{7,}$/.test(row.publicId) ||
    ![row.status, row.paymentStatus, row.fulfillmentStatus].every(status) ||
    typeof row.currencyCode !== 'string' ||
    !/^[A-Z]{3}$/.test(row.currencyCode) ||
    !validOrderDate(row.orderDate) ||
    ![row.subtotal, row.shippingTotal, row.total].every(amount) ||
    !Array.isArray(row.lines)
  )
    return null;

  const lines = [];
  for (const line of row.lines) {
    if (
      !line ||
      typeof line.description !== 'string' ||
      (line.sku != null && typeof line.sku !== 'string') ||
      !decimal(line.quantity, /^\d{1,9}(?:\.\d{1,3})?$/) ||
      Number(line.quantity) <= 0 ||
      !amount(line.unitPrice) ||
      !amount(line.lineTotal)
    )
      return null;
    const { description, sku, quantity, unitPrice, lineTotal } = line;
    lines.push({ description, sku, quantity, unitPrice, lineTotal });
  }
  const {
    publicId,
    status: orderStatus,
    paymentStatus,
    fulfillmentStatus,
    currencyCode,
    subtotal,
    shippingTotal,
    total,
    orderDate,
  } = row;
  return {
    publicId,
    status: orderStatus,
    paymentStatus,
    fulfillmentStatus,
    currencyCode,
    subtotal,
    shippingTotal,
    total,
    orderDate,
    lines,
  };
}
