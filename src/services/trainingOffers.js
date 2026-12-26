import { publicTrainingListing } from '../utils/managedOptions';
import { validTrainingPeriods } from '../utils/trainingLine';
import { useCommerceSetting } from '../hooks/useCommerceSetting';

import { commerceRefreshMs, currentCommerceSetting } from './commerceSettings';

const isPrice = (amount) =>
  typeof amount === 'number' &&
  amount > 0 &&
  Number.isSafeInteger(Math.round(amount * 100)) &&
  Number(amount.toFixed(4)) === amount;

function parseOffers(data) {
  if (!Array.isArray(data?.offers)) return null;
  const offers = new Map();
  for (const offer of data.offers) {
    if (typeof offer?.publicId !== 'string') continue;
    // Ambiguous prices must not depend on the order of the response.
    offers.set(offer.publicId, offers.has(offer.publicId) ? null : offer);
  }
  return offers;
}
export function useTrainingOffers(enabled = true, onPending) {
  return useCommerceSetting(
    'training-offers',
    parseOffers,
    null,
    enabled,
    commerceRefreshMs,
    onPending,
  );
}

export function withTrainingListing(program, offers) {
  const id = 'LHA-ONLINE-' + program.id.toUpperCase();
  const offer = currentCommerceSetting(offers) ? offers?.get(id) : null;
  const entry = offer?.publicId === id && publicTrainingListing(id, offer.listing);
  if (!entry) return program;
  const description = { ar: entry.descriptionAr, en: entry.descriptionEn };
  return {
    ...program,
    title: { ar: entry.nameAr, en: entry.nameEn },
    coverImage: entry.coverImage,
    description,
    marketingCaption: description,
  };
}

export function withTrainingOffer(program, offers) {
  if (!program || !/^ot\d+$/i.test(program.id) || program.available === false) return program;
  const offer = currentCommerceSetting(offers)
    ? offers?.get('LHA-ONLINE-' + program.id.toUpperCase())
    : null;
  const options = program.purchaseOptions;
  const valid = Boolean(
    offer &&
    offer.currency === 'USD' &&
    isPrice(offer.price) &&
    validTrainingPeriods(offer.availablePeriods, offer.tiers ?? {}) &&
    (options?.length
      ? options.every((option) => isPrice(offer.tiers?.[option.id]))
      : !offer.tiers || offer.tiers.standard === offer.price),
  );
  // Center deliberately returns the current prices of all periods, including
  // temporarily unavailable ones. Eligibility remains a separate decision in
  // isQuotedTrainingPlan. Never substitute a sample price for a missing quote.
  const price = valid ? offer.price : null;
  return {
    ...withTrainingListing(program, offers),
    price,
    centralOffer: valid,
    ...(program.compareAt && price !== program.price ? { compareAt: null } : {}),
    ...(options
      ? {
          purchaseOptions: options.map((option) => {
            const quote = valid ? offer.tiers[option.id] : null;
            return {
              ...option,
              price: quote,
              ...(option.compareAt && quote !== option.price ? { compareAt: null } : {}),
            };
          }),
        }
      : {}),
  };
}
