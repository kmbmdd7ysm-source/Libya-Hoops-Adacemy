import { it, expect } from 'vitest';
import { publicInventory, rememberEditions } from '../src/utils/publicInventory';
import { storeCatalog } from '../src/utils/storeCatalog';
import { getSearchSuggestions, searchSite } from '../src/utils/search';
import { products } from '../src/data/products';
import { managedPrograms, managedProgram } from '../src/utils/managedTraining';
import { trackCommerceSetting } from '../src/services/commerceSettings';
import { trainingPrice } from '../src/utils/cartLines';
import { canSubmitCodCart } from '../src/utils/commerceGuard';
import { normalizeLines } from '../server/local-order';
import { rememberCashAttempt, readJournal } from '../src/services/cashJournal';

const option = { sku: 'LHA-CV-NEXT-RED-M', color: 'red', size: 'M' };
const fields = {
  nameAr: 'القميص',
  nameEn: 'Modern top',
  descriptionAr: 'أحمر',
  descriptionEn: 'Red',
  image: '/images/products/red.webp',
  category: 'clothing',
  subcategory: 'tops',
};
const page = { slug: 'lha-cv-next', fields, variants: [option] };
const stock = { sku: option.sku, available: 3, price: 29 };
const original = { sku: products[0].variants[0].sku, price: 22, available: 2 };
const feed = (editions, variants = [stock, original]) =>
  publicInventory({ authority: 'center-vision', variants, editions });

it('joins reviewed copy and quantities by approved SKU without editing baked product records or exposing private fields', () => {
  const view = feed([
    { ...page, fields: { ...fields, cost: 1 }, internal: 'staff' },
    { slug: products[0].slug, fields, variants: [] },
  ]);
  expect(view.editions[0]).toEqual(page);
  const snapshot = {};
  rememberEditions(snapshot, view);
  const goods = storeCatalog(snapshot);
  expect(storeCatalog(snapshot)).toBe(goods);
  expect(goods.at(-1)).toMatchObject({
    name: { en: fields.nameEn },
    id: page.slug,
    price: 29,
    variants: [{ ...option, stock: 0 }],
  });
  expect(goods[0].name.ar).toBe(fields.nameAr);
  expect(goods[0].variants).toBe(products[0].variants);
  expect(storeCatalog({})).toBe(products);
  expect(products[0].name.en).not.toEqual(fields.nameEn);
  expect(searchSite('Modern top', 999, {}, { goods }).products).toHaveLength(2);
  expect(getSearchSuggestions('Modern top', 8, { goods }).map((x) => x.to)).toContain(
    '/products/' + page.slug,
  );
  const noCatalog = {};
  rememberEditions(noCatalog, feed(null));
  expect(storeCatalog(noCatalog)).toBe(products);
  const noScope = {};
  rememberEditions(
    noScope,
    feed(
      [
        { ...page, fields: { ...fields, subcategory: 'unknown' } },
        { slug: products[0].slug, fields, variants: [] },
      ],
      [stock],
    ),
  );
  expect(storeCatalog(noScope)).toEqual(products);
});

it('ignores malformed overlays while preserving legitimate stock and denying arbitrary images or missing prices', () => {
  for (const bad of [
    null,
    { slug: 'A' },
    { slug: 'a'.repeat(71) },
    { slug: 'slug' },
    { ...page, variants: [] },
    { ...page, variants: [null] },
    { ...page, variants: [option, option] },
    ...[
      { sku: 'ORIGINAL' },
      { sku: 'LHA-CV-UNKNOWN' },
      { size: 'unknown' },
      { color: 'purple' },
    ].map((patch) => ({ ...page, variants: [{ ...option, ...patch }] })),
    ...[
      { nameAr: null },
      { nameEn: ' ' },
      { descriptionAr: 'x'.repeat(901) },
      { descriptionEn: '<b>' },
      { category: 'no' },
      { subcategory: '' },
      { image: null },
      { image: 'x'.repeat(181) },
      { image: 'https://other.test/a.webp' },
    ].map((patch) => ({ ...page, fields: { ...fields, ...patch } })),
    { ...page, variants: null },
    { ...page, variants: new Array(61).fill(option) },
  ]) {
    expect(feed([bad])).toEqual({ authority: 'center-vision', variants: [stock, original] });
  }
  expect(feed([page, page]).editions).toBeUndefined();
  expect(feed(new Array(101).fill(page)).editions).toBeUndefined();
  const second = { ...option, sku: 'LHA-CV-TOP2' };
  expect(
    feed([{ ...page, variants: [option, second] }], [stock, { ...stock, sku: second.sku }])
      .editions,
  ).toBeUndefined();
});

