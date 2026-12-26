// Older catalogs carry complete, unrestricted price tables. A restricted
// catalog must name a nonempty, unambiguous subset of those same periods.
export function validTrainingPeriods(periods, tiers) {
  return (
    periods === undefined ||
    (Array.isArray(periods) &&
      periods.length > 0 &&
      new Set(periods).size === periods.length &&
      periods.every((period) => typeof period === 'string' && Object.hasOwn(tiers, period)))
  );
}

// The program + period form an immutable order identity. Price is a quote to
// verify centrally, never part of the key used to recover a persisted order.
export function trainingOrderLine(item) {
  const id = item?.productId;
  const period = item?.purchaseOption ?? 'standard';
  const price = item?.unitPrice;
  if (
    item?.type !== 'training' ||
    item.fulfillmentType !== 'digital_training' ||
    (item.fulfillment_type != null && item.fulfillment_type !== 'digital_training') ||
    item.quantity !== 1 ||
    item.registrationId != null ||
    item.eventPublicId != null ||
    (item.sku != null && item.sku !== '') ||
    typeof id !== 'string' ||
    !/^ot\d{1,35}$/.test(id) ||
    (item.id != null && item.id !== id) ||
    typeof period !== 'string' ||
    !/^[a-z]+(?:-[a-z]+)*$/.test(period) ||
    !['string', 'number'].includes(typeof price) ||
    !/^\d{1,16}(?:\.\d{1,4})?$/.test(String(price)) ||
    !(Number(price) > 0)
  )
    return null;
  const programPublicId = 'LHA-ONLINE-' + id.toUpperCase();
  const sku = programPublicId + ':' + period.toUpperCase();
  if (sku.length > 80) return null;
  const revision = item.publicationRevision;
  if (
    revision !== undefined &&
    (!/^ot9\d{12}$/.test(id) || !Number.isSafeInteger(revision) || revision < 1)
  )
    return null;
  return {
    sku,
    programPublicId,
    period,
    quantity: 1,
    expectedUnitPrice: String(price),
    ...(revision ? { expectedRevision: revision } : {}),
  };
}
