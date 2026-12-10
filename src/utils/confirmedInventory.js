// A missing, duplicate, or invalid provider row is unknown, not zero.
export function toConfirmedInventory(data) {
  if (data?.authority !== 'center-vision' || !Array.isArray(data.variants)) return null;
  const counts = new Map();
  for (const row of data.variants) {
    if (typeof row?.sku !== 'string' || !row.sku.trim()) continue;
    const quantity =
      !counts.has(row.sku) && Number.isSafeInteger(row.available) && row.available >= 0
        ? row.available
        : null;
    counts.set(row.sku, quantity);
  }
  return Object.fromEntries(counts);
}

export function confirmedQuantity(variant, inventory) {
  if (!variant || !inventory || !Object.hasOwn(inventory, variant.sku)) return null;
  return inventory[variant.sku];
}

export function summarizeConfirmedInventory(variants, inventory) {
  const counts = variants.map((variant) => confirmedQuantity(variant, inventory));
  const total =
    counts.length > 0 && counts.every((count) => count !== null)
      ? counts.reduce((sum, count) => sum + count, 0)
      : null;
  return {
    total,
    availability: counts.some((count) => count > 0) ? 'InStock' : total === 0 ? 'OutOfStock' : null,
  };
}
