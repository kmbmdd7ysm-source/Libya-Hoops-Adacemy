import { useMemo } from 'react';
import { useCart } from '../context/CartContext';
import { useCommerce } from '../context/CommerceContext';
import { resolveShipping } from '../config/shipping';
import { formatMoney, Money } from '../services/money';
import { useLanguage } from '../context/LanguageContext';
import { positiveQuantity, quotedPrice } from '../utils/cartLines';

export function lineTotal(item, currency, convert) {
  const price = quotedPrice(item.price);
  if (price === null || !positiveQuantity(item.quantity)) return null;
  try {
    const amount = convert(price);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    return Money.fromMajor(amount, currency).multiply(item.quantity).toMajor();
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) return null;
    throw error;
  }
}

export default function useBagQuote(deliveryCountry) {
  const { items, subtotal, hasPhysical, inventoryMismatch } = useCart();
  const { currency, countryCode, convert, usdToLydRate, rateReady } = useCommerce();
  const { lang, pick, t } = useLanguage();
  const destination = deliveryCountry ?? countryCode;
  return useMemo(() => {
    const lineAmount = (item) => lineTotal(item, currency, convert);
    let minor = 0;
    for (const item of items) {
      const amount = lineAmount(item);
      if (amount === null) {
        minor = NaN;
        break;
      }
      minor += Math.round(amount * 100);
    }
    const displaySubtotal = Number.isSafeInteger(minor) ? minor / 100 : null;
    const shipping =
      displaySubtotal === null || (hasPhysical && !usdToLydRate)
        ? { status: 'quote_required', amount: null, canonicalAmount: null, currency: null }
        : resolveShipping(destination, {
            hasPhysical,
            subtotalUsd: subtotal,
            usdToLydRate,
          });
    const quoted = shipping.status !== 'quote_required';
    const displayShipping = quoted
      ? shipping.amount
        ? convert(shipping.amount, shipping.currency)
        : 0
      : null;
    const totalMinor = minor + Math.round(displayShipping * 100);
    const displayTotal =
      quoted && displayShipping != null && Number.isSafeInteger(totalMinor)
        ? totalMinor / 100
        : null;
    const money = (amount) => formatMoney(amount ?? NaN, currency, lang);
    const shippingLabel =
      !destination && hasPhysical
        ? pick({ en: 'Calculated after country selection', ar: 'يُحسب بعد اختيار البلد' })
        : !quoted
          ? destination === 'LY'
            ? pick({ en: 'Unavailable', ar: 'غير متاح' })
            : pick({ en: 'Libya only', ar: 'داخل ليبيا فقط' })
          : !hasPhysical
            ? pick({ en: 'No shipping needed', ar: 'بدون شحن' })
            : displayShipping === 0
              ? t.common.free
              : money(displayShipping);
    const totalLabel = !quoted
      ? '—'
      : !rateReady
        ? pick({ en: 'Updating…', ar: 'جارٍ التحديث…' })
        : money(displayTotal);
    return {
      priced: !inventoryMismatch && displaySubtotal !== null && (!quoted || displayTotal !== null),
      hasPhysical,
      shipping,
      lineAmount,
      money,
      displaySubtotal,
      displayShipping,
      displayTotal,
      shippingLabel,
      totalLabel,
    };
  }, [
    currency,
    convert,
    destination,
    hasPhysical,
    inventoryMismatch,
    items,
    lang,
    pick,
    rateReady,
    subtotal,
    t,
    usdToLydRate,
  ]);
}
