import { Link } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { useCommerce } from '../../context/CommerceContext';
import { useLanguage } from '../../context/LanguageContext';
import QuantitySelector from '../common/QuantitySelector';
import SmartImage from '../common/SmartImage';
import { formatMoney } from '../../services/money';
import CartVariant from './CartVariant';

export default function CartLine({ item, onNavigate }) {
  const { t, lang, pick } = useLanguage();
  const { convert, currency } = useCommerce();
  const { updateQuantity, removeItem } = useCart();
  const name = pick(item.name);
  const href =
    item.href ||
    (item.type === 'training' ? '/online-training' : item.type === 'event' ? '/events' : '/shop');

  async function remove(event) {
    const row = event.currentTarget.closest('.cart-line');
    const next = row.nextElementSibling || row.previousElementSibling;
    const region = row.closest('[role="dialog"], main');
    await removeItem(item.key);
    requestAnimationFrame(() => {
      const target =
        next?.querySelector('.cart-line-remove') ||
        region?.querySelector('.cart-drawer-empty a, .empty-state a');
      target?.focus();
    });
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
        {item.type === 'training' && <span className="cart-line-type">{t.cart.digital}</span>}
        {item.type === 'event' && <span className="cart-line-type">{t.cart.event}</span>}
      </div>
      <bdi className="cart-line-price">{formatMoney(convert(item.price) * item.quantity, currency, lang)}</bdi>
      <div className="cart-line-controls">
        {item.type === 'product' ? (
          <QuantitySelector
            value={item.quantity}
            onChange={(qty) => updateQuantity(item.key, qty)}
            max={item.maxStock ?? 99}
            compact
          />
        ) : (
          <span className="cart-qty-fixed">{t.cart.qty}: 1</span>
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
    </li>
  );
}
