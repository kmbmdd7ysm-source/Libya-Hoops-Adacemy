import { getAddressRequirements } from '../data/countries';
import { SHIPPING_MESSAGES } from '../config/shipping';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const blank = (v) => typeof v !== 'string' || !v.trim();

export function checkoutEmailMatches(email, user) {
  return (
    typeof email === 'string' &&
    EMAIL_RE.test(email.trim()) &&
    (!user ||
      (typeof user.email === 'string' &&
        email.trim().toLowerCase() === user.email.trim().toLowerCase()))
  );
}

// Re-evaluate an explicit draft against its own destination and current grant.
// A restored choice of payment method is never evidence of eligibility.
export function checkoutErrors(
  {
    form,
    user,
    country,
    needsAddress,
    paymentMethod,
    cashBag,
    currency,
    rateReady,
    hasPhysical,
    shippingQuoteRequired,
    agree,
  },
  { t, pick, lang },
) {
  const e = {};
  const addressRequirements = getAddressRequirements(country);
  if (!checkoutEmailMatches(form.email, user)) e.email = t.checkout.emailError;
  if (needsAddress) {
    ['firstName', 'lastName', 'address', 'city'].forEach((k) => {
      if (blank(form[k])) e[k] = t.checkout.requiredError;
    });
    if (!addressRequirements) e.country = lang === 'ar' ? 'الدولة غير صالحة.' : 'Invalid country.';
    if (addressRequirements?.regionRequired && blank(form.state))
      e.state = t.checkout.requiredError;
    if (addressRequirements?.postalCodeRequired && blank(form.postal))
      e.postal = t.checkout.requiredError;
  }
  if (paymentMethod === 'cash' && (!cashBag || country !== 'LY')) {
    e.payment = pick({
      en: 'Cash payment requires eligible items and an address in Libya.',
      ar: 'يتطلب الدفع النقدي عناصر مؤهلة وعنوانًا داخل ليبيا.',
    });
  }
  if (!rateReady && (currency === 'LYD' || hasPhysical)) {
    e.shipping =
      lang === 'ar'
        ? 'تعذر تحميل سعر الصرف الموثوق. حاول مرة أخرى.'
        : 'Trusted exchange rate is unavailable. Please try again.';
  }
  if (shippingQuoteRequired) {
    e.shipping = pick(SHIPPING_MESSAGES.quoteRequired);
  }
  if (!agree) e.agree = t.checkout.termsError;

  return e;
}
