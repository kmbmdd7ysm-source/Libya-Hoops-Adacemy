// Older saved bags use the display sizes S/M and L/XL in these four SKUs.
export function canonicalVariantSku(sku) {
  if (typeof sku !== 'string') return '';
  return sku
    .trim()
    .replace(
      /^(LHA-SOCK-PERF-(?:BL|WH)-)(S\/M|L\/XL)$/,
      (_, prefix, size) => prefix + size.replace('/', ''),
    );
}
