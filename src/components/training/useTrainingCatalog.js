import { useState } from 'react';
import { useTrainingOffers } from '../../services/trainingOffers';
import {
  bankTransferEnabled,
  hostedPaymentMethod,
  isTrainingCashConfigured,
  isPaymentsConfigured,
  usePaymentSettings,
} from '../../utils/payments';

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

// The catalog can offer a plan before location resolves. Checkout still
// requires an actual supported destination before selecting a method.
export function canChoosePlan(payment, country, currency) {
  if (!country)
    return (
      isPaymentsConfigured(payment.methods) ||
      isTrainingCashConfigured(payment, 'LY') ||
      bankTransferEnabled(payment, 'LY')
    );
  return (
    Boolean(hostedPaymentMethod(payment.methods, country, currency)) ||
    isTrainingCashConfigured(payment, country) ||
    bankTransferEnabled(payment, country)
  );
}
