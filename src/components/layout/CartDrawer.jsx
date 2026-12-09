import { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { useCommerce } from '../../context/CommerceContext';
import { getLibyaFreeShippingProgress, SHIPPING_MESSAGES } from '../../config/shipping';
import CartLine from '../cart/CartLine';
import Icon from '../icons/Icon';

export default function CartDrawer() {
  const { t, lang } = useLanguage();
  const { format } = useCommerce();
  const {
    items,
    drawerOpen,
    closeDrawer,
    subtotal,
    count,
    hasPhysical,
  } = useCart();
  const ref = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const prev = document.activeElement;
    ref.current?.querySelector('.cart-drawer-head button')?.focus();
    const onKey = (event) => {
      if (event.key === 'Escape') closeDrawer();
      if (event.key !== 'Tab') return;
      const controls = Array.from(ref.current.querySelectorAll('a[href], button:not(:disabled)'))
        .filter((element) => element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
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
            {t.cart.title} {count > 0 && <span className="cart-drawer-count">({count})</span>}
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
                <CartLine key={item.key} item={item} onNavigate={closeDrawer} />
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
