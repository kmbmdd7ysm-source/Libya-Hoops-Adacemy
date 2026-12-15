import { commerceConfig, isSupportedDisplayCurrency } from '../config/commerce';

const MINOR_SCALE = 100;
const BIDI_ISOLATE_START = '\u2068';
const BIDI_ISOLATE_END = '\u2069';

function assertCurrency(currency) {
  if (!isSupportedDisplayCurrency(currency)) throw new TypeError('Unsupported currency');
}

// Use the same decimal value as JSON and Center Vision, including rates in
// scientific notation. Rounding a binary product can lose a half-cent just
// before the cash amount is rounded up to the next 5 LYD.
function decimalRatio(value) {
  const [mantissa, exponent] = value.toExponential().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const scale = fraction.length - Number(exponent);
  return [
    BigInt(whole + fraction) * 10n ** BigInt(Math.max(0, -scale)),
    10n ** BigInt(Math.max(0, scale)),
  ];
}

function roundMinor(numerator, denominator) {
  const sign = numerator < 0n ? -1n : 1n;
  const rounded = Number(sign * ((sign * numerator + denominator / 2n) / denominator));
  if (!Number.isSafeInteger(rounded)) throw new RangeError('Monetary amount is too large');
  return rounded;
}

export class Money {
  constructor(minorUnits, currency = commerceConfig.baseCurrency) {
    if (!Number.isSafeInteger(minorUnits)) {
      throw new TypeError('Money minorUnits must be a safe integer');
    }
    assertCurrency(currency);
    this.minorUnits = minorUnits;
    this.currency = currency;
    Object.freeze(this);
  }

  static fromMajor(amount, currency = commerceConfig.baseCurrency) {
    const value = Number(amount);
    if (!Number.isFinite(value)) throw new TypeError('Invalid monetary amount');
    const [units, scale] = decimalRatio(value);
    return new Money(roundMinor(units * BigInt(MINOR_SCALE), scale), currency);
  }

  toMajor() {
    return this.minorUnits / MINOR_SCALE;
  }

  add(other) {
    if (!(other instanceof Money) || other.currency !== this.currency) {
      throw new TypeError('Cannot add money with different currencies');
    }
    return new Money(this.minorUnits + other.minorUnits, this.currency);
  }

  multiply(quantity) {
    const value = Number(quantity);
    if (!Number.isFinite(value)) throw new TypeError('Invalid quantity');
    return new Money(Math.round(this.minorUnits * value), this.currency);
  }

  percent(percentValue) {
    const value = Number(percentValue);
    if (!Number.isFinite(value)) throw new TypeError('Invalid percentage');
    return new Money(Math.round((this.minorUnits * value) / 100), this.currency);
  }

  convert(targetCurrency, rate) {
    assertCurrency(targetCurrency);
    if (targetCurrency === this.currency) return this;
    const validRate = Number(rate);
    if (!Number.isFinite(validRate) || validRate <= 0)
      throw new TypeError('Valid exchange rate required');
    const [rateUnits, scale] = decimalRatio(validRate);
    const minor = BigInt(this.minorUnits);
    const converted =
      this.currency === 'USD'
        ? roundMinor(minor * rateUnits, scale)
        : roundMinor(minor * scale, rateUnits);
    return new Money(converted, targetCurrency);
  }
}

export function roundLydPrice(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return amount;
  return Math.ceil(amount / 5) * 5;
}

export function convertPrice(amount, fromCurrency, toCurrency, rate) {
  const converted = Money.fromMajor(amount, fromCurrency).convert(toCurrency, rate).toMajor();
  return toCurrency === 'LYD' ? roundLydPrice(converted) : converted;
}

export function sumMoney(values, currency = commerceConfig.baseCurrency) {
  assertCurrency(currency);
  return values.reduce(
    (total, value) => total.add(value instanceof Money ? value : Money.fromMajor(value, currency)),
    new Money(0, currency),
  );
}

export function formatMoney(amount, currency, lang = 'en') {
  const value = Number(amount);
  if (!Number.isFinite(value) || !isSupportedDisplayCurrency(currency)) {
    return lang === 'ar' ? 'السعر غير متاح' : 'Price unavailable';
  }

  const locale = lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-US';
  const displayValue = currency === 'LYD' ? roundLydPrice(value) : value;
  const number = new Intl.NumberFormat(locale, {
    minimumFractionDigits: currency === 'LYD' ? 0 : 2,
    maximumFractionDigits: currency === 'LYD' ? 0 : 2,
    useGrouping: true,
  }).format(displayValue);

  if (currency === 'LYD') {
    const label = lang === 'ar' ? 'د.ل' : 'LYD';
    return `${BIDI_ISOLATE_START}${number} ${label}${BIDI_ISOLATE_END}`;
  }

  const rendered = `$${number}`;
  return lang === 'ar' ? `${BIDI_ISOLATE_START}${rendered} USD${BIDI_ISOLATE_END}` : rendered;
}

export function getAccessibleMoneyLabel(amount, currency, lang = 'en') {
  const value = Number(amount);
  if (!Number.isFinite(value)) return lang === 'ar' ? 'السعر غير متاح' : 'Price unavailable';
  const displayValue = currency === 'LYD' ? roundLydPrice(value) : value;
  const formatted = new Intl.NumberFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-US', {
    minimumFractionDigits: currency === 'LYD' ? 0 : 2,
    maximumFractionDigits: currency === 'LYD' ? 0 : 2,
  }).format(displayValue);
  if (lang === 'ar') {
    return currency === 'LYD' ? `${formatted} دينار ليبي` : `${formatted} دولار أمريكي`;
  }
  return currency === 'LYD' ? `${formatted} Libyan dinars` : `${formatted} US dollars`;
}
