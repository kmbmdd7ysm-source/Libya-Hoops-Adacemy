import { onlineTraining } from '../data/onlineTraining';
import { withTrainingOffer } from '../services/trainingOffers';
import { FULFILLMENT_TYPES } from './fulfillment';
import { trainingOrderLine } from './trainingLine.js';
import { canonicalVariantSku } from './variantSku.js';

// Match the gateway's integer format, including historical quantities stored as digits.
function physicalSku(item) {
  if (
    item?.type !== 'product' ||
    item.registrationId != null ||
    item.eventPublicId != null ||
    item.programPublicId != null ||
    item.purchaseOption != null ||
    (item.fulfillmentType != null && item.fulfillmentType !== FULFILLMENT_TYPES.PHYSICAL) ||
    (item.fulfillment_type != null && item.fulfillment_type !== FULFILLMENT_TYPES.PHYSICAL) ||
    typeof item.sku !== 'string'
  )
    return null;
  const sku = canonicalVariantSku(item.sku.toUpperCase());
  const raw = item.quantity;
  const quantity = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  return !sku.startsWith('LHA-ONLINE-') &&
    /^[A-Z0-9][A-Z0-9._:-]{0,79}$/.test(sku) &&
    Number.isInteger(quantity) &&
    quantity >= 1 &&
    quantity <= 99
    ? sku
    : null;
}

export const isPhysicalCodLine = (item) => physicalSku(item) !== null;

// Resolve against the current catalog, never the default/first option for a
// restored line. A missing or unknown tier must not buy a different duration.
export function isCashTrainingPlan(id, option, price, offers) {
  const program = onlineTraining.find((entry) => entry.id === id && entry.available === true);
  if (
    !program ||
    !(offers instanceof Map) ||
    typeof price !== 'number' ||
    !/^\d+(?:\.\d{1,4})?$/.test(String(price)) ||
    price <= 0
  )
    return false;
  const current = withTrainingOffer(program, offers);
  if (!current.centralOffer) return false;
  if (current.purchaseOptions?.length)
    return current.purchaseOptions.some((tier) => tier.id === option && tier.price === price);
  return (
    option == null &&
    current.price === price &&
    offers.get('LHA-ONLINE-' + id.toUpperCase()).tiers?.standard === price
  );
}

function isCashTrainingLine(item, offers) {
  const line = trainingOrderLine({
    ...item,
    productId: item.id,
    unitPrice: item.price,
    // Restored lines may predate the explicit fulfillment field.
    fulfillmentType: item.fulfillmentType ?? FULFILLMENT_TYPES.DIGITAL_TRAINING,
  });
  return Boolean(line) && isCashTrainingPlan(item.id, item.purchaseOption, item.price, offers);
}

// Pass offers only after an explicit cash grant for training from Center Vision.
export function canSubmitCodCart(items, countryCode, trainingOffers) {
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
  const programs = new Set();
  for (const item of items) {
    if (item?.type === 'training') {
      if (programs.has(item.id) || !isCashTrainingLine(item, trainingOffers)) return false;
      programs.add(item.id);
      continue;
    }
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
