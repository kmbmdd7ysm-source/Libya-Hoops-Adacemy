import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { useCommerce } from '../context/CommerceContext';
import { getLibyaFreeShippingProgress, SHIPPING_MESSAGES } from '../config/shipping';
import Seo from '../components/common/Seo';
import PageHero from '../components/common/PageHero';
import CartLine from '../components/cart/CartLine';
import EmptyState from '../components/common/EmptyState';
import Icon from '../components/icons/Icon';

export default function CartPage() {
  const { t, lang } = useLanguage();
  const { format } = useCommerce();
  const { items, subtotal, hasPhysical } = useCart();

  const freeShipping = getLibyaFreeShippingProgress(subtotal);
  const showFreeShip = hasPhysical;

  return (
    <>
      <Seo title={t.cart.title} description={t.cart.title} path="/cart" noindex />
      <PageHero label={t.nav.cart} title={t.cart.title} />

      <section className="section">
        <div className="container">
          {items.length === 0 ? (
            <EmptyState
              icon="bag"
              message={t.cart.empty}
              hint={t.cart.emptyHint}
              action={{ label: t.cart.startShopping, to: '/shop' }}
            />
          ) : (
            <div className="cart-grid">
              <div className="cart-lines">
                {showFreeShip && (
                  <div className="freeship-note">
                    {freeShipping.remainingUsd > 0 ? (
                      <>
                        {format(freeShipping.remainingUsd, lang)} {SHIPPING_MESSAGES.progress[lang]}
                      </>
                    ) : (
                      <>{SHIPPING_MESSAGES.unlocked[lang]}</>
                    )}
                    <div className="freeship-track">
                      <span
                        style={{
                          width: `${freeShipping.progressPercent}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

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
                <h2 className="summary-title">{t.cart.title}</h2>
                <div className="summary-row">
                  <span>{t.cart.subtotal}</span>
                  <span>{format(subtotal, lang)}</span>
                </div>
                <div className="summary-row muted">
                  <span>{t.cart.shipping}</span>
                  <span>
                    {hasPhysical
                      ? t.cart.shippingCalc
                      : items.some((item) => item.type === 'event') &&
                          !items.some((item) => item.type === 'training')
                        ? lang === 'ar'
                          ? 'لا يوجد شحن مادي — مجاني'
                          : 'No physical shipping — Free'
                        : SHIPPING_MESSAGES.digitalDeliveryFree[lang]}
                  </span>
                </div>
                <div className="summary-row total">
                  <span>{t.cart.total}</span>
                  <span>{format(subtotal, lang)}</span>
                </div>
                <Link to="/checkout" className="btn-primary block">
                  {t.cart.checkout}
                </Link>
                <p className="summary-note">{t.checkout.secureNote}</p>
              </aside>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
