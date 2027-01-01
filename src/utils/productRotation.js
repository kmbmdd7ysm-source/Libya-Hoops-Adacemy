// A reload starts a new rotation. A history entry keeps its order on Back,
// even if inventory arrives in a different order or the customer changes language.
export const rotationId = Math.floor(Math.random() * 0x100000000);

function score(key) {
  let hash = rotationId;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  // Mix the final digits as well (many product IDs differ only in their suffix).
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

export function rotateProducts(products, visit) {
  return products
    .map((product) => ({ product, order: score(visit + ':' + product.id) }))
    .sort((a, b) => a.order - b.order || a.product.id.localeCompare(b.product.id))
    .map(({ product }) => product);
}

// Rank only complete cards. The matching SKU, price and swatches travel together.
export function browseTiles(tiles, visit) {
  const ordered = tiles
    .map((tile) => ({
      tile,
      order: score(visit + ':' + tile.product.id + ':' + tile.color),
    }))
    .sort((a, b) => a.tile.rank - b.tile.rank || a.order - b.order);
  const regular = [];
  const previews = [];
  for (const { tile } of ordered) (tile.rank === 2 ? previews : regular).push(tile);
  if (!previews.length) return regular;
  // Rotate excess previews out of discovery instead of clustering them at the end.
  const count = Math.min(previews.length, Math.max(1, Math.floor(regular.length / 7)));
  const stride = Math.floor(regular.length / count);
  const start = Math.min(6, stride);
  const first = start + (score(visit + ':offset') % Math.min(4, stride - start + 1));
  for (let i = count - 1; i >= 0; i--) regular.splice(first + i * stride, 0, previews[i]);
  return regular;
}
