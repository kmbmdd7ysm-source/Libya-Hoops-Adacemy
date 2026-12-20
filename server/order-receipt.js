// Both the public lookup and the authenticated history return the same receipt fields.
// Validate the serialized values before rounding or coercion can hide a
// malformed Prisma Decimal(20,4) amount or Decimal(12,3) line quantity.
const decimal = (value, pattern) =>
  (typeof value === 'number' || typeof value === 'string') && pattern.test(String(value));
const amount = (value) => decimal(value, /^\d{1,16}(?:\.\d{1,4})?$/);

// Compare original Prisma amounts as decimal ten-thousandths, before
// converting to JS numbers for presentation. Refunds are separate facts.
function scaled(value) {
  const [whole, decimal = ''] = String(value).split('.');
  return BigInt(whole + decimal.padEnd(4, '0'));
}

function validAdjustments(row, cash) {
  const { discountTotal = 0, taxTotal = 0, refundTotal } = row;
  if (!amount(discountTotal) || !amount(taxTotal)) return false;
  const discount = scaled(discountTotal),
    tax = scaled(taxTotal),
    total = scaled(row.total);
  if (
    (discount || tax) &&
    (cash || scaled(row.subtotal) + scaled(row.shippingTotal) - discount + tax !== total)
  )
    return false;
  if (refundTotal === undefined) return true;
  if (!amount(refundTotal)) return false;
  const refund = scaled(refundTotal);
  return (
    refund > 0n &&
    refund <= total &&
    row.paymentStatus.toUpperCase() === (refund === total ? 'REFUNDED' : 'PARTIALLY_REFUNDED')
  );
}

function validTerm(line) {
  const { period, durationDays } = line;
  if (
    period !== undefined &&
    (typeof period !== 'string' ||
      period.length > 30 ||
      !/^[a-z]+(?:-[a-z]+)*$/.test(period) ||
      (line.sku?.includes(':') && !line.sku.endsWith(':' + period.toUpperCase())))
  )
    return false;
  return (
    durationDays === undefined ||
    (Number.isInteger(durationDays) && durationDays > 0 && durationDays <= 3650)
  );
}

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

  const methods = [
    'cash_on_delivery',
    'bank_transfer',
    'libyan_card',
    'international_card',
    'digital_wallet',
    'hosted',
  ];
  const whole = (value) => decimal(value, /^\d{1,16}$/) && Number.isSafeInteger(Number(value));
  const transfer = row.bankTransferTotalLyd !== undefined;
  const local = transfer || row.cashTotalLyd !== undefined;
  const localTotal = transfer ? row.bankTransferTotalLyd : row.cashTotalLyd;
  if (
    !validAdjustments(row, local) ||
    (row.paymentMethod !== undefined && !methods.includes(row.paymentMethod)) ||
    (transfer && row.cashTotalLyd !== undefined) ||
    (row.paymentMethod === 'bank_transfer' &&
      row.paymentStatus.toUpperCase() === 'PAID' &&
      !transfer) ||
    (local &&
      (row.paymentMethod !== (transfer ? 'bank_transfer' : 'cash_on_delivery') ||
        row.currencyCode !== 'USD' ||
        !whole(localTotal) ||
        !whole(row.shippingLyd) ||
        !row.lines.length))
  )
    return null;
  const shipment = row.shipment;
  if (
    shipment != null &&
    (!status(shipment.status) ||
      (shipment.trackingNumber != null &&
        (typeof shipment.trackingNumber !== 'string' || shipment.trackingNumber.length > 200)))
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
    if (line.type === 'training' && !validTerm(line)) return null;
    if (local && (!whole(line.unitLyd) || !Number.isSafeInteger(Number(quantity)))) return null;
    lines.push({
      description,
      sku,
      quantity,
      unitPrice,
      lineTotal,
      ...(line.type === 'training'
        ? {
            type: 'training',
            fulfillmentType: 'digital_training',
            ...(line.period !== undefined && { period: line.period }),
            ...(line.durationDays !== undefined && { durationDays: line.durationDays }),
          }
        : line.type === 'product'
          ? { type: 'product' }
          : {}),
      ...(local ? { unitLyd: line.unitLyd } : {}),
    });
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
  if (
    local &&
    Number(localTotal) !==
      lines.reduce(
        (sum, l) => sum + Number(l.quantity) * Number(l.unitLyd),
        Number(row.shippingLyd),
      )
  )
    return null;
  return {
    ...(row.discountTotal !== undefined && { discountTotal: row.discountTotal }),
    ...(row.taxTotal !== undefined && { taxTotal: row.taxTotal }),
    ...(row.refundTotal !== undefined && { refundTotal: row.refundTotal }),
    ...(local
      ? {
          [transfer ? 'bankTransferTotalLyd' : 'cashTotalLyd']: localTotal,
          shippingLyd: row.shippingLyd,
        }
      : {}),
    ...(row.paymentMethod ? { paymentMethod: row.paymentMethod } : {}),
    ...(shipment
      ? { shipment: { status: shipment.status, trackingNumber: shipment.trackingNumber ?? null } }
      : {}),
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
