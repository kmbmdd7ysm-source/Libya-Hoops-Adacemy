/** Public currency metadata. Runtime USD to LYD calculations use the trusted backend rate. */
export const commerceConfig = Object.freeze({
  baseCurrency: 'USD',
  defaultDisplayCurrency: 'USD',
  defaultCountryCode: 'LY',
  supportedDisplayCurrencies: Object.freeze(['USD', 'LYD']),
});

// The public delivery terms supported by this storefront release. The
// gateway must confirm the same terms with Center Vision before using them.
export const deliveryPolicy = Object.freeze({
  contractVersion: 1,
  shippingCountry: 'LY',
  shippingLyd: 20,
  freeShippingThresholdUsd: 70,
});
export function isSupportedDisplayCurrency(value) {
  return commerceConfig.supportedDisplayCurrencies.includes(value);
}
