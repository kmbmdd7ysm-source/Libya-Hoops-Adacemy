export const FULFILLMENT_TYPES = Object.freeze({
  PHYSICAL: 'physical',
  DIGITAL_TRAINING: 'digital_training',
  EVENT_REGISTRATION: 'event_registration',
});

export function getCartItemFulfillmentType(item) {
  const explicit = String(item?.fulfillmentType || item?.fulfillment_type || '').toLowerCase();
  if (/** @type {readonly string[]} */ (Object.values(FULFILLMENT_TYPES)).includes(explicit))
    return explicit;
  if (item?.type === 'product') return FULFILLMENT_TYPES.PHYSICAL;
  if (item?.type === 'training') return FULFILLMENT_TYPES.DIGITAL_TRAINING;
  if (item?.type === 'event') return FULFILLMENT_TYPES.EVENT_REGISTRATION;
  return FULFILLMENT_TYPES.PHYSICAL;
}

export function requiresPhysicalShipping(item) {
  return getCartItemFulfillmentType(item) === FULFILLMENT_TYPES.PHYSICAL;
}

export function cartRequiresPhysicalShipping(items) {
  return Array.isArray(items) && items.some(requiresPhysicalShipping);
}
