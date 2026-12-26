import { it, expect } from 'vitest';
import { managedProgram } from '../src/utils/managedTraining';
import { managedFields } from '../src/utils/managedOptions';
import { trainingPrice } from '../src/utils/cartLines';
import { canSubmitCodCart } from '../src/utils/commerceGuard';
import { trainingOption, trainingSelection } from '../src/data/trainingDiscovery';
const id = 'ot9000000000001';
const publicId = 'LHA-ONLINE-' + id.toUpperCase();
const season = { period: 'option-c', durationDays: 90, price: 39.95 };
const tiers = { standard: 18, 'option-c': 39.95 };
const publication = {
  revision: 3,
  nameAr: 'تسديد',
  nameEn: 'Shooting',
  eligibility: 'All ages',
  eligibilityAr: 'كل الأعمار',
  durationDays: 30,
  coverImage: '/api/center-vision-inventory?image=t-' + 'a'.repeat(64),
  options: [season],
};
const feed = (extra = {}) =>
  new Map([[publicId, { publicId, publication, tiers, price: 18, currency: 'USD', ...extra }]]);
it('sells the chosen reviewed period and binds its local quote to the edition', () => {
  const o = feed(),
    program = managedProgram(id, o);
  expect(program.coverImage).toBe(publication.coverImage);
  expect(program.description.ar).toBe(publication.eligibilityAr);
  expect(trainingSelection(program, trainingOption(program, season.period))).toMatchObject({
    duration: { en: '90 days' },
    price: 39.95,
  });
  const item = {
    type: 'training',
    id,
    key: 'training:' + id + ':option-c',
    quantity: 1,
    price: 39.95,
    purchaseOption: 'option-c',
    publicationRevision: 3,
  };
  expect(trainingPrice(item, o)).toBe(39.95);
  expect(canSubmitCodCart([item], 'LY', o)).toBe(true);
  expect(canSubmitCodCart([{ ...item, price: 18 }], 'LY', o)).toBe(false);
  expect(trainingPrice(item, feed({ availablePeriods: ['standard'] }))).toBeNull();
  expect(trainingPrice(item, feed({ publication: { ...publication, revision: 4 } }))).toBeNull();
  expect(
    managedFields({ ...publication, options: [{ ...season, private: 'no' }] }, tiers).options,
  ).toEqual([season]);
});
it('fails closed on foreign covers, ambiguous schedules, price discrepancies and unreviewed text', () => {
  for (const change of [
    { eligibilityAr: 'no' },
    { eligibilityAr: '<>ع' },
    { eligibilityAr: 2 },
    { eligibilityAr: 'ع'.repeat(241) },
    { eligibility: 'ع' },
    { coverImage: 'https://example.org' },
    { coverImage: 43 },
    { options: null },
    { options: Array(7).fill(season) },
    ...[
      null,
      { period: 'monthly' },
      { price: 0 },
      { price: 39.958 },
      { price: 20 },
      { price: 1e9 },
      { price: null },
      { durationDays: 0 },
      { durationDays: 1.3 },
      { durationDays: 3651 },
      { durationDays: 30 },
    ].map((delta) => ({ options: [delta ? { ...season, ...delta } : null] })),
  ]) {
    expect(managedProgram(id, feed({ publication: { ...publication, ...change } }))).toBeNull();
  }
  const duplicate = feed({
    tiers: { ...tiers, 'option-d': 20 },
    publication: { ...publication, options: [season, season] },
  });
  expect(managedProgram(id, duplicate)).toBeNull();
});
