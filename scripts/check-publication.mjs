import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { products } from '../src/data/products.js';
import { onlineTraining } from '../src/data/onlineTraining.js';
import { validTrainingPeriods } from '../src/utils/trainingLine.js';

// Offline comparison only. The input is a sanitized Center Vision public snapshot.
// A difference is an operations review, never an instruction to create or retire stock.
const enabled = (row) => row.available !== false && !row.comingSoon;
export function storefrontPublication(catalog = products, courses = onlineTraining) {
  const variants = catalog
    .filter(enabled)
    .flatMap((product) =>
      product.variants.map(({ sku, color, size }) => ({ sku, color, size, product: product.id })),
    );
  const programs = courses.filter(enabled).map(({ id, purchaseOptions }) => ({
    publicId: 'LHA-ONLINE-' + id.toUpperCase(),
    periods: purchaseOptions?.map((option) => option.id) ?? ['standard'],
  }));
  return { variants, programs };
}

function index(rows, key) {
  if (!Array.isArray(rows)) throw new Error('Missing publication list');
  const result = new Map();
  for (const row of rows) {
    const id = row?.[key];
    if (typeof id !== 'string' || !id.trim() || result.has(id))
      throw new Error('Invalid or ambiguous ' + key);
    result.set(id, row);
  }
  return result;
}
const price = (n) =>
  typeof n === 'number' &&
  n > 0 &&
  /^\d{1,16}(?:\.\d{1,4})?$/.test(String(n)) &&
  Number.isSafeInteger(Math.round(n * 10000));

export function reconcilePublication({ inventory, offers }, expected = storefrontPublication()) {
  if (inventory?.authority !== 'center-vision') throw new Error('Inactive inventory');
  const stock = index(inventory.variants, 'sku');
  const online = index(offers, 'publicId');
  const variants = index(expected.variants, 'sku');
  const programs = index(expected.programs, 'publicId');
  const issues = [];
  for (const [sku, item] of stock) {
    const local = variants.get(sku);
    if (!local) issues.push({ sku, reason: 'central-only' });
    if (
      !Number.isSafeInteger(item.available) ||
      item.available < 0 ||
      (item.price !== undefined && !price(item.price))
    )
      issues.push({ sku, reason: 'invalid-balance-or-price' });
    for (const attribute of ['color', 'size']) {
      if (local && Object.hasOwn(item, attribute) && local[attribute] !== item[attribute])
        issues.push({ sku, reason: attribute });
    }
  }
  for (const sku of variants.keys())
    if (!stock.has(sku)) issues.push({ sku, reason: 'storefront-only' });
  for (const [publicId, offer] of online) {
    const program = programs.get(publicId);
    if (!program) issues.push({ publicId, reason: 'central-only' });
    const tiers = offer.tiers;
    if (
      offer.currency !== 'USD' ||
      !price(offer.price) ||
      !tiers ||
      typeof tiers !== 'object' ||
      Array.isArray(tiers) ||
      !Object.keys(tiers).length ||
      !Object.values(tiers).every(price) ||
      !validTrainingPeriods(offer.availablePeriods, tiers)
    ) {
      issues.push({ publicId, reason: 'invalid-offer' });
    } else if (
      program &&
      (program.periods.some((period) => !Object.hasOwn(tiers, period)) ||
        Object.keys(tiers).some((period) => !program.periods.includes(period)) ||
        tiers[program.periods[0]] !== offer.price)
    )
      issues.push({ publicId, reason: 'period-mismatch' });
  }
  for (const publicId of programs.keys())
    if (!online.has(publicId)) issues.push({ publicId, reason: 'unavailable-or-unpublished' });
  return {
    storeVariants: variants.size,
    centralVariants: stock.size,
    storePrograms: programs.size,
    centralOffers: online.size,
    issues,
  };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = reconcilePublication(JSON.parse(await readFile(process.argv[2], 'utf8')));
  console.log(JSON.stringify(result, null, 2));
  if (result.issues.length) process.exitCode = 1;
}
