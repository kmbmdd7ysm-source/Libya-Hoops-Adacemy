export function publicInventory(data) {
  if (!Array.isArray(data?.variants)) return null;
  if (data.authority === 'not-enabled' && data.variants.length === 0) {
    return { authority: 'not-enabled', variants: [] };
  }
  if (data.authority !== 'center-vision' || data.variants.length === 0) return null;

  const seen = new Set();
  const variants = [];
  for (const row of data.variants) {
    if (
      typeof row?.sku !== 'string' ||
      !row.sku ||
      row.sku !== row.sku.trim() ||
      seen.has(row.sku) ||
      !Number.isSafeInteger(row.available) ||
      row.available < 0
    )
      return null;
    seen.add(row.sku);
    // Older releases do not include prices. Never coerce invalid prices to zero.
    const { sku, available, price } = row;
    if (
      price !== undefined &&
      (typeof price !== 'number' ||
        price <= 0 ||
        !Number.isSafeInteger(Math.round(price * 10000)) ||
        Number(price.toFixed(4)) !== price)
    )
      return null;
    variants.push(price === undefined ? { sku, available } : { sku, available, price });
  }
  return { authority: 'center-vision', variants };
}
