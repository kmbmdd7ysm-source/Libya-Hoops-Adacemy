import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { useLanguage } from '../../context/LanguageContext';
import BagTotals from '../cart/BagTotals';
import CartVariant from '../cart/CartVariant';
import SmartImage from '../common/SmartImage';
import Icon from '../icons/Icon';

export default function CheckoutSummary({ quote }) {
  const { items, count } = useCart();
  const { t, pick } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  return (
    <aside className="checkout-summary" aria-label={t.checkout.summary}>
      <div className="checkout-summary-heading">
        <h2>
          {t.checkout.summary} <small>({count})</small>
        </h2>
        <Link to="/cart">{pick({ en: 'Edit bag', ar: 'تعديل الحقيبة' })}</Link>
      </div>
      <button
        className="checkout-summary-toggle"
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        aria-controls="order-review-content"
      >
        <Icon name="bag" size={22} />
        <span>
          {t.checkout.summary} <small>({count})</small>
        </span>
        {!expanded &&
          (quote.shipping.status === 'quote_required' ? (
            <span>
              {t.cart.subtotal} <bdi>{quote.money(quote.displaySubtotal)}</bdi>
            </span>
          ) : (
            <bdi>{quote.totalLabel}</bdi>
          ))}
        <Icon name="chevron" size={18} />
      </button>
      <div id="order-review-content" className={expanded ? 'review-expanded' : undefined}>
        <ul className="summary-items">
          {items.map((item) => (
            <li key={item.key} className="summary-item">
              <div className="summary-item-media">
                <SmartImage src={item.image} alt="" />
              </div>
              <div className="summary-item-name">
                <bdi>{pick(item.name)}</bdi>
                <CartVariant item={item} />
                <small>
                  {t.cart.qty} <bdi>{item.quantity}</bdi>
                  {item.type === 'training' && <> · {t.cart.digital}</>}
                  {item.type === 'event' && <> · {t.cart.event}</>}
                </small>
              </div>
              <bdi className="summary-item-price">{quote.money(quote.lineAmount(item))}</bdi>
            </li>
          ))}
        </ul>
        <BagTotals quote={quote} checkout />
        <Link className="review-edit" to="/cart">
          {pick({ en: 'Edit bag', ar: 'تعديل الحقيبة' })}
        </Link>
      </div>
    </aside>
  );
}
