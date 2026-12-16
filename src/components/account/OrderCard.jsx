import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../icons/Icon';
import OrderItemVariant from './OrderItemVariant';
import { presentOrderStatus, receiptAmount } from '../../services/orderStatus';

export default function OrderCard({ order, compact = false }) {
  const { pick, lang } = useLanguage();
  const orderStatus = presentOrderStatus('order', order.orderStatus, lang);
  const paymentStatus = presentOrderStatus('payment', order.paymentStatus, lang);
  return (
    <article className={`order-card${compact ? ' order-card--compact' : ''}`}>
      <div className="order-card-head">
        <div>
          <h3>
            <bdi>{order.orderNumber}</bdi>
          </h3>
          <time dateTime={order.createdAt}>
            {new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium' }).format(
              new Date(order.createdAt),
            )}
          </time>
        </div>
        {order.syncState === 'local-only' && (
          <span className="status-badge status-neutral">
            {pick({ en: 'Pending store confirmation', ar: 'بانتظار تأكيد المتجر' })}
          </span>
        )}
      </div>
      <dl>
        <div>
          <dt>{pick({ en: 'Order status', ar: 'حالة الطلب' })}</dt>
          <dd>
            <span className={`status-badge status-${orderStatus.category}`}>
              {orderStatus.label}
            </span>
          </dd>
        </div>
        <div>
          <dt>{pick({ en: 'Payment', ar: 'الدفع' })}</dt>
          <dd>
            <span className={`status-badge status-${paymentStatus.category}`}>
              {paymentStatus.label}
              {order.refundTotal > 0 &&
                ' · ' + receiptAmount(order.refundTotal) + ' ' + order.currency}
            </span>
          </dd>
        </div>
        <div>
          <dt>{pick({ en: 'Total', ar: 'الإجمالي' })}</dt>
          <dd>
            <bdi>
              {receiptAmount(order.displayTotal ?? order.total)} {order.displayCurrency}
            </bdi>
          </dd>
        </div>
      </dl>
      {!compact && (
        <ul>
          {order.items.map((item, index) => (
            <li key={`${item.id || item.sku}-${index}`}>
              <bdi>{item.quantity} ×</bdi>{' '}
              <bdi>
                {item.name}
                {item.durationDays && ' · ' + item.durationDays + pick({ en: ' days', ar: ' يوم' })}
              </bdi>
              <OrderItemVariant item={item} />
            </li>
          ))}
        </ul>
      )}
      <Link
        className="order-card-link"
        to={`/order-tracking/${encodeURIComponent(order.orderNumber)}`}
      >
        {pick({ en: 'View order', ar: 'عرض الطلب' })}
        <span className="sr-only"> {order.orderNumber}</span>
        <Icon name="arrow" size={18} />
      </Link>
    </article>
  );
}
