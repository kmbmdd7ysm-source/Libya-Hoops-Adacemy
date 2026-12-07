import { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { useCommerce } from '../../context/CommerceContext';
import { getLibyaFreeShippingProgress, SHIPPING_MESSAGES } from '../../config/shipping';
import SmartImage from '../common/SmartImage';
import CartLineLink from '../shop/CartLineLink';
import QuantitySelector from '../common/QuantitySelector';
import Icon from '../icons/Icon';
import { getProduct } from '../../data/products';

export default function CartDrawer() {
  const { t, pick, lang } = useLanguage();
  const { format } = useCommerce();
  const {
    items,
    drawerOpen,
    closeDrawer,
    updateQuantity,
    removeItem,
    subtotal,
    count,
    hasPhysical,
  } = useCart();
  const ref = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const prev = document.activeElement;
    const dialog = ref.current;
    if (!dialog) return undefined;
    dialog.showModal();
    dialog.querySelector('.cart-drawer-close')?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (prev?.isConnected) prev.focus();
    };
  }, [drawerOpen, closeDrawer]);

  const freeShipping = getLibyaFreeShippingProgress(subtotal);
  const typeLabel = (type) =>
    type === 'training' ? t.cart.digital : type === 'event' ? t.cart.event : '';

  return (
    <dialog
      ref={ref}
      className="cart-drawer open"
      aria-label={t.a11y.cartDialog}
      onCancel={(event) => {
        event.preventDefault();
        closeDrawer();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) closeDrawer();
      }}
    >
        <div className="cart-drawer-head">
          <h2>
            {t.cart.title} {count > 0 && <span className="cart-drawer-count">({count})</span>}
          </h2>
          <button type="button" className="icon-btn cart-drawer-close" onClick={closeDrawer} aria-label={t.a11y.closeCart}>
            <Icon name="close" />
          </button>
        </div>

        {items.length === 0 ? (
          <div className="cart-drawer-empty">
            <span aria-hidden="true">🏀</span>
            <p>{t.cart.empty}</p>
            <span className="muted">{t.cart.emptyHint}</span>
            <Link to="/shop" className="btn-primary" onClick={closeDrawer}>
              {t.cart.startShopping}
            </Link>
          </div>
        ) : (
          <>
            {hasPhysical ? (
              <div className="freeship-bar">
                <p>
                  {freeShipping.remainingUsd > 0 ? (
                    <>
                      {format(freeShipping.remainingUsd, lang)} {SHIPPING_MESSAGES.progress[lang]}
                    </>
                  ) : (
                    SHIPPING_MESSAGES.unlocked[lang]
                  )}
                </p>
                <div className="freeship-track">
                  <span style={{ width: `${freeShipping.progressPercent}%` }} />
                </div>
              </div>
            ) : (
              <div className="freeship-bar">
                <p>
                  {items.some((item) => item.type === 'training') &&
                  items.some((item) => item.type === 'event')
                    ? lang === 'ar'
                      ? 'توصيل التدريب رقمياً وتأكيد تسجيل الفعالية — دون شحن مادي'
                      : 'Digital training delivery and event registration confirmation — no physical shipping'
                    : items.some((item) => item.type === 'event')
                      ? lang === 'ar'
                        ? 'تأكيد تسجيل الفعالية — دون شحن مادي'
                        : 'Event registration confirmation — no physical shipping'
                      : SHIPPING_MESSAGES.digitalDelivery[lang]}
                </p>
              </div>
            )}
            <ul className="cart-drawer-items">
              {items.map((item) => (
                <li key={item.key} className="cart-line">
                  <CartLineLink item={item} className="cart-line-media" onClick={closeDrawer}>
                    <SmartImage src={item.image} alt={pick(item.name)} />
                  </CartLineLink>
                  <div className="cart-line-info">
                    <CartLineLink item={item} className="cart-line-name" onClick={closeDrawer}>
                      {pick(item.name)}
                    </CartLineLink>
                    {typeLabel(item.type) && (
                      <span className="cart-line-type">{typeLabel(item.type)}</span>
                    )}
                    {item.size && item.size !== 'OS' && (
                      <span className="cart-line-variant">
                        {t.common.size}: {item.size}
                      </span>
                    )}
                    {item.color && (
                      <span className="cart-line-variant">
                        {t.common.color}: {pick(getProduct(item.slug)?.colors.find((color) => color.key === item.color)?.name || item.color)}
                      </span>
                    )}
                    <div className="cart-line-controls">
                      {item.type === 'product' ? (
                        <QuantitySelector
                          value={item.quantity}
                          onChange={(q) => updateQuantity(item.key, q)}
                          max={Math.min(99, item.maxStock || 99)}
                          compact
                        />
                      ) : (
                        <span className="cart-line-qty1">×1</span>
                      )}
                      <button className="cart-line-remove" onClick={() => removeItem(item.key)}>
                        {t.cart.remove}
                      </button>
                    </div>
                  </div>
                  <span className="cart-line-price" dir="ltr">
                    {format(item.price * item.quantity, lang)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="cart-drawer-foot">
              <div className="cart-subtotal-row">
                <span>{t.cart.subtotal}</span>
                <strong dir="ltr">{format(subtotal, lang)}</strong>
              </div>
              <p className="cart-shipping-note">{t.cart.shippingCalc}</p>
              <button
                type="button"
                className="btn-primary block"
                onClick={() => {
                  closeDrawer();
                  navigate('/checkout');
                }}
              >
                {t.cart.checkout}
              </button>
              <Link to="/cart" className="btn-secondary block" onClick={closeDrawer}>
                {t.cart.viewBag}
              </Link>
            </div>
          </>
        )}
    </dialog>

  );
}
