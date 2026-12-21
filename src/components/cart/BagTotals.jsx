import { useCart } from '../../context/CartContext';
import { useCommerce } from '../../context/CommerceContext';
import { useLanguage } from '../../context/LanguageContext';

export default function BagTotals({ quote, checkout = false }) {
  const { t, pick } = useLanguage();
  const { offersPending } = useCart();
  const { rateReady } = useCommerce();
  const pending = offersPending || rateReady === false;
  const quoted = quote.shipping.status !== 'quote_required';
  const updating = pick({ en: 'Updating…', ar: 'جارٍ التحديث…' });
  return (
    <div className="bag-totals" aria-live="polite" aria-atomic="true">
      <div className="summary-row">
        <span>{t.cart.subtotal}</span>
        <bdi>{pending ? (quoted ? '—' : updating) : quote.money(quote.displaySubtotal)}</bdi>
      </div>
      {quote.hasPhysical !== false && (quoted || !checkout) && (
        <div className="summary-row">
          <span>{t.cart.shipping}</span>
          <bdi>{pending ? '—' : quote.shippingLabel}</bdi>
        </div>
      )}
      {quoted && (
        <div className="summary-row total">
          <span>
            {checkout && quote.priced && quote.displayTotal != null
              ? pick({ en: 'Total due', ar: 'المبلغ المستحق' })
              : t.cart.total}
          </span>
          <bdi>{pending ? updating : quote.totalLabel}</bdi>
        </div>
      )}
    </div>
  );
}
