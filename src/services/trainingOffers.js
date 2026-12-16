import { validTrainingPeriods } from '../utils/trainingLine';
import { useCommerceSetting } from '../hooks/useCommerceSetting';

const REFRESH_MS = 120_000;
const MAX_AGE_MS = REFRESH_MS + 10_000;
// A response and its timestamp have the same lifetime. Never persist a
// server quote or lend its freshness to another response.
const receivedAt = new WeakMap();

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
  receivedAt.set(offers, Date.now());
  return offers;
}
export function useTrainingOffers(enabled = true) {
  return useCommerceSetting('training-offers', parseOffers, null, enabled, REFRESH_MS);
}

export function withTrainingOffer(program, offers) {
  if (!program || !/^ot\d+$/i.test(program.id) || program.available === false) return program;
  const received = receivedAt.get(offers);
  const age = received == null ? 0 : Date.now() - received;
  const offer =
    age < 0 || age >= MAX_AGE_MS ? null : offers?.get('LHA-ONLINE-' + program.id.toUpperCase());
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
    ...program,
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
