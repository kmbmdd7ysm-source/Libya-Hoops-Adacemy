import GuestReminder from '../components/account/GuestReminder';
import { rememberTrackingEmail } from '../services/orderVerification';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useOrderHistory } from '../hooks/useOrderHistory';
import { lookupGuestOrder } from '../services/orders';
import Seo from '../components/common/Seo';
import OrderCard from '../components/account/OrderCard';

const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

export default function OrderTrackingPage() {
  const auth = useAuth();
  return <Tracking key={auth.user?.id || 'guest'} auth={auth} />;
}

function Tracking({ auth }) {
  const { t, pick } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [orderNumber, setOrderNumber] = useState(location.state?.orderNumber || '');
  const [email, setEmail] = useState('');
  const [lookup, setLookup] = useState({ state: 'idle', order: null, error: null });
  const [ordersState, load] = useOrderHistory(auth.user?.id);

  const request = useRef(0);
  useEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );
  const missingNumber = lookup.state === 'invalid' && !orderNumber.trim();
  const missingEmail = lookup.state === 'invalid' && !validEmail(email);
  function editField(setter, value) {
    request.current += 1;
    setter(value);
    setLookup((previous) =>
      previous.state === 'invalid' ? previous : { state: 'idle', order: null, error: null },
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    const attempt = ++request.current;
    if (!orderNumber.trim() || !validEmail(email)) {
      event.currentTarget.elements
        .namedItem(!orderNumber.trim() ? 'orderNumber' : 'email')
        ?.focus();
      setLookup({ state: 'invalid', order: null, error: null });
      return;
    }
    setLookup({ state: 'loading', order: null, error: null });
    let result;
    try {
      result = await lookupGuestOrder(orderNumber, email);
    } catch {
      result = { state: 'error', order: null };
    }
    if (attempt !== request.current) return;
    setLookup(result);
    if (result.order) {
      rememberTrackingEmail(auth.user?.id, result.order.orderNumber, email);
      navigate('/order-tracking/' + encodeURIComponent(result.order.orderNumber));
    }
  };

  return (
    <>
      <Seo
        title={t.orderTracking.title}
        description={t.orderTracking.sub}
        path="/order-tracking"
        noindex
      />
      <header className="container checkout-heading tracking-heading">
        <h1>{t.orderTracking.title}</h1>
      </header>
      <section className="tracking-section">
        <div className="container narrow order-destination">
          {location.hash?.startsWith('#guest_renewal=') && (
            <GuestReminder key={location.key} link={location.hash} />
          )}
          {auth.user && (
            <section aria-labelledby="my-orders-title">
              <div className="section-heading-row">
                <h2 id="my-orders-title">{pick({ en: 'My Orders', ar: 'طلباتي' })}</h2>
                {['error', 'partial', 'retrying'].includes(ordersState.state) && (
                  <button
                    className="btn-secondary"
                    onClick={load}
                    disabled={ordersState.state === 'retrying'}
                  >
                    {ordersState.state === 'retrying'
                      ? pick({ en: 'Retrying…', ar: 'جارٍ إعادة المحاولة…' })
                      : pick({ en: 'Retry', ar: 'إعادة المحاولة' })}
                  </button>
                )}
              </div>
              {ordersState.state === 'loading' && (
                <p role="status">{pick({ en: 'Loading orders…', ar: 'جارٍ تحميل الطلبات…' })}</p>
              )}
              {ordersState.state === 'partial' && (
                <div className="notice notice--info" role="status">
                  {pick({
                    en: 'Some orders could not be loaded. Try again for the latest list.',
                    ar: 'تعذّر تحميل كل الطلبات. أعد المحاولة لعرض آخر تحديث.',
                  })}
                </div>
              )}
              {ordersState.state === 'error' && (
                <div className="notice notice--info" role="alert">
                  <p>
                    {pick({
                      en: 'We could not load your orders. Please retry.',
                      ar: 'تعذر تحميل طلباتك. يرجى إعادة المحاولة.',
                    })}
                  </p>
                </div>
              )}
              {['success', 'partial', 'retrying'].includes(ordersState.state) &&
                (ordersState.orders.length ? (
                  <div className="orders-list">
                    {ordersState.orders.map((order) => (
                      <OrderCard key={order.id} order={order} />
                    ))}
                  </div>
                ) : (
                  ordersState.state === 'success' && (
                    <div className="notice notice--muted">
                      <p>{pick({ en: 'No orders yet.', ar: 'لا توجد طلبات حتى الآن.' })}</p>
                      <Link to="/shop">{pick({ en: 'Start shopping', ar: 'ابدأ التسوق' })}</Link>
                    </div>
                  )
                ))}
            </section>
          )}
          <section aria-labelledby="guest-lookup-title">
            <h2 id="guest-lookup-title" className={auth.user ? undefined : 'sr-only'}>
              {pick({ en: 'Find your order', ar: 'ابحث عن طلبك' })}
            </h2>
            <p>
              {pick({
                en: 'Use the order number and email from checkout.',
                ar: 'استخدم رقم الطلب والبريد الإلكتروني المسجّل عند الشراء.',
              })}
            </p>
            <form className="track-form" onSubmit={submit} noValidate>
              <label className="field">
                <span>{t.orderTracking.orderNumber}</span>
                <input
                  name="orderNumber"
                  enterKeyHint="next"
                  dir="ltr"
                  autoCapitalize="characters"
                  spellCheck={false}
                  aria-invalid={missingNumber}
                  aria-describedby={missingNumber ? 'track-number-error' : undefined}
                  value={orderNumber}
                  onChange={(event) => editField(setOrderNumber, event.target.value)}
                  autoComplete="off"
                  required
                />
                {missingNumber && (
                  <span id="track-number-error" className="form-error">
                    {pick({ en: 'Enter your order number.', ar: 'أدخل رقم الطلب.' })}
                  </span>
                )}
              </label>
              <label className="field">
                <span>{t.orderTracking.email}</span>
                <input
                  type="email"
                  enterKeyHint="go"
                  name="email"
                  dir="ltr"
                  aria-invalid={missingEmail}
                  aria-describedby={missingEmail ? 'track-email-error' : undefined}
                  value={email}
                  onChange={(event) => editField(setEmail, event.target.value)}
                  autoComplete="email"
                  required
                />
                {missingEmail && (
                  <span id="track-email-error" className="form-error">
                    {t.contact.invalidEmail}
                  </span>
                )}
              </label>
              <button
                type="submit"
                className="btn-primary block"
                aria-busy={lookup.state === 'loading'}
                disabled={lookup.state === 'loading'}
              >
                {lookup.state === 'loading'
                  ? pick({ en: 'Checking…', ar: 'جارٍ التحقق…' })
                  : t.orderTracking.track}
              </button>
            </form>
            {lookup.state === 'not-found' && (
              <div className="notice notice--info" role="alert">
                {pick({
                  en: 'No matching order was found. Check both details or contact support.',
                  ar: 'لم يتم العثور على طلب مطابق. تحقق من البيانات أو تواصل مع الدعم.',
                })}
              </div>
            )}
            {lookup.state === 'error' && (
              <div className="notice notice--info" role="alert">
                {pick({
                  en: 'Order lookup is temporarily unavailable. Please retry later.',
                  ar: 'البحث عن الطلب غير متاح مؤقتاً. يرجى المحاولة لاحقاً.',
                })}
              </div>
            )}
          </section>
          <p className="tracking-support">
            {t.orderTracking.note}{' '}
            <Link
              className="inline-link"
              to="/contact?type=order"
              state={{ orderNumber: orderNumber.trim() }}
            >
              {t.orderTracking.contact}
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
