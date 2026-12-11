import { useCommerceSetting } from '../hooks/useCommerceSetting';

const isPrice = (amount) => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0;

function parseOffers(data) {
  if (!Array.isArray(data?.offers)) return null;
  return new Map(
    data.offers
      .filter((offer) => typeof offer?.publicId === 'string')
      .map((offer) => [offer.publicId, offer]),
  );
}
export function useTrainingOffers() {
  return useCommerceSetting('training-offers', parseOffers, null);
}

export function withTrainingOffer(program, offers) {
  if (!program || !/^ot\d+$/i.test(program.id) || program.available === false) return program;
  const offer = offers?.get('LHA-ONLINE-' + program.id.toUpperCase());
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
