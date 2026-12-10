import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { createOrder, updateLocalOrderNumber } from '../services/orders';
import { SITE } from '../config';
import { SHIPPING_MESSAGES } from '../config/shipping';
import { useCommerce } from '../context/CommerceContext';
import CountrySelect from '../components/common/CountrySelect';
import Icon from '../components/icons/Icon';
import {
  getAddressRequirements,
  isSupportedCountryCode,
  normalizeCountryCode,
} from '../data/countries';
import { isPaymentsConfigured, createCheckoutSession } from '../utils/payments';
import { trackEvent } from '../utils/analytics';
import Seo from '../components/common/Seo';
import CheckoutSummary from '../components/checkout/CheckoutSummary';
import useBagQuote from '../hooks/useBagQuote';
import {
  checkoutAttempt,
  clearCheckoutAttempt,
  clearCheckoutDraft,
  prepareCheckoutSignIn,
  readCheckoutDraft,
  saveCheckoutDraft,
} from '../services/checkoutSession';
import EmptyState from '../components/common/EmptyState';
import TrainingPaymentNotice from '../components/training/TrainingPaymentNotice';
import { sendFormspree } from '../services/formspree';
import { listAddresses } from '../services/account/addressService';
import { canSubmitCodCart, requiresNonCodCheckout } from '../utils/commerceGuard';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const configured = isPaymentsConfigured();

function CheckoutHeading() {
  const { t } = useLanguage();
  return (
    <header className="container checkout-heading">
      <Link to="/cart">
        <Icon name="back" size={16} />
        {t.cart.title}
      </Link>
      <h1>{t.checkout.title}</h1>
    </header>
  );
}

export default function CheckoutPage() {
  const { user } = useAuth();
  return <CheckoutFlow key={user?.id || 'guest'} />;
}

