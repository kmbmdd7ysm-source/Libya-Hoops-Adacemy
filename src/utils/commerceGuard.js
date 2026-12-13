import { FULFILLMENT_TYPES } from './fulfillment';
import { canonicalVariantSku } from './variantSku.js';

// Match the gateway's integer format, including historical quantities stored as digits.
function physicalSku(item) {
  if (
    item?.type !== 'product' ||
    item.registrationId != null ||
    (item.fulfillmentType ?? item.fulfillment_type ?? FULFILLMENT_TYPES.PHYSICAL) !==
      FULFILLMENT_TYPES.PHYSICAL ||
    typeof item.sku !== 'string'
  )
    return null;
  const sku = canonicalVariantSku(item.sku.toUpperCase());
  const raw = item.quantity;
  const quantity = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  return /^[A-Z0-9][A-Z0-9._:-]{0,79}$/.test(sku) &&
    Number.isInteger(quantity) &&
    quantity >= 1 &&
    quantity <= 99
    ? sku
    : null;
}

export const isPhysicalCodLine = (item) => physicalSku(item) !== null;

export function canSubmitCodCart(items, countryCode) {
  if (
    typeof countryCode !== 'string' ||
    countryCode.toUpperCase() !== 'LY' ||
    !Array.isArray(items) ||
    !items.length ||
    items.length > 25
  )
    return false;
  // Restored and merged bags may hold two keys for a single physical variant.
  const quantities = new Map();
  for (const item of items) {
    const sku = physicalSku(item);
    if (!sku) return false;
    const total = (quantities.get(sku) || 0) + Number(item.quantity);
    if (total > 99) return false;
    quantities.set(sku, total);
  }
  return true;
}

export const requiresNonCodCheckout = (items) =>
  Array.isArray(items) && items.some((item) => !isPhysicalCodLine(item));
