import {
  trackingEntry,
  trackingEmail,
  rememberTrackingEmail,
  forgetTrackingEmail,
} from '../services/orderVerification';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { getOrderDetails } from '../services/orders';
import { presentOrderStatus, receiptField } from '../services/orderStatus';
import OrderItemVariant from '../components/account/OrderItemVariant';
import Seo from '../components/common/Seo';
import Icon from '../components/icons/Icon';
import Breadcrumbs from '../components/common/Breadcrumbs';

export default function OrderDetailPage() {
  const { orderNumber: parameter = '' } = useParams();
  const orderNumber = parameter.trim().toUpperCase();
  const auth = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!orderNumber || auth.loading) return;
    // A restored checkout receipt returns to this same tracker. Complete that
    // replacement in the back action, before a reload can race the route.
    const restoreReceipt = (event) => {
      const receipt = event.state?.usr?.receipt;
      if (
        window.location.pathname === '/checkout' &&
        receipt?.number === orderNumber &&
        receipt.scope === (auth.user?.id || 'guest')
      ) {
        navigate('/order-tracking/' + encodeURIComponent(orderNumber), { replace: true });
      }
    };
    window.addEventListener('popstate', restoreReceipt);
    return () => window.removeEventListener('popstate', restoreReceipt);
  }, [auth.loading, auth.user?.id, navigate, orderNumber]);
  return (
    <OrderDetail
      key={JSON.stringify([auth.user?.id, orderNumber])}
      orderNumber={orderNumber}
      auth={auth}
    />
  );
}

