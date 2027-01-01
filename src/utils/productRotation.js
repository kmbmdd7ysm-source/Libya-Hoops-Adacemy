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

// Compression contains tanks, tights, shorts and shirts. Balance silhouettes
// even when the whole collection is under the same department.
export function productKind(product) {
  const name = product.name?.en || '';
  if (/long sleeve/i.test(name)) return 'long-sleeves';
  if (/tights/i.test(name)) return 'tights';
  if (/tank|sleeveless/i.test(name)) return 'tanks';
  if (/shorts/i.test(name)) return 'shorts';
  if (/tee|t-shirt/i.test(name)) return 'tees';
  return product.subcategory || product.category || 'other';
}

function mix(tiles, visit) {
  const groups = new Map();
  const ranked = tiles
    .map((tile) => ({
      tile,
      order: score(visit + ':' + tile.product.id),
    }))
    .sort((a, b) => a.order - b.order || a.tile.product.id.localeCompare(b.tile.product.id));
  for (const { tile } of ranked) {
    const kind = productKind(tile.product);
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(tile);
  }

  const result = [];
  const last = new Map();
  while (groups.size) {
    const left = tiles.length - result.length;
    let best = -Infinity;
    let next;
    for (const [kind, group] of groups) {
      const gap = result.length - (last.get(kind) ?? -Infinity);
      // Leave space for plentiful types before running out of other choices.
      const urgent = group.length > 1 && group.length * 2 >= left;
      const priority = gap === 1 ? -1 : urgent ? 6 : !last.has(kind) ? 5 : Math.min(4, gap);
      const weight = priority + score(visit + ':' + result.length + ':' + kind) / 0x100000000;
      if (weight > best) {
        best = weight;
        next = kind;
      }
    }
    const queue = groups.get(next);
    last.set(next, result.length);
    result.push(queue.shift());
    if (!queue.length) groups.delete(next);
  }
  return result;
}

export function rotateProducts(products, visit) {
  const unique = [...new Map(products.map((p) => [p.id, p])).values()];
  return mix(
    unique.map((product) => ({ product })),
    visit,
  ).map((tile) => tile.product);
}

// Matching SKU, price and swatches stay together. Only displayed groups
// participate in the mix, so filtering and stock priority remain authoritative.
export function browseTiles(tiles, visit) {
  const regular = [
    ...mix(
      tiles.filter((tile) => tile.rank === 0),
      visit,
    ),
    ...mix(
      tiles.filter((tile) => tile.rank === 1),
      visit,
    ),
  ];
  const previews = mix(
    tiles.filter((tile) => tile.rank === 2),
    visit,
  );
  if (!previews.length) return regular;
  const count = Math.min(previews.length, Math.max(1, Math.floor(regular.length / 7)));
  const stride = Math.floor(regular.length / count);
  const start = Math.min(6, stride);
  const first = start + (score(visit + ':offset') % Math.min(4, stride - start + 1));
  const used = new Set();
  for (let i = 0; i < count; i++) {
    const index = first + i * (stride + 1);
    const neighbors = regular
      .slice(Math.max(0, index - 2), index + 2)
      .map((tile) => productKind(tile.product));
    const match = previews.findIndex(
      ({ product }) => !neighbors.includes(productKind(product)) && !used.has(productKind(product)),
    );
    const [preview] = previews.splice(Math.max(0, match), 1);
    used.add(productKind(preview.product));
    regular.splice(index, 0, preview);
  }
  return regular;
}
