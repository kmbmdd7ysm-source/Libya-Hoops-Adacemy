import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import useBagQuote from '../hooks/useBagQuote';
import { useCart } from '../context/CartContext';
import BagDelivery from '../components/cart/BagDelivery';
import BagTotals from '../components/cart/BagTotals';
import Seo from '../components/common/Seo';
import { useAuth } from '../context/AuthContext';
import CartLine from '../components/cart/CartLine';
import EmptyState from '../components/common/EmptyState';
import Icon from '../components/icons/Icon';

export default function CartPage() {
  const { t } = useLanguage();
  const quote = useBagQuote();
  const { items } = useCart();
  const { loading } = useAuth();

  return (
    <>
      <Seo title={t.cart.title} description={t.cart.title} path="/cart" noindex />
      <header className="container checkout-heading bag-heading">
        <h1>{t.cart.title}</h1>
      </header>

      <section className="bag-section">
        <div className="container">
          {loading && !items.length ? (
            <p role="status" className="checkout-progress">
              {t.common.loading}…
            </p>
          ) : items.length === 0 ? (
            <EmptyState
              icon="bag"
              message={t.cart.empty}
              hint={t.cart.emptyHint}
              action={{ label: t.cart.startShopping, to: '/shop' }}
            />
          ) : (
            <div className="cart-grid">
              <div className="cart-lines">
                <BagDelivery />
                <ul className="cart-list">
                  {items.map((item) => (
                    <CartLine key={item.key} item={item} />
                  ))}
                </ul>

                <Link to="/shop" className="link-btn cart-continue">
                  <Icon name="back" size={18} /> {t.cart.continue}
                </Link>
              </div>

              <aside className="cart-summary">
                <h2 className="summary-title">{t.checkout.summary}</h2>
                <BagTotals quote={quote} />
                <Link to="/checkout" className="btn-primary block">
                  {t.cart.checkout}
                </Link>
              </aside>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
