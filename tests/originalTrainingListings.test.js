import { afterEach, expect, it, vi } from 'vitest';
import commerce from '../api/commerce-settings';
import { onlineTraining } from '../src/data/onlineTraining';
import { withTrainingListing, withTrainingOffer } from '../src/services/trainingOffers';
import { isQuotedTrainingPlan } from '../src/utils/commerceGuard';
import { publicTrainingListing } from '../src/utils/managedOptions';
import { trackCommerceSetting } from '../src/services/commerceSettings';

const listing = {
  nameAr: 'مهارات السلة',
  nameEn: 'Basketball skills',
  descriptionAr: 'تدريب منزلي',
  descriptionEn: 'At-home training',
  coverImage: '/api/center-vision-inventory?image=t-' + '3'.repeat(64),
  revision: 7,
};
const cards = onlineTraining.filter((p) => p.available);
const base = (program) => ({
  publicId: 'LHA-ONLINE-' + program.id.toUpperCase(),
  currency: 'USD',
  price: program.price,
  tiers: Object.fromEntries(
    (program.purchaseOptions ?? [{ id: 'standard', price: program.price }]).map((o) => [
      o.id,
      o.price,
    ]),
  ),
});

afterEach(() => vi.restoreAllMocks());
it('projects only the reviewed listing, retaining all ten original identities and fifteen price options', async () => {
  const offers = cards.map((p) => ({
    ...base(p),
    listing: {
      ...listing,
      contentReference: 'private',
      price: 1000,
      slug: 'wrong',
      purchaseOptions: [],
    },
  }));
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ offers }));
  const res = { json: vi.fn(), setHeader: vi.fn(), status: vi.fn().mockReturnThis() };
  await commerce({ method: 'GET', query: { view: 'training-offers' } }, res);
  const view = res.json.mock.calls[0][0].offers;
  expect(view).toEqual(cards.map((p) => ({ ...base(p), listing })));
  expect(view).toHaveLength(10);
  expect(view.flatMap((p) => Object.keys(p.tiers))).toHaveLength(15);
  const byId = new Map(view.map((o) => [o.publicId, o]));
  for (const program of cards) {
    const applied = withTrainingOffer(program, byId);
    expect(applied.title).toEqual({ ar: listing.nameAr, en: listing.nameEn });
    expect(applied.description).toEqual({ ar: listing.descriptionAr, en: listing.descriptionEn });
    expect(applied.marketingCaption).toEqual(applied.description);
    expect(applied.coverImage).toBe(listing.coverImage);
    expect(applied.slug).toBe(program.slug);
    expect(applied.id).toBe(program.id);
    expect(applied.revision).toBeUndefined();
    expect(applied.purchaseOptions).toEqual(program.purchaseOptions);
    for (const plan of program.purchaseOptions ?? [{ id: null, price: program.price }]) {
      expect(isQuotedTrainingPlan(program.id, plan.id, plan.price, byId)).toBe(true);
    }
    expect(withTrainingListing(program, null)).toBe(program);
  }
  trackCommerceSetting(byId, 0);
  expect(withTrainingListing(cards[0], byId)).toBe(cards[0]);
});

it('ignores malformed listing data without invalidating or changing a valid quote', async () => {
  const card = cards[0],
    offer = base(card);
  for (const invalid of [
    null,
    { ...listing, revision: 0 },
    { ...listing, revision: 1.5 },
    { ...listing, revision: '2' },
    { ...listing, coverImage: 'https://example.org' },
    { ...listing, coverImage: listing.coverImage.replace('t-', 'g-') },
    { ...listing, nameAr: 'Wrong' },
    { ...listing, nameEn: 'عربي' },
    { ...listing, nameEn: 'A'.repeat(161) },
    { ...listing, descriptionAr: 'English' },
    { ...listing, descriptionEn: '<script>' },
    { ...listing, descriptionAr: 'ع'.repeat(901) },
  ]) {
    const offers = new Map([[offer.publicId, { ...offer, listing: invalid }]]);
    expect(withTrainingListing(card, offers)).toBe(card);
    expect(withTrainingOffer(card, offers).price).toBe(card.price);
  }
  for (const id of ['LHA-ONLINE-OT06', 'LHA-ONLINE-OT9000000000001', 'LHA-ONLINE-OT15', 'OT01'])
    expect(publicTrainingListing(id, listing)).toBeNull();
  const mismatched = new Map([
    [offer.publicId, { ...offer, publicId: 'LHA-ONLINE-OT11', listing }],
  ]);
  expect(withTrainingListing(card, mismatched)).toBe(card);
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({ offers: [{ ...offer, listing: { ...listing, coverImage: null } }] }),
  );
  const res = { json: vi.fn(), setHeader: vi.fn(), status: vi.fn().mockReturnThis() };
  await commerce({ method: 'GET', query: { view: 'training-offers' } }, res);
  expect(res.json).toHaveBeenCalledWith({ offers: [offer] });
});