function OrderDetail({ orderNumber, auth }) {
  const { pick, lang, t } = useLanguage();
  const [email, setEmail] = useState('');
  const [invalidEmail, setInvalidEmail] = useState(false);
  const editEmail = useRef(false);
  const emailInput = useRef(null);
  const [verification, setVerification] = useState(null);
  const verifiedEmail = verification?.email || '';
  const [state, setState] = useState({ state: 'loading', order: null, error: null });
  const request = useRef(0);
  const load = useCallback(
    async (address, restored = null) => {
      const attempt = ++request.current;
      setVerification(restored);
      setState({ state: 'loading', order: null, error: null });
      let result;
      try {
        result = await getOrderDetails({ orderNumber, userId: auth.user?.id, email: address });
      } catch {
        result = { state: 'error', order: null };
      }
      if (attempt !== request.current) return;
      if (restored && trackingEmail(auth.user?.id, orderNumber) !== address) {
        setVerification(null);
        setEmail('');
        setState({ state: 'verification-required', order: null });
        return;
      }
      setState(result);
      if (result.order) {
        if (!result.verifiedEmail) forgetTrackingEmail(auth.user?.id, orderNumber);
        else if (!restored) rememberTrackingEmail(auth.user?.id, orderNumber, result.verifiedEmail);
        setVerification(result.verifiedEmail ? trackingEntry(auth.user?.id, orderNumber) : null);
      } else if (result.state === 'not-found') {
        setVerification(null);
        forgetTrackingEmail(auth.user?.id, orderNumber);
      }
    },
    [auth.user?.id, orderNumber],
  );
  useEffect(() => {
    if (!auth.loading) {
      const saved = trackingEntry(auth.user?.id, orderNumber);
      const address = saved?.email || auth.user?.email || '';
      setEmail(address);
      load(address, saved);
    }
    return () => {
      request.current += 1;
    };
  }, [auth.loading, auth.user?.id, auth.user?.email, orderNumber, load]);
  useEffect(() => {
    if (!verification) return;
    const expiry = setTimeout(
      () => {
        forgetTrackingEmail(auth.user?.id, orderNumber);
        setEmail('');
        void load('');
      },
      Math.max(0, verification.expires - Date.now()),
    );
    return () => clearTimeout(expiry);
  }, [verification, load, auth.user?.id, orderNumber]);
  const hasOrder = Boolean(state.order);
  // Subscribe before the order becomes visible so the first resume isn't missed.
  useLayoutEffect(() => {
    if (!hasOrder || (!verifiedEmail && !auth.user?.id)) return;
    let active = true;
    let pending = false;
    const clearExpired = () => {
      if (!verifiedEmail || trackingEmail(auth.user?.id, orderNumber) === verifiedEmail)
        return false;
      setEmail('');
      void load('');
      return true;
    };
    const refresh = async () => {
      if (clearExpired() || pending || document.visibilityState === 'hidden') return;
      pending = true;
      const attempt = request.current;
      try {
        const result = await getOrderDetails({
          orderNumber,
          userId: auth.user?.id,
          email: verifiedEmail,
        });
        if (
          active &&
          attempt === request.current &&
          !clearExpired() &&
          (result.order || result.state === 'not-found')
        ) {
          if (!result.order || !result.verifiedEmail) {
            forgetTrackingEmail(auth.user?.id, orderNumber);
            setVerification(null);
          }
          setState(result);
        }
      } catch (error) {
        if (active && attempt === request.current && [401, 403, 409].includes(error?.status)) {
          forgetTrackingEmail(auth.user?.id, orderNumber);
          setVerification(null);
          setEmail('');
          setState({ state: 'error', order: null });
        }
      } finally {
        pending = false;
      }
    };
    const interval = setInterval(refresh, 30_000);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(interval);
    };
  }, [auth.user?.id, orderNumber, verifiedEmail, hasOrder, load]);
  useEffect(() => {
    if (state.state === 'verification-required' && editEmail.current) {
      emailInput.current?.focus();
      emailInput.current?.select();
      editEmail.current = false;
    }
  }, [state.state]);
  function changeEmail() {
    request.current += 1;
    forgetTrackingEmail(auth.user?.id, orderNumber);
    setVerification(null);
    editEmail.current = true;
    setInvalidEmail(false);
    setState({ state: 'verification-required', order: null });
  }
  const order = state.order;
  const digitalOnly =
    Boolean(order?.items.length) &&
    order.items.every(
      (item) =>
        item.type === 'training' ||
        item.fulfillmentType === 'digital_training' ||
        item.type === 'digital_training',
    );
  const verifiedTraining =
    (state.source === 'cloud' || state.source === 'center-vision') &&
    order?.items.some(
      (item) =>
        item.type === 'training' ||
        item.type === 'digital_training' ||
        item.fulfillmentType === 'digital_training',
    );
  const payment = order ? presentOrderStatus('payment', order.paymentStatus, lang) : null;
  const status = order ? presentOrderStatus('order', order.orderStatus, lang) : null;
  const fulfillment = order
    ? presentOrderStatus('fulfillment', order.fulfillmentStatus, lang)
    : null;
  const shipment = order?.shipment
    ? presentOrderStatus('shipment', order.shipment.status, lang)
    : null;
  return (
    <>
      <Seo
        title={pick({ en: 'Order Details', ar: 'تفاصيل الطلب' })}
        path="/order-tracking"
        noindex
      />
      <section className="receipt-section">
        <div className="container narrow receipt-page">
          <Breadcrumbs
            items={[
              { label: pick({ en: 'Order Tracking', ar: 'تتبع الطلب' }), to: '/order-tracking' },
              { label: pick({ en: 'Order Details', ar: 'تفاصيل الطلب' }) },
            ]}
          />
          <header className="receipt-heading">
            <h1>{pick({ en: 'Order Details', ar: 'تفاصيل الطلب' })}</h1>
            {order && (
              <button type="button" className="link-btn" onClick={() => window.print()}>
                <Icon name="print" size={20} />
                {pick({ en: 'Print or save PDF', ar: 'طباعة أو حفظ بصيغة PDF' })}
              </button>
            )}
          </header>
          {state.state === 'loading' && (
            <p role="status">{pick({ en: 'Loading order…', ar: 'جارٍ تحميل الطلب…' })}</p>
          )}
          {state.state === 'verification-required' && (
            <form
              className="track-form"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (!emailInput.current?.validity.valid) {
                  setInvalidEmail(true);
                  emailInput.current?.focus();
                  return;
                }
                load(email.trim().toLowerCase());
              }}
            >
              <p>
                {pick({
                  en: 'Enter the email you used for this order.',
                  ar: 'أدخل البريد الإلكتروني الذي استخدمته عند تقديم الطلب.',
                })}
              </p>
              <label className="field">
                <span>{pick({ en: 'Order email', ar: 'بريد الطلب' })}</span>
                <input
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  ref={emailInput}
                  value={email}
                  aria-invalid={invalidEmail}
                  aria-describedby={invalidEmail ? 'receipt-email-error' : undefined}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setInvalidEmail(false);
                  }}
                  required
                />
                {invalidEmail && (
                  <span id="receipt-email-error" className="form-error" role="alert">
                    {t.contact.invalidEmail}
                  </span>
                )}
              </label>
              <button className="btn-primary" type="submit">
                {pick({ en: 'Verify Order', ar: 'التحقق من الطلب' })}
              </button>
            </form>
          )}
          {['not-found', 'error'].includes(state.state) && (
            <div className="notice notice--info" role="alert">
              <p>
                {state.state === 'not-found'
                  ? pick({
                      en: 'No order matched these details. Check the order number and email.',
                      ar: 'لا يوجد طلب مطابق لهذه البيانات. راجع رقم الطلب والبريد الإلكتروني.',
                    })
                  : pick({
                      en: 'Order details are temporarily unavailable.',
                      ar: 'تفاصيل الطلب غير متاحة مؤقتاً.',
                    })}
              </p>
              <div className="receipt-recovery">
                {state.state === 'error' && (
                  <button
                    className="btn-secondary"
                    onClick={() => load(email.trim().toLowerCase(), verification)}
                  >
                    {pick({ en: 'Retry', ar: 'إعادة المحاولة' })}
                  </button>
                )}
                <button className="link-btn" onClick={changeEmail}>
                  {pick({ en: 'Change email', ar: 'تغيير البريد الإلكتروني' })}
                </button>
              </div>
            </div>
          )}
          {order && (
            <article className="order-detail">
              <section className="receipt-status">
                <div className="order-detail-head">
                  <div>
                    <p>{pick({ en: 'Order number', ar: 'رقم الطلب' })}</p>
                    <h2>
                      <bdi>{order.orderNumber}</bdi>
                    </h2>
                    <time dateTime={order.createdAt}>
                      {new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', {
                        dateStyle: 'long',
                      }).format(new Date(order.createdAt))}
                    </time>
                  </div>
                  {order.syncState === 'local-only' && (
                    <div className="notice notice--muted">
                      {pick({
                        en: 'Saved on this device. Store confirmation is pending.',
                        ar: 'طلبك محفوظ على هذا الجهاز وبانتظار تأكيد المتجر.',
                      })}
                    </div>
                  )}
                </div>
                {state.source === 'local' && order.syncState !== 'local-only' && (
                  <p className="receipt-snapshot" role="status">
                    {pick({
                      en: 'Showing the last order update saved on this device.',
                      ar: 'هذا آخر تحديث للطلب محفوظ على جهازك.',
                    })}
                  </p>
                )}
                <dl className="order-detail-status">
                  <div>
                    <dt>{pick({ en: 'Order status', ar: 'حالة الطلب' })}</dt>
                    <dd className="receipt-current">{status.label}</dd>
                  </div>
                  <div>
                    <dt>{pick({ en: 'Payment status', ar: 'حالة الدفع' })}</dt>
                    <dd>
                      {payment.label}
                      {order.refundTotal > 0 && (
                        <>
                          {' '}
                          ·{' '}
                          <bdi>
                            {receiptField(order, 'refundTotal')} {order.currency}
                          </bdi>
                        </>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{pick({ en: 'Fulfillment status', ar: 'حالة التنفيذ' })}</dt>
                    <dd>{fulfillment.label}</dd>
                  </div>
                  {shipment && (
                    <div>
                      <dt>{pick({ en: 'Shipping status', ar: 'حالة الشحن' })}</dt>
                      <dd>{shipment.label}</dd>
                    </div>
                  )}
                  {order.shipment?.trackingNumber && (
                    <div>
                      <dt>{pick({ en: 'Tracking number', ar: 'رقم تتبع الشحنة' })}</dt>
                      <dd>
                        <bdi>{order.shipment.trackingNumber}</bdi>
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>{pick({ en: 'Payment method', ar: 'طريقة الدفع' })}</dt>
                    <dd>
                      {order.paymentMethod === 'unknown'
                        ? pick({ en: 'Not recorded', ar: 'غير مسجلة' })
                        : order.paymentMethod === 'cash_on_delivery'
                          ? pick({ en: 'Cash on Delivery', ar: 'الدفع عند الاستلام' })
                          : order.paymentMethod === 'bank_transfer'
                            ? pick({ en: 'Bank transfer', ar: 'تحويل مصرفي' })
                            : pick({ en: 'Online payment', ar: 'الدفع الإلكتروني' })}
                    </dd>
                  </div>
                </dl>
                {verifiedTraining && (
                  <section className="receipt-training">
                    <h3>{pick({ en: 'Digital training', ar: 'التدريب الرقمي' })}</h3>
                    <p>
                      {order.paymentStatus === 'paid' &&
                      !['cancelled', 'refunded'].includes(order.orderStatus)
                        ? pick({
                            en: 'Training access follows verification and recorded delivery by the academy.',
                            ar: 'يُفعّل التدريب بعد التحقق وتوثيق التسليم من الأكاديمية.',
                          })
                        : pick({
                            en: 'Training access requires confirmed payment.',
                            ar: 'الوصول إلى التدريب يحتاج إلى دفع مؤكّد.',
                          })}
                    </p>
                  </section>
                )}
              </section>
              <section className="receipt-lines">
                <h2>{pick({ en: 'Order items', ar: 'محتويات الطلب' })}</h2>
                <ul className="order-detail-items">
                  {order.items.map((item, index) => (
                    <li key={`${item.id || item.sku}-${index}`}>
                      <div>
                        <strong>
                          <bdi>
                            {item.name}
                            {item.durationDays &&
                              ' · ' + item.durationDays + pick({ en: ' days', ar: ' يوم' })}
                          </bdi>
                        </strong>
                        <OrderItemVariant item={item} />
                        {(item.type === 'training' ||
                          item.type === 'digital_training' ||
                          item.fulfillmentType === 'digital_training') && (
                          <small>{t.cart.digital}</small>
                        )}
                        {item.type === 'event' && <small>{t.cart.event}</small>}
                      </div>
                      <span>
                        <bdi>
                          {item.quantity} × {receiptField(item, 'displayUnitPrice', 'unitPrice')}{' '}
                          {order.displayCurrency}
                        </bdi>
                      </span>
                      <strong>
                        <bdi>
                          {receiptField(item, 'displayLineTotal', 'lineTotal')}{' '}
                          {order.displayCurrency}
                        </bdi>
                      </strong>
                    </li>
                  ))}
                </ul>
                <dl className="order-totals">
                  <div>
                    <dt>{pick({ en: 'Subtotal', ar: 'المجموع الفرعي' })}</dt>
                    <dd>
                      <bdi>
                        {receiptField(order, 'displaySubtotal', 'subtotal')} {order.displayCurrency}
                      </bdi>
                    </dd>
                  </div>
                  {order.discountTotal > 0 && (
                    <div>
                      <dt>{pick({ en: 'Discount', ar: 'الخصم' })}</dt>
                      <dd>
                        <bdi>
                          {receiptField(order, 'discountTotal')} {order.currency}
                        </bdi>
                      </dd>
                    </div>
                  )}
                  {order.taxTotal > 0 && (
                    <div>
                      <dt>{pick({ en: 'Tax', ar: 'الضريبة' })}</dt>
                      <dd>
                        <bdi>
                          {receiptField(order, 'taxTotal')} {order.currency}
                        </bdi>
                      </dd>
                    </div>
                  )}
                  {(!digitalOnly || order.shippingTotal > 0) && (
                    <div>
                      <dt>{pick({ en: 'Shipping', ar: 'الشحن' })}</dt>
                      <dd>
                        <bdi>
                          {receiptField(order, 'displayShippingTotal', 'shippingTotal')}{' '}
                          {order.displayCurrency}
                        </bdi>
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>{pick({ en: 'Total', ar: 'الإجمالي' })}</dt>
                    <dd>
                      <bdi>
                        {receiptField(order, 'displayTotal', 'total')} {order.displayCurrency}
                      </bdi>
                    </dd>
                  </div>
                </dl>
              </section>
              <Link
                className="inline-link receipt-enquiry"
                to="/contact?type=order"
                state={{ orderNumber: order.orderNumber }}
              >
                {pick({ en: 'Ask about this order', ar: 'استفسر عن هذا الطلب' })}
              </Link>
            </article>
          )}
          <Link className="link-btn" to="/order-tracking" state={{ orderNumber }}>
            <Icon name="back" size={18} />
            {pick({ en: 'Back to Order Tracking', ar: 'العودة إلى تتبع الطلب' })}
          </Link>
        </div>
      </section>
    </>
  );
}
