import { useCart } from '../context/CartContext';
import { useCommerce } from '../context/CommerceContext';
import { resolveShipping } from '../config/shipping';
import { formatMoney, Money } from '../services/money';
import { useLanguage } from '../context/LanguageContext';

export default function useBagQuote(deliveryCountry) {
  const { items, subtotal, hasPhysical } = useCart();
  const { currency, countryCode, convert, usdToLydRate, rateReady } = useCommerce();
  const { lang, pick, t } = useLanguage();
  const shipping = resolveShipping(deliveryCountry || countryCode, {
    hasPhysical,
    subtotalUsd: subtotal,
    usdToLydRate,
  });
  const lineAmount = (item) =>
    Money.fromMajor(convert(item.price), currency).multiply(item.quantity).toMajor();
  const displaySubtotal = items
    .reduce(
      (sum, item) => sum.add(Money.fromMajor(lineAmount(item), currency)),
      Money.fromMajor(0, currency),
    )
    .toMajor();
  const quoted = shipping.status !== 'quote_required';
  const displayShipping = quoted
    ? shipping.amount
      ? convert(shipping.amount, shipping.currency)
      : 0
    : null;
  const displayTotal = quoted
    ? Money.fromMajor(displaySubtotal, currency)
        .add(Money.fromMajor(displayShipping, currency))
        .toMajor()
    : null;
  const money = (amount) => formatMoney(amount, currency, lang);
  const shippingLabel = !quoted
    ? pick({ en: 'Quote required', ar: 'يحتاج تسعيرة' })
    : !hasPhysical
      ? pick({ en: 'No shipping needed', ar: 'بدون شحن' })
      : displayShipping === 0
        ? t.common.free
        : money(displayShipping);
  const totalLabel = !quoted
    ? pick({ en: 'After shipping quote', ar: 'بعد تسعير الشحن' })
    : !rateReady
      ? pick({ en: 'Updating…', ar: 'جارٍ التحديث…' })
      : money(displayTotal);
  return {
    shipping,
    lineAmount,
    money,
    displaySubtotal,
    displayShipping,
    displayTotal,
    shippingLabel,
    totalLabel,
  };
}