function CheckoutFlow() {
  const { t, pick, lang } = useLanguage();
  const { items, subtotal, digitalOnly, hasPhysical, removePurchased } = useCart();
  const { currency, countryCode, setCountryCode, convert, rateReady } = useCommerce();
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [restored] = useState(() => readCheckoutDraft(auth.user?.id));
  const [form, setForm] = useState(() => ({
    email: '',
    firstName: '',
    lastName: '',
    country: '',
    address: '',
    apartment: '',
    city: '',
    state: '',
    postal: '',
    phone: '',
    ...restored,
  }));
  const [agree, setAgree] = useState(false);
  const [preferredMethod, setPaymentMethod] = useState('');
  const [eligibilityNotice, setEligibilityNotice] = useState('');
  const [orderConfirmed, setOrderConfirmed] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const [checkoutMode, setCheckoutMode] = useState(auth.user ? 'account' : restored ? 'guest' : '');
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const idempotencyRef = useRef(null);
  const attemptRef = useRef(null);
  const submitting = useRef(false);
  const formRef = useRef(null);
  const receiptTitle = useRef(null);
  useEffect(() => {
    if (orderConfirmed) receiptTitle.current?.focus();
  }, [orderConfirmed]);
  const addressEdited = useRef(Boolean(restored?.address));
  useEffect(() => {
    if (checkoutMode && items.length && !orderConfirmed) saveCheckoutDraft(auth.user?.id, form);
  }, [form, checkoutMode, items.length, orderConfirmed, auth.user?.id]);

  useEffect(() => {
    if (auth.user?.email) {
      setForm((current) => ({ ...current, email: current.email || auth.user.email }));
      setCheckoutMode('account');
    }
  }, [auth.user?.id]);
  useEffect(() => {
    if (items.length)
      trackEvent('begin_checkout', {
        value: subtotal,
        currency: SITE.currency,
        display_currency: currency,
        items: items.length,
      });
  }, []);

  const set = (k) => (e) => {
    const value = e.target.value;
    setForm((f) => ({ ...f, [k]: value }));
    setErrors((current) => ({ ...current, [k]: undefined }));
    if (!['email', 'phone'].includes(k)) {
      addressEdited.current = true;
      setSelectedAddressId('');
    }
  };
  const country = form.country || countryCode;
  const shippingCountryCode = isSupportedCountryCode(country) ? String(country).toUpperCase() : '';
  const addressRequirements = getAddressRequirements(shippingCountryCode);
  const isLibyaAddress = shippingCountryCode === 'LY';
  const physicalCodEligible = canSubmitCodCart(items, shippingCountryCode);
  const paymentMethod =
    physicalCodEligible && !(configured && preferredMethod === 'online') ? 'cash' : 'online';
  const hasNonCodItems = requiresNonCodCheckout(items);
  const hasTrainingItems = items.some((item) => item.type === 'training');

  const changeCountry = (nextCode) => {
    const normalized = normalizeCountryCode(nextCode);
    addressEdited.current = true;
    setSelectedAddressId('');
    setForm((current) => ({ ...current, country: normalized }));
    setCountryCode(normalized);
    setErrors((current) => ({
      ...current,
      country: undefined,
      postal: undefined,
      state: undefined,
    }));
    if (canSubmitCodCart(items, normalized)) {
      setPaymentMethod('cash');
      setEligibilityNotice('');
    } else {
      if (paymentMethod === 'cash') {
        setEligibilityNotice(
          lang === 'ar'
            ? 'تمت إزالة الدفع النقدي لأن عنوان التوصيل خارج ليبيا.'
            : 'Cash payment was removed because the delivery country is outside Libya.',
        );
      } else {
        setEligibilityNotice('');
      }
      setPaymentMethod('online');
    }
  };

  const applySavedAddress = (address) => {
    if (!address) return;
    setSelectedAddressId(address.id || '');
    const nextCountry = normalizeCountryCode(address.country || countryCode);
    setForm((current) => ({
      ...current,
      firstName: address.first_name || current.firstName,
      lastName: address.last_name || current.lastName,
      country: nextCountry,
      address: address.address_line_1 || address.line1 || '',
      apartment: address.address_line_2 || address.line2 || '',
      city: address.city || '',
      state: address.region || '',
      postal: address.postal_code || '',
      phone: address.phone || current.phone,
    }));
    setCountryCode(nextCountry);
    setPaymentMethod('');
    setErrors({});
  };

  useEffect(() => {
    let active = true;
    if (!auth.user?.id) {
      setSavedAddresses([]);
      setSelectedAddressId('');
      return undefined;
    }
    listAddresses(auth.user.id)
      .then((rows) => {
        if (!active) return;
        const list = rows || [];
        setSavedAddresses(list);
        const preferred = list.find((row) => row.is_default) || list[0];
        if (preferred && !addressEdited.current) applySavedAddress(preferred);
      })
      .catch(() => {
        if (active) setSavedAddresses([]);
      });
    return () => {
      active = false;
    };
  }, [auth.user?.id]);

  const quote = useBagQuote(shippingCountryCode);
  const { shipping } = quote;
  const shippingEstimate = shipping.canonicalAmount ?? 0;
  const shippingQuoteRequired = shipping.status === 'quote_required';
  const total = subtotal + shippingEstimate;

  const lastReceipt = location.state?.receipt;
  if (!orderConfirmed && lastReceipt?.number) {
    return (
      <Navigate
        replace
        to={`/order-tracking/${encodeURIComponent(lastReceipt.number)}`}
        state={{ verifiedEmail: lastReceipt.email }}
      />
    );
  }

  if (orderConfirmed || items.length === 0) {
    return (
      <>
        <Seo title={t.checkout.title} description={t.checkout.title} path="/checkout" noindex />
        {!orderConfirmed && <CheckoutHeading />}
        {orderConfirmed && (
          <section className="section">
            <div className="container">
              <div className="order-confirmed">
                <Icon name="check" size={32} />
                <h1 ref={receiptTitle} tabIndex={-1}>{lang === 'ar' ? 'تم استلام طلبك' : 'Order received'}</h1>
                <p>
                  {lang === 'ar' ? 'رقم الطلب' : 'Order number'}:{' '}
                  <strong>
                    <bdi>{orderConfirmed.number}</bdi>
                  </strong>
                </p>
                <p>
                  {lang === 'ar'
                    ? 'الدفع نقداً عند الاستلام. سنتواصل معك لتأكيد الطلب.'
                    : 'Cash on delivery selected. We will contact you to confirm the order.'}
                </p>
                <div className="button-row">
                  <Link
                    to={`/order-tracking/${encodeURIComponent(orderConfirmed.number)}`}
                    state={{ verifiedEmail: orderConfirmed.email }}
                    className="btn-primary"
                  >
                    {pick({ en: 'Track order', ar: 'تتبّع الطلب' })}
                  </Link>
                  <Link to={items.length ? '/cart' : '/shop'} className="btn-secondary">
                    {items.length ? t.checkoutStatus.viewBag : t.cart.continue}
                  </Link>
                </div>
              </div>
            </div>
          </section>
        )}
        {!orderConfirmed && (
          <section className="section">
            <div className="container">
              <EmptyState
                icon="bag"
                message={t.checkout.emptyCart}
                action={{ label: t.cart.startShopping, to: '/shop' }}
              />
            </div>
          </section>
        )}
      </>
    );
  }

  // Existing bags may still contain a plan from before payments went offline.
  // A mixed bag also can't use COD until the digital training line is removed.
  if (!configured && hasTrainingItems) {
    return (
      <>
        <Seo title={t.checkout.title} description={t.checkout.title} path="/checkout" noindex />
        <CheckoutHeading />
        <section className="section">
          <div className="container">
            <TrainingPaymentNotice>
              {hasPhysical && (
                <p>
                  {pick({
                    en: 'To order gear separately, remove the training plan from your bag.',
                    ar: 'لو تبي تطلب المنتجات بروحها، نحّي برنامج التدريب من الحقيبة.',
                  })}
                </p>
              )}
              <div className="button-row">
                <Link to="/cart" className="btn-primary">
                  {pick({ en: 'Edit your bag', ar: 'عدّل الحقيبة' })}
                </Link>
                <Link to="/online-training" className="btn-secondary">
                  {t.nav.onlineTraining}
                </Link>
              </div>
            </TrainingPaymentNotice>
          </div>
        </section>
      </>
    );
  }

  const validate = () => {
    const e = {};
    if (!EMAIL_RE.test(form.email.trim())) e.email = t.checkout.emailError;
    if (!digitalOnly) {
      ['firstName', 'lastName', 'address', 'city'].forEach((k) => {
        if (!form[k].trim()) e[k] = t.checkout.requiredError;
      });
      if (!addressRequirements)
        e.country = lang === 'ar' ? 'الدولة غير صالحة.' : 'Invalid country.';
      if (addressRequirements?.regionRequired && !form.state.trim())
        e.state = t.checkout.requiredError;
      if (addressRequirements?.postalCodeRequired && !form.postal.trim())
        e.postal = t.checkout.requiredError;
    }
    if (paymentMethod === 'cash' && !physicalCodEligible) {
      e.payment = pick({
        en: 'Cash on delivery requires physical products with valid SKUs and a Libya delivery address.',
        ar: 'الدفع عند الاستلام يتطلب منتجات مادية بأكواد صحيحة وعنوان توصيل داخل ليبيا.',
      });
    }
    if (!rateReady && (currency === 'LYD' || hasPhysical)) {
      e.shipping =
        lang === 'ar'
          ? 'تعذر تحميل سعر الصرف الموثوق. حاول مرة أخرى.'
          : 'Trusted exchange rate is unavailable. Please try again.';
    }
    if (shippingQuoteRequired) {
      e.shipping = pick(SHIPPING_MESSAGES.quoteRequired);
    }
    if (!agree) e.agree = t.checkout.termsError;
    setErrors(e);
    if (Object.keys(e).length)
      requestAnimationFrame(() => formRef.current?.querySelector('[aria-invalid="true"]')?.focus());
    return Object.keys(e).length === 0;
  };

  const onlinePaymentFailed = pick({
    en: 'We could not open secure payment. Your order was not confirmed. Please try again.',
    ar: 'ما قدرناش نفتح صفحة الدفع الآمن. طلبك ما تأكدش. جرّب مرة ثانية.',
  });
  const submit = async () => {
    if (submitting.current) return;
    setFailed('');
    if (!validate()) return;
    submitting.current = true;
    setBusy(true);
    try {
      const payload = {
        currency: SITE.currency,
        displayCurrency: currency,
        locale: lang,
        customer: {
          email: form.email.trim(),
          name: `${form.firstName} ${form.lastName}`.trim(),
          phone: form.phone,
        },
        shipping: digitalOnly
          ? null
          : {
              firstName: form.firstName,
              lastName: form.lastName,
              line1: form.address,
              country: shippingCountryCode,
              address: form.address,
              apartment: form.apartment,
              city: form.city,
              state: form.state,
              postal: form.postal,
            },
        items: items.map((i) => ({
          id: i.id,
          type: i.type,
          sku: i.sku,
          ...(i.type === 'training' ? { purchaseOption: i.purchaseOption ?? null } : {}),
          name: pick(i.name),
          ...(i.type === 'product' && (i.color || i.size) ? {
            variant: { color: i.color, colorName: i.colorName, size: i.size },
          } : {}),
          quantity: i.quantity,
          unitPrice: i.price,
          lineTotal: i.price * i.quantity,
          fulfillmentType: i.fulfillmentType,
          registrationId: i.registrationId || null,
        })),
      };
      const attempt = await checkoutAttempt(
        {
          method: paymentMethod,
          customer: payload.customer,
          shipping: payload.shipping,
          currency,
          total: quote.displayTotal,
          lines: items.map((i) => [i.key, i.quantity, i.price, i.purchaseOption]),
        },
        auth.user?.id,
        attemptRef.current,
      );
      attemptRef.current = attempt;
      idempotencyRef.current = attempt.id;
      if (paymentMethod === 'cash') {
        if (!physicalCodEligible) {
          setFailed(
            lang === 'ar'
              ? 'الدفع النقدي متاح فقط للتوصيل داخل ليبيا.'
              : 'Cash payment is available only for deliveries in Libya.',
          );
          return;
        }
        const orderNumber = `LHA${Date.now().toString().slice(-8)}`;
        const displaySubtotal = quote.displaySubtotal;
        const displayShippingTotal = quote.displayShipping;
        const displayTotal = quote.displayTotal;
        const displayItems = payload.items.map((item, index) => ({
          ...item,
          displayUnitPrice: convert(item.unitPrice) ?? item.unitPrice,
          displayLineTotal: quote.lineAmount(items[index]),
        }));
        const result = await createOrder(
          {
            ...payload,
            items: displayItems,
            email: form.email.trim(),
            userId: auth.user?.id || null,
            total,
            displaySubtotal,
            displayShippingTotal,
            displayTotal,
            canonicalCurrency: SITE.currency,
            displayCurrency: currency,
            paymentMethod: 'cash_on_delivery',
            paymentStatus: 'pending',
            // A saved draft is not a Center Vision acceptance or dispatched parcel.
            orderStatus: 'pending',
            fulfillmentStatus: 'unfulfilled',
            orderNumber,
            createdAt: new Date().toISOString(),
            idempotencyKey: idempotencyRef.current,
            subtotal,
            shippingTotal: shippingEstimate,
            shippingRate: {
              countryCode: shipping.countryCode,
              amount: shipping.amount,
              currency: shipping.currency,
              originalAmount: shipping.originalRate?.amount ?? shipping.amount,
              originalCurrency: shipping.originalRate?.currency ?? shipping.currency,
              discountReason: shipping.discountReason || null,
            },
            taxTotal: 0,
            discountTotal: 0,
          },
          { idempotencyKey: idempotencyRef.current },
        );
        const confirmedNumber = result?.order?.orderNumber || orderNumber;
        let canonicalNumber = confirmedNumber;
        const orderMessage = [
          `Order number: ${confirmedNumber}`,
          `Customer: ${payload.customer.name}`,
          `Email: ${payload.customer.email}`,
          `Phone: ${payload.customer.phone || 'Not provided'}`,
          `Payment: Cash on Delivery`,
          `Address: ${[
            payload.shipping?.address,
            payload.shipping?.apartment,
            payload.shipping?.city,
            payload.shipping?.state,
            payload.shipping?.postal,
            payload.shipping?.country,
          ]
            .filter(Boolean)
            .join(', ')}`,
          '',
          'Items:',
          ...displayItems.map(
            (item) =>
              `${item.quantity} × ${item.name} — ${item.displayLineTotal.toFixed(2)} ${currency}`,
          ),
          '',
          `Subtotal: ${displaySubtotal.toFixed(2)} ${currency}`,
          `Shipping: ${displayShippingTotal.toFixed(2)} ${currency}`,
          `Total: ${displayTotal.toFixed(2)} ${currency}`,
        ].join('\n');
        try {
          const notification = await sendFormspree(
            {
              formType: 'order',
              message: orderMessage,
              email: payload.customer.email,
              orderNumber: confirmedNumber,
              paymentMethod: 'Cash on Delivery',
              paymentStatus: 'Pending',
              customerName: payload.customer.name,
              customerEmail: payload.customer.email,
              customerPhone: payload.customer.phone,
              // Keep the transport payload compact; the complete human-readable
              // order is already included in `message` above.
              subtotal: displaySubtotal,
              shippingTotal: displayShippingTotal,
              total: displayTotal,
              currency,
              canonicalSubtotal: subtotal,
              canonicalShippingTotal: shippingEstimate,
              canonicalTotal: total,
              canonicalCurrency: SITE.currency,
              language: lang,
              createdAt: new Date().toISOString(),
              syncPayload: {
                idempotencyKey: idempotencyRef.current,
                email: payload.customer.email,
                currency: SITE.currency,
                paymentMethod: 'cash_on_delivery',
                shipping: {
                  ...(payload.shipping || {}),
                  phone: payload.customer.phone || undefined,
                  locale: lang,
                },
                items: payload.items.map((item) => ({
                  productId: item.id,
                  type: item.type,
                  fulfillmentType:
                    item.fulfillmentType || (item.type === 'product' ? 'physical' : undefined),
                  variantId: item.sku ? `${item.id}:${item.sku}` : `${item.type}:${item.id}`,
                  sku: item.sku || null,
                  quantity: item.quantity,
                  registrationId: item.registrationId || null,
                })),
              },
            },
            `New LHA order ${confirmedNumber}`,
          );
          canonicalNumber = notification.orderNumber;
          updateLocalOrderNumber(idempotencyRef.current, canonicalNumber);
        } catch (notificationError) {
          console.error('Order email notification failed', notificationError);
          setFailed(
            lang === 'ar'
              ? 'ما وصلناش تأكيد الطلب. حقيبتك محفوظة وتقدر تعاود تأكيد الطلب نقداً.'
              : 'Your order could not be fully confirmed. Your bag is saved. Try placing the cash order again.',
          );
          return;
        }
        const receipt = { number: canonicalNumber, email: payload.customer.email };
        setOrderConfirmed(receipt);
        // A refreshed receipt opens the verified tracker for the same order.
        navigate('/checkout', { replace: true, state: { receipt } });
        removePurchased(items);
        clearCheckoutDraft(auth.user?.id);
        clearCheckoutAttempt(auth.user?.id);
        return;
      }
      const session = await createCheckoutSession({ ...payload, idempotencyKey: attempt.id });
      if (session?.url) {
        window.location.href = session.url;
        return;
      }
      setFailed(onlinePaymentFailed);
    } catch {
      // Never fake success — surface a clear message instead.
      setFailed(
        paymentMethod === 'cash'
          ? lang === 'ar'
            ? 'تعذر حفظ طلب الدفع عند الاستلام. تحقق من البيانات وحاول مرة أخرى.'
            : 'We could not save your cash-on-delivery order. Check your details and try again.'
          : onlinePaymentFailed,
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <Seo title={t.checkout.title} description={t.checkout.title} path="/checkout" noindex />
      <CheckoutHeading />

      <section className="checkout-section">
        <div className="container checkout-grid">
          <CheckoutSummary quote={quote} />
          <div className="checkout-main">
            {!auth.user && !checkoutMode && (
              <section className="checkout-entry" aria-labelledby="checkout-entry-title">
                <h2 id="checkout-entry-title">
                  {pick({ en: 'How would you like to checkout?', ar: 'كيف تريد إكمال الدفع؟' })}
                </h2>
                <div className="checkout-entry-actions">
                  <button
                    className="btn-primary"
                    onClick={() => {
                      setCheckoutMode('guest');
                      trackEvent('guest_checkout_selected');
                      requestAnimationFrame(() =>
                        formRef.current
                          ?.querySelector('input[type=email]')
                          ?.focus({ preventScroll: true }),
                      );
                    }}
                  >
                    {pick({ en: 'Checkout as Guest', ar: 'الدفع كضيف' })}
                  </button>
                  <Link
                    className="btn-secondary"
                    to="/account?returnTo=%2Fcheckout"
                    onClick={() => {
                      prepareCheckoutSignIn();
                      trackEvent('sign_in_from_checkout');
                    }}
                  >
                    {pick({ en: 'Sign In', ar: 'تسجيل الدخول' })}
                  </Link>
                  <Link
                    className="checkout-create"
                    to="/account?mode=signup&returnTo=%2Fcheckout"
                    onClick={() => {
                      prepareCheckoutSignIn();
                      trackEvent('account_create_from_checkout');
                    }}
                  >
                    {pick({ en: 'Create Account', ar: 'إنشاء حساب' })}
                  </Link>
                </div>
              </section>
            )}
            {(auth.user || checkoutMode) && (
              <>
                {!configured && paymentMethod === 'online' && (
                  <div className="notice notice--info" role="status">
                    <h2>{t.checkout.notConfiguredTitle}</h2>
                    <p>{t.checkout.notConfigured}</p>
                    <Link to="/contact" className="btn-primary block">
                      {t.checkout.contactToOrder}
                    </Link>
                  </div>
                )}

                <form
                  className="checkout-form"
                  ref={formRef}
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit();
                  }}
                  noValidate
                >
                  <fieldset className="form-block">
                    <legend>{t.checkout.contact}</legend>
                    <label className="field">
                      <span>{t.checkout.email}</span>
                      <input
                        type="email"
                        dir="ltr"
                        required
                        value={form.email}
                        onChange={set('email')}
                        autoComplete="email"
                        aria-describedby={errors.email ? 'checkout-email-error' : undefined}
                        aria-invalid={!!errors.email}
                      />
                      {errors.email && (
                        <span id="checkout-email-error" className="form-error">
                          {errors.email}
                        </span>
                      )}
                    </label>
                    <label className="field">
                      <span>
                        {t.checkout.phone}{' '}
                        <small>{pick({ en: '(optional)', ar: '(اختياري)' })}</small>
                      </span>
                      <input
                        type="tel"
                        dir="ltr"
                        value={form.phone}
                        onChange={set('phone')}
                        autoComplete="tel"
                      />
                    </label>
                  </fieldset>

                  {digitalOnly ? (
                    <div className="notice notice--muted">
                      {items.some((i) => i.type === 'training') && (
                        <p>
                          {lang === 'ar'
                            ? 'نرسل تفاصيل الوصول إلى بريد الطلب بعد تأكيد الدفع.'
                            : 'Digital delivery by email after payment is confirmed.'}
                        </p>
                      )}
                      {items.some((i) => i.type === 'event') && (
                        <p>
                          {lang === 'ar'
                            ? 'سيصلك تأكيد التسجيل في الفعالية عبر البريد الإلكتروني.'
                            : 'Event registration confirmation by email.'}
                        </p>
                      )}
                    </div>
                  ) : (
                    <fieldset className="form-block">
                      <legend>{t.checkout.delivery}</legend>
                      {auth.user && savedAddresses.length > 0 && (
                        <div className="field saved-address-picker">
                          <label htmlFor="checkout-saved-address">
                            {pick({ en: 'Saved address', ar: 'العنوان المحفوظ' })}
                          </label>
                          <select
                            id="checkout-saved-address"
                            value={selectedAddressId}
                            onChange={(event) => {
                              const address = savedAddresses.find(
                                (row) => row.id === event.target.value,
                              );
                              if (address) applySavedAddress(address);
                              else {
                                addressEdited.current = true;
                                setSelectedAddressId('');
                                setForm((f) => ({
                                  ...f,
                                  address: '',
                                  apartment: '',
                                  city: '',
                                  state: '',
                                  postal: '',
                                }));
                              }
                            }}
                          >
                            <option value="">
                              {pick({ en: 'Enter an address', ar: 'أدخل عنواناً' })}
                            </option>
                            {savedAddresses.map((address) => (
                              <option key={address.id} value={address.id}>
                                {address.label || 'Home'} —{' '}
                                {address.address_line_1 || address.line1}, {address.city}
                              </option>
                            ))}
                          </select>
                          <Link
                            to="/account?section=addresses&returnTo=%2Fcheckout"
                            className="inline-link"
                          >
                            {pick({ en: 'Change or add address', ar: 'تغيير أو إضافة عنوان' })}
                          </Link>
                        </div>
                      )}
                      {isLibyaAddress && (
                        <p className="field-help">
                          {pick({
                            en: 'Estimated delivery: 24–48 hours',
                            ar: 'مدة التوصيل المتوقعة: 24–48 ساعة',
                          })}
                        </p>
                      )}
                      {hasPhysical && !digitalOnly && items.some((i) => i.type !== 'product') && (
                        <p className="notice notice--muted">
                          {pick({
                            en: 'Only gear ships to this address. Digital delivery uses your checkout email.',
                            ar: 'نوصّل المنتجات لهذا العنوان. التسليم الرقمي يكون على بريد الطلب.',
                          })}
                        </p>
                      )}
                      <div className="field-row">
                        <label className="field">
                          <span>{t.checkout.firstName}</span>
                          <input
                            value={form.firstName}
                            onChange={set('firstName')}
                            autoComplete="given-name"
                            aria-describedby={
                              errors.firstName ? 'checkout-firstName-error' : undefined
                            }
                            aria-invalid={!!errors.firstName}
                          />
                          {errors.firstName && (
                            <span id="checkout-firstName-error" className="form-error">
                              {errors.firstName}
                            </span>
                          )}
                        </label>
                        <label className="field">
                          <span>{t.checkout.lastName}</span>
                          <input
                            value={form.lastName}
                            onChange={set('lastName')}
                            autoComplete="family-name"
                            aria-describedby={
                              errors.lastName ? 'checkout-lastName-error' : undefined
                            }
                            aria-invalid={!!errors.lastName}
                          />
                          {errors.lastName && (
                            <span id="checkout-lastName-error" className="form-error">
                              {errors.lastName}
                            </span>
                          )}
                        </label>
                      </div>
                      <div className="field">
                        <label htmlFor="checkout-country">{t.checkout.country}</label>
                        <CountrySelect
                          id="checkout-country"
                          value={country}
                          onChange={changeCountry}
                          required
                          aria-describedby={errors.country ? 'checkout-country-error' : undefined}
                        />
                        {errors.country && (
                          <span id="checkout-country-error" className="form-error">
                            {errors.country}
                          </span>
                        )}
                      </div>
                      <label className="field">
                        <span>{t.checkout.address}</span>
                        <input
                          value={form.address}
                          onChange={set('address')}
                          autoComplete="address-line1"
                          aria-describedby={errors.address ? 'checkout-address-error' : undefined}
                          aria-invalid={!!errors.address}
                        />
                        {errors.address && (
                          <span id="checkout-address-error" className="form-error">
                            {errors.address}
                          </span>
                        )}
                      </label>
                      {!isLibyaAddress && (
                        <label className="field">
                          <span>{t.checkout.apartment}</span>
                          <input
                            value={form.apartment}
                            onChange={set('apartment')}
                            autoComplete="address-line2"
                          />
                        </label>
                      )}
                      <div className="field-row">
                        <label className="field">
                          <span>{t.checkout.city}</span>
                          <input
                            value={form.city}
                            onChange={set('city')}
                            autoComplete="address-level2"
                            aria-describedby={errors.city ? 'checkout-city-error' : undefined}
                            aria-invalid={!!errors.city}
                          />
                          {errors.city && (
                            <span id="checkout-city-error" className="form-error">
                              {errors.city}
                            </span>
                          )}
                        </label>
                        {!isLibyaAddress && (
                          <>
                            <label className="field">
                              <span>{t.checkout.state}</span>
                              <input
                                value={form.state}
                                onChange={set('state')}
                                autoComplete="address-level1"
                                aria-describedby={errors.state ? 'checkout-state-error' : undefined}
                                aria-invalid={!!errors.state}
                                required={addressRequirements?.regionRequired}
                              />
                              {errors.state && (
                                <span id="checkout-state-error" className="form-error">
                                  {errors.state}
                                </span>
                              )}
                            </label>
                            <label className="field">
                              <span>{t.checkout.postal}</span>
                              <input
                                value={form.postal}
                                onChange={set('postal')}
                                autoComplete="postal-code"
                                inputMode="text"
                                aria-describedby={
                                  errors.postal ? 'checkout-postal-error' : undefined
                                }
                                aria-invalid={!!errors.postal}
                                required={addressRequirements?.postalCodeRequired}
                              />
                              {errors.postal && (
                                <span id="checkout-postal-error" className="form-error">
                                  {errors.postal}
                                </span>
                              )}
                            </label>
                          </>
                        )}
                      </div>
                    </fieldset>
                  )}

                  <fieldset className="form-block payment-methods">
                    <legend>{lang === 'ar' ? 'طريقة الدفع' : 'Payment method'}</legend>
                    {physicalCodEligible ? (
                      <label
                        className={`payment-choice ${paymentMethod === 'cash' ? 'active' : ''}`}
                      >
                        <input
                          type="radio"
                          checked={paymentMethod === 'cash'}
                          onChange={() => setPaymentMethod('cash')}
                        />
                        <span>
                          <strong>
                            {lang === 'ar' ? 'الدفع نقداً عند الاستلام' : 'Cash on Delivery'}
                          </strong>
                          <small>
                            {lang === 'ar'
                              ? 'متاح لعناوين التوصيل داخل ليبيا فقط'
                              : 'Available for delivery addresses in Libya only'}
                          </small>
                        </span>
                      </label>
                    ) : (
                      <p className="notice notice--muted" role="status">
                        {hasNonCodItems
                          ? pick({
                              en: 'Cash on delivery is for physical goods. Training and event entries require online payment.',
                              ar: 'الدفع عند الاستلام للمنتجات المادية. التدريب وتسجيل الفعاليات يحتاجان إلى الدفع الإلكتروني.',
                            })
                          : pick({
                              en: 'Cash payment is available only for eligible physical products delivered within Libya.',
                              ar: 'الدفع النقدي متاح فقط للمنتجات المادية المؤهلة للتوصيل داخل ليبيا.',
                            })}
                      </p>
                    )}
                    <label
                      className={`payment-choice ${configured && paymentMethod === 'online' ? 'active' : ''}`}
                    >
                      <input
                        type="radio"
                        disabled={!configured}
                        checked={configured && paymentMethod === 'online'}
                        onChange={() => setPaymentMethod('online')}
                      />
                      <span>
                        <strong>{lang === 'ar' ? 'الدفع الإلكتروني' : 'Online payment'}</strong>
                        <small>
                          {configured
                            ? pick({
                                en: 'Continue to secure payment',
                                ar: 'المتابعة إلى الدفع الآمن',
                              })
                            : pick({ en: 'Currently unavailable', ar: 'غير متاح حالياً' })}
                        </small>
                      </span>
                    </label>
                  </fieldset>

                  {eligibilityNotice && (
                    <div className="notice notice--info" role="status">
                      {eligibilityNotice}
                    </div>
                  )}
                  {errors.payment && (
                    <div className="form-error" role="alert">
                      {errors.payment}
                    </div>
                  )}

                  <label className="field-check">
                    <input
                      type="checkbox"
                      checked={agree}
                      onChange={(e) => {
                        setAgree(e.target.checked);
                        setErrors((current) => ({ ...current, agree: undefined }));
                      }}
                      aria-describedby={errors.agree ? 'checkout-agree-error' : undefined}
                      aria-invalid={!!errors.agree}
                    />
                    <span>
                      {pick({ en: 'I agree to the', ar: 'أوافق على' })}{' '}
                      <Link to="/terms" className="inline-link">
                        {t.nav.terms}
                      </Link>{' '}
                      {pick({ en: 'and', ar: 'و' })}{' '}
                      <Link to="/refund-policy" className="inline-link">
                        {pick({ en: 'Refund Policy', ar: 'سياسة الاسترداد' })}
                      </Link>
                    </span>
                  </label>
                  {errors.agree && (
                    <span id="checkout-agree-error" className="form-error">
                      {errors.agree}
                    </span>
                  )}

                  {shippingQuoteRequired && (
                    <div className="notice notice--info" role="status">
                      <p>{pick(SHIPPING_MESSAGES.quoteRequired)}</p>
                      <Link to="/contact" className="btn-secondary block">
                        {t.checkout.contactToOrder}
                      </Link>
                    </div>
                  )}

                  {failed && (
                    <div className="notice notice--info" role="alert">
                      <p>{failed}</p>
                      {!hasTrainingItems && (
                        <Link to="/contact" className="btn-secondary block">
                          {t.checkout.contactToOrder}
                        </Link>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    aria-busy={busy}
                    className="btn-primary block"
                    disabled={
                      busy ||
                      !rateReady ||
                      shippingQuoteRequired ||
                      (paymentMethod === 'online' && !configured)
                    }
                  >
                    {busy
                      ? t.checkout.processing
                      : paymentMethod === 'cash'
                        ? `${lang === 'ar' ? 'تأكيد الطلب نقداً' : 'Place Cash Order'} · ${quote.totalLabel}`
                        : configured
                          ? `${t.checkout.pay} · ${quote.totalLabel}`
                          : t.checkout.placeOrder}
                  </button>

                  <Link to="/cart" className="link-btn">
                    <Icon name="back" size={18} /> {t.checkout.backToCart}
                  </Link>
                </form>
              </>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
