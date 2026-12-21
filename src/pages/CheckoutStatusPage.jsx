import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { watchHostedCheckout } from '../services/hostedCheckout';
import Seo from '../components/common/Seo';
import Icon from '../components/icons/Icon';

export default function CheckoutStatusPage({ status }) {
  const { t, pick } = useLanguage();
  const { items, hydratedFor, removePurchased } = useCart();
  const { user, loading, sessionConfirmed, recovering } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();
  const [verifying, setVerifying] = useState(false);
  const hasBag = items.length > 0;
  const [params] = useSearchParams();
  const copy = t.checkoutStatus;
  const ref = params.get('ref')?.trim() || '';
  const orderNumber = /^(?:LH-ORD-[A-Z0-9-]+|LHA[A-Z0-9-]+)$/i.test(ref) ? ref : '';
  useEffect(() => {
    setVerifying(false);
    if (loading || !sessionConfirmed || recovering || hydratedFor !== (userId || null)) return;
    const stop = watchHostedCheckout({
      order: orderNumber,
      userId,
      removePurchased,
      onResult(state) {
        setVerifying(false);
        if (state === 'cancelled' || state === 'expired') {
          if (status !== 'cancelled')
            navigate('/checkout/cancelled?ref=' + orderNumber, { replace: true });
        } else {
          navigate('/order-tracking/' + orderNumber, { replace: true });
        }
      },
    });
    if (stop) setVerifying(true);
    return stop;
  }, [
    userId,
    loading,
    sessionConfirmed,
    recovering,
    hydratedFor,
    orderNumber,
    removePurchased,
    navigate,
    status,
  ]);
  const cancelled = status === 'cancelled' && !verifying;
  const hasReference = Boolean(params.get('ref')?.trim() || params.get('session_id')?.trim());
  const title = cancelled
    ? copy.cancelledTitle
    : hasReference
      ? copy.pendingTitle
      : copy.unverifiedTitle;
  const description = cancelled
    ? hasBag
      ? copy.cancelledText
      : pick({
          en: 'Your bag is empty on this device.',
          ar: 'الحقيبة فارغة على هذا الجهاز.',
        })
    : hasReference
      ? copy.pendingText
      : copy.unverifiedText;
  return (
    <>
      <Seo
        title={title}
        description=""
        path={cancelled ? '/checkout/cancelled' : '/checkout/success'}
        noindex
      />
      <section className="checkout-state checkout-return">
        <div className="container status-inner">
          <span className="return-symbol">
            <Icon name={cancelled ? 'back' : hasReference ? 'clock' : 'orders'} size={32} />
          </span>
          <h1 className="return-title">{title}</h1>
          <p aria-live="polite">{description}</p>
          {orderNumber && !cancelled && (
            <p className="return-reference">
              {t.orderTracking.orderNumber} <bdi>{orderNumber}</bdi>
            </p>
          )}
          <div className="button-row return-actions">
            <Link
              to={cancelled ? (hasBag ? '/cart' : '/shop') : '/order-tracking'}
              state={orderNumber && !cancelled ? { orderNumber } : undefined}
              className="btn-primary"
            >
              {cancelled ? (hasBag ? copy.viewBag : copy.backShop) : t.orderTracking.title}
            </Link>
            {(!cancelled || hasBag) && (
              <Link to={cancelled || !hasBag ? '/shop' : '/cart'} className="btn-secondary">
                {cancelled || !hasBag ? copy.backShop : copy.viewBag}
              </Link>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
