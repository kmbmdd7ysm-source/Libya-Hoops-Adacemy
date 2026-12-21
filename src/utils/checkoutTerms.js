// SHA-256 of the exact bilingual policy source shown at checkout.
export const checkoutTermsVersion =
  'sha256:4c164f6e21575b1084c2dd11fc14c3def351f8a315082db460b7f37f9637c52e';

// #85 tabs can submit the policy they actually displayed during rollout.
// Forward its exact hash, never rewrite old assent to the new document.
const previousTermsVersion =
  'sha256:35d3e34808be1dde134cf0e3c239e6a99344bcb0ce747574f8726480c8de0f88';

export function checkoutTerms(accepted, locale) {
  if (accepted !== true || !['ar', 'en'].includes(locale))
    throw new Error('invalid_checkout_terms');
  return { version: checkoutTermsVersion, accepted, locale };
}

export function validCheckoutTerms(value, locale) {
  return (
    value?.accepted === true &&
    (value.version === checkoutTermsVersion || value.version === previousTermsVersion) &&
    ['ar', 'en'].includes(locale) &&
    value.locale === locale &&
    Object.keys(value).length === 3
  );
}
