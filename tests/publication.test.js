import { it, expect } from 'vitest';
import { reconcilePublication, storefrontPublication } from '../scripts/check-publication.mjs';

function fixture() {
  const local = storefrontPublication();
  const inventory = {
    authority: 'center-vision',
    variants: local.variants.map((v) => ({ ...v, available: 0 })),
  };
  const offers = local.programs.map(({ publicId, periods }) => ({
    publicId,
    tiers: Object.fromEntries(periods.map((p, i) => [p, i + 1])),
    currency: 'USD',
    price: 1,
  }));
  return { inventory, offers };
}

it('matches all enabled SKUs and training periods, including a sold-out product', () => {
  const data = fixture();
  expect(reconcilePublication(data)).toMatchObject({
    storeVariants: 154,
    storePrograms: 10,
    issues: [],
  });
  expect(data.offers.flatMap((v) => Object.keys(v.tiers))).toHaveLength(15);
  const [program] = data.offers;
  const saved = structuredClone(data);
  data.offers.shift();
  expect(reconcilePublication(data).issues).toEqual([
    { publicId: program.publicId, reason: 'unavailable-or-unpublished' },
  ]);
  data.offers.unshift(program);
  expect(data).toEqual(saved);
  expect(reconcilePublication(data).issues).toEqual([]);
});
it('distinguishes central-only sizes, bad mappings and missing periods without mutating the catalog', () => {
  const data = fixture();
  const { inventory, offers } = data;
  inventory.variants[0].size = 'other';
  inventory.variants.push({ sku: 'simulated-new', available: 5 });
  delete offers[0].tiers.annual;
  offers[2].currency = 'LYD';
  const before = structuredClone(data);
  expect(reconcilePublication(data).issues.map((row) => row.reason)).toEqual([
    'size',
    'central-only',
    'period-mismatch',
    'invalid-offer',
  ]);
  expect(data).toEqual(before);
});
it('rejects missing authority and repeated keys instead of accepting the last value', () => {
  const data = fixture();
  data.offers.push(data.offers[0]);
  expect(() => reconcilePublication(data)).toThrow('ambiguous');
  data.inventory.authority = 'not-enabled';
  expect(() => reconcilePublication(data)).toThrow('Inactive');
});
