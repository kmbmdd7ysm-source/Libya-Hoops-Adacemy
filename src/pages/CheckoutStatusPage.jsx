import { Link, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import Icon from '../components/icons/Icon';

export default function CheckoutStatusPage({ status }) {
  const { t } = useLanguage();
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
    ? copy.cancelledText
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
          <h1 className="display-title">{title}</h1>
          <p>{description}</p>
          {orderNumber && !cancelled && <p className="return-reference">{t.orderTracking.orderNumber} <bdi>{orderNumber}</bdi></p>}
          <div className="hero-actions">
            <Link to={cancelled ? '/cart' : '/order-tracking'} state={orderNumber && !cancelled ? { orderNumber } : undefined} className="btn-primary">
              {cancelled ? copy.viewBag : t.orderTracking.title}
            </Link>
            <Link to={cancelled ? '/shop' : '/cart'} className="btn-secondary">
              {cancelled ? copy.backShop : copy.viewBag}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
