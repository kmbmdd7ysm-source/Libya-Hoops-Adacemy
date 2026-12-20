import { trainingOrderLine } from '../src/utils/trainingLine.js';
import { canonicalVariantSku } from '../src/utils/variantSku.js';

export class OrderRejected extends Error {
  constructor(status, reason) {
    super(reason);
    this.status = status;
  }
}

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

// PostgreSQL Decimal(20,4). Use exact arithmetic, including above Number.MAX_SAFE_INTEGER.
export function amount(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value);
  if (!/^\d{1,16}(?:\.\d{1,4})?$/.test(text)) return null;
  const [units, fraction = ''] = text.split('.');
  return BigInt(units + fraction.padEnd(4, '0'));
}

export function quote(value) {
  if (amount(value) !== null) return String(value);
  // Legacy carts sum JS numbers. Only remove floating-point residue, never
  // turn a price outside the accepted precision into a different quote.
  if (['number', 'string'].includes(typeof value) && /^\d{1,9}\.\d{5,24}$/.test(String(value))) {
    const n = Number(value);
    const precise = n.toFixed(4);
    if (Math.abs(n - Number(precise)) <= Math.min(1e-8, 4 * Number.EPSILON * n)) return precise;
  }
  throw new OrderRejected(400, 'invalid_checkout_quote');
}

export function normalizeLines(syncPayload) {
  if (!Array.isArray(syncPayload?.items) || !syncPayload.items.length) {
    throw new OrderRejected(400, 'order_lines_missing');
  }
  if (syncPayload.items.length > 25) throw new OrderRejected(400, 'invalid_cart_size');
  const totals = new Map();
  const programs = new Map();
  for (const item of syncPayload.items) {
    if (item?.type === 'training') {
      const line = trainingOrderLine(item);
      if (!line || programs.has(line.programPublicId))
        throw new OrderRejected(400, 'invalid_training_line');
      programs.set(line.programPublicId, line);
      continue;
    }
    const sku = canonicalVariantSku(clean(item?.sku).toUpperCase());
    const units = item?.quantity;
    const quantity = typeof units === 'string' && /^\d+$/.test(units) ? Number(units) : units;
    if (
      (item?.type != null && item.type !== 'product') ||
      (item?.fulfillmentType != null && item.fulfillmentType !== 'physical') ||
      (item?.fulfillment_type != null && item.fulfillment_type !== 'physical') ||
      item?.registrationId != null ||
      item?.eventPublicId != null ||
      item?.programPublicId != null ||
      item?.purchaseOption != null ||
      sku.startsWith('LHA-ONLINE-') ||
      !/^[A-Z0-9][A-Z0-9._:-]{0,79}$/.test(sku) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity + (totals.get(sku) || 0) > 99
    ) {
      throw new OrderRejected(400, 'invalid_order_line');
    }
    totals.set(sku, (totals.get(sku) || 0) + quantity);
  }
  return {
    lines: [...Array.from(totals, ([sku, quantity]) => ({ sku, quantity })), ...programs.values()],
    hasTraining: programs.size > 0,
    hasPhysical: totals.size > 0,
  };
}
