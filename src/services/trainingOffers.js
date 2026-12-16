import { useCommerceSetting } from '../hooks/useCommerceSetting';

const REFRESH_MS = 120_000;
const MAX_AGE_MS = REFRESH_MS + 10_000;
// A response and its timestamp have the same lifetime. Never persist a
// server quote or lend its freshness to another response.
const receivedAt = new WeakMap();

const isPrice = (amount) =>
  typeof amount === 'number' && amount >= 0 && Number.isSafeInteger(Math.round(amount * 100));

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
  const offer =
    received != null && Date.now() - received >= MAX_AGE_MS
      ? null
      : offers?.get('LHA-ONLINE-' + program.id.toUpperCase());
  if (!offer || offer.currency !== 'USD' || !isPrice(offer.price))
    return { ...program, centralOffer: false };
  const options = program.purchaseOptions;
  if (options?.some((option) => !isPrice(offer.tiers?.[option.id])))
    return { ...program, centralOffer: false };
  return {
    ...program,
    price: offer.price,
    centralOffer: true,
    ...(options
      ? { purchaseOptions: options.map((option) => ({ ...option, price: offer.tiers[option.id] })) }
      : {}),
  };
}
