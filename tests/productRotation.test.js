import { expect, it } from 'vitest';
import { products } from '../src/data/products';
import { isUpcoming } from '../src/data/collectionState';
import { browseTiles, rotateProducts, productKind } from '../src/utils/productRotation';

const tiles = Object.freeze(
  products.map((product) => ({
    product,
    color: product.colors[0].key,
    rank: isUpcoming(product) ? 2 : 0,
  })),
);

it('rotates the initial shelf and the preview sample but keeps each visit stable', () => {
  const leaders = new Set();
  const samples = new Set();
  const gear = products.filter((p) => !isUpcoming(p));
  for (let n = 0; n < 100; n++) {
    const key = 'visit' + n;
    const cards = browseTiles(tiles, key);
    expect(browseTiles([...tiles].reverse(), key)).toEqual(cards);
    const positions = cards.flatMap((tile, i) => (tile.rank === 2 ? [i] : []));
    expect(positions).toHaveLength(2);
    expect(positions[0]).toBeGreaterThanOrEqual(6);
    expect(positions[1] - positions[0]).toBeGreaterThanOrEqual(7);
    expect(cards.filter((tile) => tile.rank === 0)).toHaveLength(gear.length);
    for (const pos of positions) samples.add(cards[pos].product.id);
    leaders.add(rotateProducts(gear, key)[0].id);
  }
  expect(leaders.size).toBeGreaterThan(5);
  expect(samples.size).toBeGreaterThan(4);
});

it('keeps complete color tiles, in-stock priority and a single upcoming-only preview', () => {
  const previews = tiles.filter((tile) => tile.rank === 2);
  const sold = { ...tiles[0], rank: 1 };
  const available = { ...tiles[0], color: 'white', rank: 0 };
  expect(browseTiles([], 'page')).toEqual([]);
  expect(browseTiles(previews, 'page')).toHaveLength(1);
  expect(browseTiles([sold, available], 'page')).toEqual([available, sold]);
});

it('mixes different cuts in both the first row and the entire academy collection', () => {
  const gear = tiles.filter((t) => t.rank === 0).map((t) => t.product);
  for (let n = 0; n < 100; n++) {
    const sorted = rotateProducts([...gear, ...gear], 'look-' + n);
    expect(sorted).toHaveLength(gear.length);
    const kinds = sorted.map(productKind);
    expect(new Set(kinds.slice(0, 4)).size).toBe(4);
    expect(new Set(kinds.slice(0, 8)).size).toBeGreaterThanOrEqual(6);
    expect(kinds.some((kind, i) => kind === kinds[i - 1])).toBe(false);
  }
});