const id = 'ot9000000000001',
  publicId = 'LHA-ONLINE-' + id.toUpperCase();
const publication = {
  revision: 4,
  durationDays: 28,
  nameEn: 'Advanced drills',
  nameAr: 'تدريبات',
  eligibility: 'All levels',
};
const offer = { publicId, price: 27, currency: 'USD', tiers: { standard: 27 }, publication };
const map = (data = offer) => new Map([[publicId, data]]);
const item = {
  type: 'training',
  id,
  key: 'training:' + id,
  quantity: 1,
  price: 27,
  publicationRevision: 4,
};
it('lists only eligible public data, binds both the bag and cash receipt to the original published edition', () => {
  const offers = map({
    ...offer,
    publication: { ...publication, materialAr: 'private', contentReference: 'abc' },
  });
  const programs = managedPrograms(offers);
  expect(programs).toHaveLength(1);
  expect(programs[0]).toMatchObject({
    id,
    slug: id,
    duration: { en: '4 weeks' },
    title: { ar: 'تدريبات' },
  });
  expect(JSON.stringify(programs)).not.toContain('private');
  expect(searchSite('تدريبات', 999, {}, { programs }).training).toEqual(programs);
  expect(canSubmitCodCart([item], 'LY', offers)).toBe(true);
  expect(trainingPrice(item, offers)).toBe(27);
  const changed = map({ ...offer, publication: { ...publication, revision: 5 } });
  expect(trainingPrice(item, changed)).toBe(null);
  expect(canSubmitCodCart([item], 'LY', changed)).toBe(false);
  rememberCashAttempt({ scope: 'test', id: 'id', signature: 's', intent: 'intent' }, [item], 27, 0);
  const lines = readJournal('test')[0].lines;
  expect(normalizeLines({ items: lines }).lines[0]).toMatchObject({
    expectedRevision: 4,
    programPublicId: publicId,
  });
  expect(() => normalizeLines({ items: [{ ...lines[0], publicationRevision: -1 }] })).toThrow(
    'invalid_training_line',
  );
  trackCommerceSetting(offers, 0);
  expect(managedPrograms(offers)).toEqual([]);
});
it('does not synthesize a program from an unapproved identifier, incomplete copy, stale grant, or invalid price', () => {
  expect(managedPrograms(null)).toEqual([]);
  expect(
    managedPrograms(
      new Map([
        ['LHA-ONLINE-OT01', offer],
        [99, offer],
        [publicId, null],
      ]),
    ),
  ).toEqual([]);
  expect(managedProgram('ot999', map())).toBeNull();
  for (const patch of [
    { publicId: 'other' },
    { currency: 'EUR' },
    { price: NaN },
    { price: 0 },
    { tiers: {} },
    { tiers: { standard: 27, extra: 4 } },
    { publication: null },
    ...[
      { nameAr: 'English' },
      { nameEn: 'عربي' },
      { nameEn: ' ' },
      { eligibility: '<s>' },
      { durationDays: 0 },
      { durationDays: 1.5 },
      { durationDays: 3660 },
      { revision: 0 },
      { revision: 0.5 },
    ].map((p) => ({ publication: { ...publication, ...p } })),
  ]) {
    expect(managedPrograms(map({ ...offer, ...patch }))).toEqual([]);
  }
  for (const durationDays of [1, 2, 5, 7, 14, 28, 56, 84, 90])
    expect(
      managedProgram(id, map({ ...offer, publication: { ...publication, durationDays } })).duration
        .ar,
    ).toBeTruthy();
});
it('keeps old feeds readable while rejecting invalid inventory or unknown page aliases', () => {
  expect(publicInventory(null)).toBeNull();
  const empty = { authority: 'not-enabled', variants: [] };
  expect(publicInventory(empty)).toEqual(empty);
  expect(feed([page], [])).toBeNull();
  expect(feed([page], [stock, stock])).toBeNull();
  expect(feed([page], [{ ...stock, price: 0 }])).toBeNull();
  const legacy = { sku: stock.sku, available: 1 };
  expect(feed([page], [legacy])).toEqual({ authority: 'center-vision', variants: [legacy] });
  const snapshot = {};
  rememberEditions(snapshot, feed([{ slug: 'unknown', fields, variants: [] }]));
  expect(storeCatalog(snapshot)).toEqual(products);
});
