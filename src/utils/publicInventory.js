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
    variants.push({ sku: row.sku, available: row.available });
  }
  return { authority: 'center-vision', variants };
}
