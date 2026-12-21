import { useLayoutEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import BagDelivery from '../cart/BagDelivery';
import BagTotals from '../cart/BagTotals';
import useBagQuote from '../../hooks/useBagQuote';
import CartLine from '../cart/CartLine';
import Icon from '../icons/Icon';
import { useDialogFocus } from '../../hooks/useDialogFocus';

export default function CartDrawer() {
  const { t, lang } = useLanguage();
  const { key } = useLocation();
  const opened = useRef({ key, lang });
  const quote = useBagQuote();
  const { loading } = useAuth();
  const { items, drawerOpen, closeDrawer, count } = useCart();
  const ref = useRef(null);
  const navigate = useNavigate();

  useDialogFocus(drawerOpen, ref, closeDrawer, { initial: '.cart-drawer-head button' });

  useLayoutEffect(() => {
    if (key !== opened.current.key || lang !== opened.current.lang) closeDrawer();
  }, [closeDrawer, key, lang]);

  return (
    <>
      <div
        className={`drawer-overlay${drawerOpen ? ' open' : ''}`}
        onClick={closeDrawer}
        aria-hidden={!drawerOpen}
      />
      <aside
        id="shopping-bag-dialog"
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

        {loading && !items.length ? (
          <div className="cart-drawer-empty" role="status">
            {t.common.loading}…
          </div>
        ) : items.length === 0 ? (
          <div className="cart-drawer-empty" role="status">
            <Icon name="bag" size={26} />
            <p>{t.cart.empty}</p>
            <span className="muted">{t.cart.emptyHint}</span>
            <Link to="/shop" className="btn-secondary" onClick={closeDrawer}>
              {t.cart.startShopping}
            </Link>
          </div>
        ) : (
          <>
            <div className="bag-contents">
              <BagDelivery />
              <ul className="cart-drawer-items">
                {items.map((item) => (
                  <CartLine key={item.key} item={item} onNavigate={closeDrawer} />
                ))}
              </ul>
            </div>
            <div className="cart-drawer-foot">
              <BagTotals quote={quote} />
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
              <Link to="/cart" className="link-btn cart-view" onClick={closeDrawer}>
                {t.cart.viewBag}
                <Icon name="arrow" size={18} />
              </Link>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
