import { useState } from 'react';
import { useTrainingOffers } from '../../services/trainingOffers';
import { usePaymentSettings } from '../../utils/payments';

// Pending describes only the initial read. A failed or withdrawn quote stays unavailable.
export default function useTrainingCatalog() {
  const [offersPending, setOffersPending] = useState(true);
  const [paymentPending, setPaymentPending] = useState(true);
  const offers = useTrainingOffers(true, setOffersPending);
  const payment = usePaymentSettings(setPaymentPending);
  const pricesPending = !offers && offersPending;
  return {
    offers,
    payment,
    pricesPending,
    checking: pricesPending || (paymentPending && !payment.methods.length),
  };
}
