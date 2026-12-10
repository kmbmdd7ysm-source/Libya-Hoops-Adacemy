import { useEffect, useState } from 'react';

export function useTrainingOffers() {
  const [offers, setOffers] = useState(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/api/commerce-settings?view=training-offers', { credentials:'same-origin', redirect:'error', cache:'no-store', signal:ctrl.signal })
      .then(async response => {
        if (!response.ok) return;
        const result = await response.json();
        if (!ctrl.signal.aborted && Array.isArray(result.offers)) {
          setOffers(new Map(result.offers.map(offer => [offer.publicId, offer])));
        }
      }).catch(() => {});
    return () => ctrl.abort();
  }, []);
  return offers;
}

export function withTrainingOffer(program, offers) {
  if (!program || !/^ot\d+$/i.test(program.id) || program.available === false) return program;
  const offer = offers?.get('LHA-ONLINE-' + program.id.toUpperCase());
  if (!offer || offer.currency !== 'USD' || !Number.isFinite(offer.price)) return { ...program, centralOffer: false };
  const options = program.purchaseOptions;
  if (options?.some(option => !Number.isFinite(offer.tiers?.[option.id]))) return { ...program, centralOffer: false };
  return { ...program, price:offer.price, centralOffer: true,
    ...(options ? { purchaseOptions: options.map(option => ({ ...option, price:offer.tiers[option.id] })) } : {}) };
}
