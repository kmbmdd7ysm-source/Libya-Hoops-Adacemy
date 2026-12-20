import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { useCommerce } from '../../context/CommerceContext';
import { useLanguage } from '../../context/LanguageContext';
import QuantitySelector from '../common/QuantitySelector';
import SmartImage from '../common/SmartImage';
import { formatMoney } from '../../services/money';
import { lineTotal } from '../../hooks/useBagQuote';
import { quantityLimit } from '../../utils/cartLines';
import CartVariant from './CartVariant';

/**
 * @typedef {{
 *   key: string,
 *   type: 'product' | 'training' | 'event',
 *   name: string | {en: string, ar: string},
 *   image: string | null,
 *   price: number,
 *   quantity: number,
 *   maxStock?: number,
 *   href?: string
 * }} BagLine
 * @param {{ item: BagLine, onNavigate?: () => void }} props
 */
export default function CartLine({ item, onNavigate }) {
  const { t, lang, pick } = useLanguage();
  const { convert, currency, rateReady } = useCommerce();
  const { updateQuantity, removeItem, offersPending, inventoryMismatch } = useCart();
  const [failed, setFailed] = useState(false);
  const pending =
    (item.type === 'training' && offersPending) || (currency === 'LYD' && rateReady === false);
  const limit = quantityLimit(item);
  async function changeQuantity(qty) {
    setFailed((await updateQuantity(item.key, qty)) === false);
  }
  const name = pick(item.name);
  const href =
    item.href ||
    (item.type === 'training' ? '/online-training' : item.type === 'event' ? '/events' : '/shop');

  async function remove(event) {
    const row = event.currentTarget.closest('.cart-line');
    const next = row.nextElementSibling || row.previousElementSibling;
    const region = row.closest('[role="dialog"], main');
    if ((await removeItem(item.key)) === false) {
      setFailed(true);
      return;
    }
    function focusAfterRemoval() {
      if (row.isConnected || !region?.isConnected) return false;
      const target =
        (next?.isConnected && next.querySelector('.cart-line-remove')) ||
        region?.querySelector('.cart-drawer-empty a, .empty-state a');
      target?.focus();
      return Boolean(target);
    }
    if (focusAfterRemoval() || !region?.isConnected) return;
    // React can commit the new controls after the storage operation completes.
    const observer = new MutationObserver(() => {
      if (focusAfterRemoval()) {
        observer.disconnect();
        clearTimeout(timeout);
      }
    });
    observer.observe(region, { childList: true, subtree: true });
    const timeout = setTimeout(() => observer.disconnect(), 2000);
  }

  return (
    <li className="cart-line">
      <Link
        to={href}
        className="cart-line-media"
        onClick={onNavigate}
        tabIndex={-1}
        aria-label={name}
      >
        <SmartImage src={item.image} alt={name} />
      </Link>
      <div className="cart-line-info">
        <Link to={href} className="cart-line-name" onClick={onNavigate}>
          <bdi>{name}</bdi>
        </Link>
        <CartVariant item={item} />
        {inventoryMismatch && item.type === 'product' && item.quantity > limit && (
          <strong className="cart-line-type">
            {limit
              ? pick({ en: `Available quantity: ${limit}`, ar: `الكمية المتاحة: ${limit}` })
              : pick({ en: 'Currently unavailable', ar: 'غير متاح حالياً' })}
          </strong>
        )}
        {item.type === 'training' && <span className="cart-line-type">{t.cart.digital}</span>}
        {item.type === 'event' && <span className="cart-line-type">{t.cart.event}</span>}
      </div>
      <bdi className="cart-line-price">
        {pending
          ? pick({ en: 'Updating…', ar: 'جارٍ التحديث…' })
          : formatMoney(lineTotal(item, currency, convert) ?? NaN, currency, lang)}
      </bdi>
      <div className="cart-line-controls">
        {item.type === 'product' ? (
          <QuantitySelector value={item.quantity} onChange={changeQuantity} max={limit} compact />
        ) : (
          <span className="cart-qty-fixed">
            {t.cart.qty}: <bdi>{item.quantity}</bdi>
          </span>
        )}
        <button
          type="button"
          className="cart-line-remove"
          onClick={remove}
          aria-label={`${t.cart.remove} · ${name}`}
        >
          {t.cart.remove}
        </button>
      </div>
      {failed && (
        <p className="form-error" role="alert">
          {pick({
            en: 'Your bag could not be updated. Try again.',
            ar: 'تعذّر تحديث حقيبتك. أعد المحاولة.',
          })}
        </p>
      )}
    </li>
  );
}
