import { Link, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import Seo from '../components/common/Seo';
import Icon from '../components/icons/Icon';

export default function CheckoutStatusPage({ status }) {
  const { t, pick } = useLanguage();
  const { items } = useCart();
  const hasBag = items.length > 0;
  const [params] = useSearchParams();
  const copy = t.checkoutStatus;
  const ref = params.get('ref')?.trim() || '';
  const orderNumber = /^(?:LH-ORD-[A-Z0-9-]+|LHA[A-Z0-9-]+)$/i.test(ref) ? ref : '';
  const cancelled = status === 'cancelled';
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
      <section className="section status-page checkout-return">
        <div className="container status-inner">
          <span className="return-symbol">
            <Icon name={cancelled ? 'back' : hasReference ? 'clock' : 'orders'} size={32} />
          </span>
          <h1 className="return-title">{title}</h1>
          <p>{description}</p>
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
