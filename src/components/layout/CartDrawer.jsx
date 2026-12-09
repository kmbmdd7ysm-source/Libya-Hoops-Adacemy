import { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { useCommerce } from '../../context/CommerceContext';
import { getLibyaFreeShippingProgress, SHIPPING_MESSAGES } from '../../config/shipping';
import SmartImage from '../common/SmartImage';
import QuantitySelector from '../common/QuantitySelector';
import Icon from '../icons/Icon';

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
    ref.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') closeDrawer();
      if (e.key !== 'Tab') return;
      const controls = ref.current.querySelectorAll('button:not(:disabled), a[href]');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      prev?.focus?.();
    };
  }, [drawerOpen, closeDrawer]);

  const freeShipping = getLibyaFreeShippingProgress(subtotal);
  const typeLabel = (type) =>
    type === 'training' ? t.cart.digital : type === 'event' ? t.cart.event : '';

  return (
    <>
      <div
        className={`drawer-overlay${drawerOpen ? ' open' : ''}`}
        onClick={closeDrawer}
        aria-hidden={!drawerOpen}
      />
      <aside
        ref={ref}
        tabIndex={-1}
        className={`cart-drawer${drawerOpen ? ' open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={t.a11y.cartDialog}
        aria-hidden={!drawerOpen}
      >
        <div className="cart-drawer-head">
          <h2>
            {pick({ en: 'Your bag', ar: 'حقيبتك' })} {count > 0 && <span className="cart-drawer-count">{count}</span>}
          </h2>
          <button className="icon-btn" onClick={closeDrawer} aria-label={t.a11y.closeCart}>
            <Icon name="close" />
          </button>
        </div>

        {items.length === 0 ? (
          <div className="cart-drawer-empty">
            <Icon name="bag" size={36} />
            <p>{t.cart.empty}</p>
            <span className="muted">{t.cart.emptyHint}</span>
            <button className="btn-primary" onClick={() => { closeDrawer(); navigate('/shop'); }}>
              {t.cart.startShopping}
            </button>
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
                  <Link to={item.href || '#'} className="cart-line-media" onClick={closeDrawer}>
                    <SmartImage src={item.image} alt={pick(item.name)} />
                  </Link>
                  <div className="cart-line-info">
                    <Link to={item.href || '#'} className="cart-line-name" onClick={closeDrawer}>
                      {pick(item.name)}
                    </Link>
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
                        {t.common.color}: <bdi>{pick(item.colorName) || item.color}</bdi>
                      </span>
                    )}
                    <div className="cart-line-controls">
                      {item.type === 'product' ? (
                        <QuantitySelector
                          value={item.quantity}
                          onChange={(q) => updateQuantity(item.key, q)}
                          max={item.maxStock || 99}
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
                  <strong className="cart-line-price" dir="ltr">
                    {format(item.price * item.quantity, lang)}
                  </strong>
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
      </aside>
    </>
  );
}
