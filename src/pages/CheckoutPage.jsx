import BankTransfer from '../components/checkout/BankTransfer';
import { pendingTransfers, startTransfer, transferQuote } from '../services/bankTransfer';
import { inventoryState } from '../hooks/useCatalogInventory';
import { checkoutEmailMatches, checkoutErrors, phoneDigits } from '../utils/checkoutValidation';
import { currentCommerceSetting } from '../services/commerceSettings';
import { rememberTrackingEmail } from '../services/orderVerification';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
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
import {
  bankTransferEnabled,
  hostedPaymentMethod,
  isPaymentsConfigured,
  createCheckoutSession,
  isTrainingCashConfigured,
  usePaymentSettings,
} from '../utils/payments';
import { useTrainingOffers } from '../services/trainingOffers';
import { rememberHostedCheckout, resumeHostedCheckout } from '../services/hostedCheckout';
import { rememberCashAttempt } from '../services/cashJournal';
import { checkoutTerms } from '../utils/checkoutTerms';
import {
  beginCashSubmission,
  watchCashSubmission,
  checkoutFailure,
  checkoutPaused,
  recoverCashAttempt,
  settleCashAttempt,
} from '../services/cashRecovery';
import { captureActivity, trackEvent } from '../utils/analytics';
import { useStorefrontView } from '../hooks/usePageTracking';
import Seo from '../components/common/Seo';
import CheckoutSummary from '../components/checkout/CheckoutSummary';
import useBagQuote from '../hooks/useBagQuote';
import {
  checkoutAttempt,
  cashOrderIdentity,
  clearCheckoutDraft,
  currentCheckoutDraft,
  hasPendingCashAttempt,
  prepareCheckoutSignIn,
  readCheckoutDraft,
  saveCheckoutDraft,
} from '../services/checkoutSession';
import EmptyState from '../components/common/EmptyState';
import TrainingPaymentNotice from '../components/training/TrainingPaymentNotice';
import { sendFormspree } from '../services/formspree';
import { listAddresses } from '../services/account/addressService';
import { canSubmitCodCart, validTrainingSelection } from '../utils/commerceGuard';

function CheckoutHeading() {
  const { t } = useLanguage();
  return (
    <header className="container checkout-heading">
      <Link to="/cart">
        <Icon name="back" size={18} />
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
  const [paymentPending, setPaymentPending] = useState(true);
  const [offersPending, setOffersPending] = useState(true);
  const { t, pick, lang } = useLanguage();
  const { items, subtotal, digitalOnly, hasPhysical, removePurchased, inventorySnapshot } =
    useCart();
  const { currency, countryCode, setCountryCode, convert, rateReady, rateStatus, usdToLydRate } =
    useCommerce();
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
  // A previously checked box is not evidence for the other language.
  useLayoutEffect(() => setAgree(false), [lang]);
  const [preferredMethod, setPaymentMethod] = useState('');
  const [orderConfirmed, setOrderConfirmed] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [verification, setVerification] = useState(null);
  const [failed, setFailed] = useState('');
  const [checkoutMode, setCheckoutMode] = useState(auth.user ? 'account' : restored ? 'guest' : '');
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const attemptRef = useRef(null);
  const submitting = useRef(false);
  const formRef = useRef(null);
  const receiptTitle = useRef(null);
  useEffect(() => {
    if (orderConfirmed) receiptTitle.current?.focus();
  }, [orderConfirmed]);
  // A partially entered destination can already determine cash eligibility.
  // The late default-address response must not change a shopper's selection.
  const addressEdited = useRef(
    Object.entries(restored ?? {}).some(
      ([key, value]) => key !== 'email' && key !== 'phone' && value,
    ),
  );
  const phoneEdited = useRef(Boolean(restored?.phone));
  const draftRef = useRef(null);
  const hasItems = items.length > 0;
  const ownerReady = !auth.loading && !auth.recovering && auth.sessionConfirmed !== false;
  const scope = auth.user?.id || 'guest';
  const [transfer, setTransfer] = useState(null);
  const payment = usePaymentSettings(setPaymentPending, hasItems && !orderConfirmed && !transfer);
  const [savedTransfers, setSavedTransfers] = useState(() => pendingTransfers(scope));
  // An interrupted cart debit can outlive both the tab and its private
  // draft. Reuse checkout's existing owner fields as a read-only path.
  // The journal alone never authorizes showing the order or buying again.
  const recoveryOnly = ownerReady && !hasItems && !orderConfirmed && hasPendingCashAttempt(scope);
  const ownerReadyRef = useRef(ownerReady);
  useLayoutEffect(() => {
    ownerReadyRef.current = ownerReady;
  }, [ownerReady]);
  useLayoutEffect(() => {
    if (checkoutMode && (hasItems || recoveryOnly) && !orderConfirmed) {
      const revision = saveCheckoutDraft(auth.user?.id, form);
      draftRef.current = { form, revision };
    }
  }, [form, checkoutMode, hasItems, orderConfirmed, auth.user?.id, recoveryOnly]);

  // Storage may be locked, so also guard the in-memory generation of the
  // form. A late receipt must not navigate away from a newer destination.
  const ownsDraft = (draft) =>
    mounted.current &&
    ownerReadyRef.current &&
    draftRef.current === draft &&
    (draft.revision === null || currentCheckoutDraft(auth.user?.id, draft.revision));

  useEffect(() => {
    if (auth.user?.email) {
      setForm((current) =>
        current.email === auth.user.email ? current : { ...current, email: auth.user.email },
      );
      setCheckoutMode('account');
    }
  }, [auth.user?.id, auth.user?.email]);
  useStorefrontView('begin_checkout', items.length && !orderConfirmed ? 'checkout' : null);

  const set = (k) => (e) => {
    const value = k === 'phone' ? phoneDigits(e.target.value) : e.target.value;
    setForm((f) => ({ ...f, [k]: value }));
    setErrors((current) => ({ ...current, [k]: undefined }));
    if (k === 'phone') phoneEdited.current = true;
    if (!['email', 'phone'].includes(k)) {
      addressEdited.current = true;
      setSelectedAddressId('');
    }
  };
  const country = form.country || countryCode;
  const shippingCountryCode = isSupportedCountryCode(country) ? String(country).toUpperCase() : '';
  const addressRequirements = getAddressRequirements(shippingCountryCode);
  const isLibyaAddress = shippingCountryCode === 'LY';
  const hasTrainingItems = items.some((item) => item.type === 'training');
  const hostedCountry = shippingCountryCode;
  const hostedMethod = hostedPaymentMethod(payment.methods, hostedCountry, currency);
  const trainingCash = isTrainingCashConfigured(payment, 'LY');
  const transferOffered = bankTransferEnabled(payment, 'LY');
  const transferConfigured = transferOffered && rateStatus === 'ready';
  const needsPaymentCountry = !shippingCountryCode && isPaymentsConfigured(payment.methods);
  const needsOffers =
    hasTrainingItems &&
    (trainingCash || transferOffered || needsPaymentCountry || Boolean(hostedMethod));
  const trainingOffers = useTrainingOffers(needsOffers, needsOffers ? setOffersPending : undefined);
  const checkingMethods =
    (paymentPending && !payment.methods.length) ||
    (offersPending && needsOffers && !trainingOffers) ||
    (rateStatus === 'loading' && transferOffered && isLibyaAddress);
  const checkingLabel = pick({ en: 'Checking payment options…', ar: 'جارٍ التحقق من طرق الدفع…' });
  // A restored foreign address must not hide the selector needed to change it.
  // Validate the bag independently, then enforce LY on the actual cash address.
  const localBag = useMemo(
    () => canSubmitCodCart(items, 'LY', trainingOffers),
    [items, trainingOffers],
  );
  const cashBag = (!hasTrainingItems || trainingCash) && localBag;
  const transferBag = transferConfigured && localBag;
  const transferEligible = transferBag && isLibyaAddress;
  const codEligible = cashBag && isLibyaAddress;
  const configured =
    (!hasPhysical || isLibyaAddress) &&
    Boolean(hostedMethod) &&
    validTrainingSelection(items, trainingOffers);
  const paymentMethod =
    configured && preferredMethod === 'online'
      ? 'online'
      : transferEligible && (preferredMethod === 'bank_transfer' || !codEligible)
        ? 'bank_transfer'
        : codEligible
          ? 'cash'
          : 'online';
  const transferring = paymentMethod === 'bank_transfer';
  const needsAddress = recoveryOnly || !digitalOnly || paymentMethod !== 'online';
  const showAddress =
    needsAddress ||
    needsPaymentCountry ||
    (hasTrainingItems && (cashBag || transferOffered) && !isLibyaAddress);

  const changeCountry = (nextCode) => {
    const normalized = normalizeCountryCode(nextCode);
    addressEdited.current = true;
    setSelectedAddressId('');
    // Do not submit hidden fields from a previous foreign address. A saved
    // Libyan address and an existing recovery attempt keep their original data.
    setForm((current) => ({
      ...current,
      country: normalized,
      ...(normalized === 'LY' && (current.country || countryCode) !== 'LY'
        ? { state: '', postal: '' }
        : {}),
    }));
    setCountryCode(normalized);
    setErrors((current) => ({
      ...current,
      country: undefined,
      postal: undefined,
      state: undefined,
    }));
    setPaymentMethod('');
  };

  const applySavedAddress = (address, preservePhone = false) => {
    if (!address) return;
    const nextCountry = normalizeCountryCode(address.country, '');
    if (!nextCountry) return;
    setSelectedAddressId(address.id || '');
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
      phone: preservePhone ? current.phone : address.phone || current.phone,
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
        const list = rows.filter((row) => normalizeCountryCode(row.country, ''));
        setSavedAddresses(list);
        const preferred = list.find((row) => row.is_default) || list[0];
        if (preferred && !addressEdited.current) applySavedAddress(preferred, phoneEdited.current);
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
  const foreignDelivery = hasPhysical && shippingCountryCode && !isLibyaAddress;
  const needsDestination = !shippingCountryCode && showAddress;
  const total = subtotal + shippingEstimate;
  const transferTotal = useMemo(
    () =>
      transferEligible && !shippingQuoteRequired && quote.priced !== false
        ? transferQuote(items, shipping.amount, usdToLydRate)
        : null,
    [items, shipping.amount, shippingQuoteRequired, quote.priced, transferEligible, usdToLydRate],
  );

  // A Web Lock, IndexedDB fallback or receipt read may outlive the
  // customer's approval. Compare committed business values, not the array
  // identity: refreshing an identical inventory must not interrupt checkout.
  // A refreshed quote with the same price and stock can outlive an old handler.
  // Check its committed lifetime at the instant of dispatch, even if the
  // background tab has not yet delivered the expiry timer.
  const stockAtDispatch = useRef(inventorySnapshot);
  useLayoutEffect(() => {
    stockAtDispatch.current = inventorySnapshot;
  }, [inventorySnapshot]);
  const approval = useRef(0);
  const selection = useMemo(
    () =>
      JSON.stringify(
        items.map((item) => [
          item.key,
          item.type,
          item.id,
          item.sku,
          item.quantity,
          item.price,
          item.purchaseOption,
          item.registrationId,
          item.eventPublicId,
        ]),
      ),
    [items],
  );
  useLayoutEffect(() => {
    approval.current++;
  }, [
    selection,
    agree,
    lang,
    currency,
    paymentMethod,
    codEligible,
    transferTotal,
    configured,
    hostedCountry,
    hostedMethod,
    rateReady,
    ownerReady,
    quote.priced,
    quote.displaySubtotal,
    quote.displayShipping,
    quote.displayTotal,
    total,
  ]);

  const lastReceipt = location.state?.receipt;
  const unverified = pick({
    en: 'We could not verify this order. Check the original details or contact support.',
    ar: 'تعذر التحقق من الطلب. راجع بيانات الطلب الأصلية أو تواصل مع الدعم.',
  });
  const blocked = quote.priced === false || (hasTrainingItems && !cashBag);
  // Do not require a currently purchasable tier for a receipt from an older
  // submission. This route has no write path, even when the order is absent.
  useEffect(() => {
    if (
      auth.loading ||
      auth.recovering ||
      auth.sessionConfirmed === false ||
      busy ||
      orderConfirmed ||
      transfer ||
      !isLibyaAddress ||
      lastReceipt?.number
    )
      return;
    const draft = draftRef.current;
    if (
      !draft?.form.email ||
      (auth.user && draft.form.email.trim().toLowerCase() !== auth.user.email?.trim().toLowerCase())
    )
      return;
    // Keep automatic resumption for a surviving checkout draft. For a
    // fresh empty-bag form wait for an explicit verification request.
    if (recoveryOnly && !restored && verification?.form !== form) return;
    let controller;
    async function resume() {
      if (submitting.current || !ownsDraft(draft)) return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const saved = await recoverCashAttempt({
        scope,
        form: draft.form,
        locale: lang,
        // A remounted checkout can have missed the original confirmation even
        // when the product is still available. Never race our own submission.
        blocked: blocked || !attemptRef.current,
        signal,
      });
      if (signal.aborted || submitting.current || !ownsDraft(draft)) return;
      if (!saved) {
        if (recoveryOnly && verification?.form === form) setFailed(unverified);
        return;
      }
      const { attempt, lines, number } = saved;
      rememberTrackingEmail(auth.user?.id, number, draft.form.email);
      const receipt = { number, scope };
      setOrderConfirmed(receipt);
      const first = await settleCashAttempt(attempt, lines, number, removePurchased);
      if (first !== null && ownsDraft(draft)) {
        clearCheckoutDraft(auth.user?.id, draft.revision);
        navigate('/checkout', { replace: true, state: { receipt } });
      }
    }
    const refresh = () => {
      void resume().catch(() => {
        // A failed lookup does not authorize any new order or identity change.
        if (recoveryOnly && verification?.form === form && ownsDraft(draft)) setFailed(unverified);
      });
    };
    const unsubscribe = watchCashSubmission(scope, refresh);
    refresh();
    return () => {
      unsubscribe();
      controller?.abort();
    };
  }, [
    form,
    verification,
    unverified,
    restored,
    recoveryOnly,
    hasItems,
    auth.loading,
    auth.recovering,
    auth.sessionConfirmed,
    auth.user?.id,
    auth.user?.email,
    busy,
    orderConfirmed,
    transfer,
    isLibyaAddress,
    lastReceipt?.number,
    lang,
    blocked,
    scope,
    navigate,
    removePurchased,
  ]);
  if (
    !orderConfirmed &&
    lastReceipt?.number &&
    !auth.loading &&
    (lastReceipt.scope === undefined || lastReceipt.scope === (auth.user?.id || 'guest'))
  ) {
    return <Navigate replace to={`/order-tracking/${encodeURIComponent(lastReceipt.number)}`} />;
  }

  if (ownerReady && transfer) {
    return (
      <>
        <Seo title={t.checkout.title} description={t.checkout.title} path="/checkout" noindex />
        <BankTransfer
          transfer={transfer}
          removePurchased={removePurchased}
          onClose={() => {
            attemptRef.current = null;
            setSavedTransfers(pendingTransfers(scope));
            setTransfer(null);
            setAgree(false);
          }}
        />
      </>
    );
  }
  const recoveryLinks = ownerReady && !orderConfirmed && savedTransfers.length > 0 && (
    <div className="container button-row">
      {savedTransfers.map((record) => (
        <button
          key={record.orderNumber}
          type="button"
          className="btn-secondary"
          disabled={busy}
          onClick={() => setTransfer({ record })}
        >
          {pick({ en: 'Check bank transfer', ar: 'مراجعة التحويل المصرفي' })}{' '}
          <bdi>{record.orderNumber}</bdi>
        </button>
      ))}
    </div>
  );

  if (orderConfirmed || (!hasItems && !recoveryOnly)) {
    return (
      <>
        <Seo title={t.checkout.title} description={t.checkout.title} path="/checkout" noindex />
        {!orderConfirmed && <CheckoutHeading />}
        {recoveryLinks}
        {orderConfirmed && (
          <section className="checkout-state">
            <div className="container">
              <div className="order-confirmed">
                <Icon name="check" size={26} />
                <h1 ref={receiptTitle} tabIndex={-1}>
                  {lang === 'ar' ? 'تم استلام طلبك' : 'Order received'}
                </h1>
                <p>
                  {lang === 'ar' ? 'رقم الطلب' : 'Order number'}:{' '}
                  <strong>
                    <bdi>{orderConfirmed.number}</bdi>
                  </strong>
                </p>
                <p>
                  {lang === 'ar'
                    ? 'الدفع نقدًا. سنتواصل معك لتأكيد الطلب.'
                    : 'Cash on delivery selected. We will contact you to confirm the order.'}
                </p>
                <div className="button-row">
                  <Link
                    to={`/order-tracking/${encodeURIComponent(orderConfirmed.number)}`}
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
          <section className="checkout-state">
            <div className="container">
              {auth.loading ? (
                <p role="status" className="checkout-progress">
                  {t.common.loading}…
                </p>
              ) : (
                <EmptyState
                  icon="bag"
                  message={t.checkout.emptyCart}
                  action={{ label: t.cart.startShopping, to: '/shop' }}
                />
              )}
            </div>
          </section>
        )}
      </>
    );
  }

  // An unselected country must not strand a valid plan behind preflight.
  if (
    !recoveryOnly &&
    !configured &&
    hasTrainingItems &&
    !cashBag &&
    !transferBag &&
    !needsPaymentCountry &&
    !(transferOffered && localBag && !isLibyaAddress)
  ) {
    return (
      <>
        <Seo title={t.checkout.title} description={t.checkout.title} path="/checkout" noindex />
        <CheckoutHeading />
        {recoveryLinks}
        <section className="checkout-state">
          <div className="container">
            {checkingMethods ? (
              <p className="checkout-progress" role="status">
                {checkingLabel}
              </p>
            ) : (
              <TrainingPaymentNotice>
                {hasPhysical && (
                  <p>
                    {pick({
                      en: 'To order gear separately, remove the training plan from your bag.',
                      ar: 'لطلب المنتجات وحدها، أزل برنامج التدريب من حقيبتك.',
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
            )}
          </div>
        </section>
      </>
    );
  }

  const validate = () => {
    const e = checkoutErrors(
      {
        form,
        user: auth.user,
        country: shippingCountryCode,
        needsAddress,
        paymentMethod,
        cashBag,
        currency,
        rateReady,
        hasPhysical,
        shippingQuoteRequired,
        agree,
      },
      { t, pick, lang },
    );
    setErrors(e);
    if (Object.keys(e).length)
      requestAnimationFrame(() =>
        formRef.current
          ?.querySelector(
            '[aria-invalid="true"], button[aria-describedby="checkout-country-error"]',
          )
          ?.focus(),
      );
    return Object.keys(e).length === 0;
  };

  const requiredField = pick({ en: 'This field is required.', ar: 'هذا الحقل مطلوب.' });
  const onlinePaymentFailed = pick({
    en: 'We could not open secure payment. Your order was not confirmed. Please try again.',
    ar: 'تعذّر فتح صفحة الدفع الآمن. لم يتأكد طلبك. أعد المحاولة.',
  });
  // A lock, a storage write or a hosted receipt lookup may outlive the
  // initiating quote. Check again only before issuing a new order/session.
  const currentTerms = () =>
    (!hasPhysical || inventoryState(stockAtDispatch.current) !== 'stale') &&
    currentCommerceSetting(payment) &&
    (!hasTrainingItems || validTrainingSelection(items, trainingOffers));
  const submit = async () => {
    if (!hasItems) {
      if (recoveryOnly) {
        setFailed('');
        if (!isLibyaAddress || !checkoutEmailMatches(form.email, auth.user)) setFailed(unverified);
        else setVerification({ form });
      }
      return;
    }
    if (
      submitting.current ||
      !currentTerms() ||
      !rateReady ||
      quote.priced === false ||
      auth.loading ||
      auth.recovering ||
      auth.sessionConfirmed === false ||
      (transferring && !transferTotal) ||
      (paymentMethod === 'cash' && checkoutPaused(scope))
    )
      return;
    setFailed('');
    if (!validate() || (paymentMethod === 'online' && !configured)) return;
    const approved = approval.current;
    const stillApproved = () => approval.current === approved && currentTerms();
    const submittedDraft = draftRef.current;
    if (!submittedDraft || !ownsDraft(submittedDraft)) return;
    submitting.current = true;
    setBusy(true);
    try {
      captureActivity('checkout_submit')?.();
      const confirmed = captureActivity('order_confirmed');
      const payload = {
        checkoutTerms: checkoutTerms(agree, lang),
        currency: SITE.currency,
        displayCurrency: currency,
        locale: lang,
        customer: {
          email: form.email.trim(),
          name: `${form.firstName} ${form.lastName}`.trim(),
          phone: form.phone,
        },
        shipping: !needsAddress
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
          ...(i.type === 'training' && i.publicationRevision
            ? { publicationRevision: i.publicationRevision }
            : {}),
          name: pick(i.name),
          ...(i.type === 'product' && (i.color || i.size)
            ? {
                variant: { color: i.color, colorName: i.colorName, size: i.size },
              }
            : {}),
          quantity: i.quantity,
          unitPrice: i.price,
          lineTotal: i.price * i.quantity,
          fulfillmentType:
            i.fulfillmentType ?? (i.type === 'training' ? 'digital_training' : undefined),
          registrationId: i.registrationId || null,
          ...(i.type === 'event' && i.eventPublicId ? { eventPublicId: i.eventPublicId } : {}),
        })),
      };
      const localItems = () =>
        payload.items.map((item) => ({
          productId: item.id,
          type: item.type,
          fulfillmentType:
            item.fulfillmentType || (item.type === 'product' ? 'physical' : undefined),
          quantity: item.quantity,
          ...(item.type === 'training'
            ? {
                purchaseOption: item.purchaseOption,
                unitPrice: item.unitPrice,
                ...(item.publicationRevision
                  ? { publicationRevision: item.publicationRevision }
                  : {}),
              }
            : {
                variantId: item.sku ? `${item.id}:${item.sku}` : `${item.type}:${item.id}`,
                sku: item.sku || null,
                registrationId: item.registrationId || null,
              }),
        }));
      if (transferring) {
        // Changing the display currency, language or bag order must not create
        // another reservation after a lost response. Keep this key separate from COD.
        const sorted = [...items].sort((a, b) => a.key.localeCompare(b.key, 'en'));
        const attempt = await checkoutAttempt(
          { method: paymentMethod, ...cashOrderIdentity(payload) },
          auth.user?.id,
          attemptRef.current,
          undefined,
          undefined,
          sorted,
        );
        if (!ownsDraft(submittedDraft) || !stillApproved()) return;
        attemptRef.current = attempt;
        if (attempt.uncoordinated) throw new Error('checkout_storage_unavailable');
        const opened = await startTransfer(
          {
            checkoutTerms: payload.checkoutTerms,
            locale: lang,
            currencyCode: SITE.currency,
            email: payload.customer.email,
            fullName: payload.customer.name,
            phone: payload.customer.phone,
            shippingAddress: payload.shipping,
            expectedSubtotal: subtotal,
            shippingTotal: shippingEstimate,
            expectedCashTotalLyd: transferTotal,
            items: localItems(),
          },
          attempt,
          sorted,
        );
        if (mounted.current && ownerReadyRef.current) setSavedTransfers(pendingTransfers(scope));
        if (ownsDraft(submittedDraft)) {
          rememberTrackingEmail(auth.user?.id, opened.record.orderNumber, payload.customer.email);
          setTransfer(opened);
        }
        return;
      }
      const previousRequest = {
        method: paymentMethod,
        ...(paymentMethod === 'online' ? { hostedMethod, hostedCountry } : {}),
        customer: payload.customer,
        shipping: payload.shipping,
        currency,
        total: quote.displayTotal,
        lines: items.map((i) => [i.key, i.quantity, i.price, i.purchaseOption]),
      };
      // Display currency and list order do not change the COD order.
      const request =
        paymentMethod === 'cash'
          ? {
              ...previousRequest,
              currency: SITE.currency,
              total,
              customer: { ...payload.customer, email: payload.customer.email.toLowerCase() },
              lines: [...previousRequest.lines].sort((a, b) =>
                String(a[0]).localeCompare(String(b[0]), 'en'),
              ),
            }
          : previousRequest;
      const cashIntent = paymentMethod === 'cash' ? cashOrderIdentity(payload) : undefined;
      const attempt = await checkoutAttempt(
        request,
        auth.user?.id,
        attemptRef.current,
        previousRequest,
        cashIntent,
        items,
      );
      if (!ownsDraft(submittedDraft)) return;
      attemptRef.current = attempt;
      if (attempt.uncoordinated) throw new Error('checkout_storage_unavailable');
      if (paymentMethod === 'cash') {
        if (!stillApproved()) return;
        // Recheck the actual shipping object crossing the storage boundary.
        if (!canSubmitCodCart(items, payload.shipping?.country, trainingOffers)) {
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
        const confirmedNumber = orderNumber;
        let canonicalNumber, purchasedLines;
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
        const endSubmission = beginCashSubmission(attempt);
        if (!endSubmission) return;
        try {
          rememberCashAttempt(attempt, items, subtotal, shippingEstimate);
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
                checkoutTerms: payload.checkoutTerms,
                idempotencyKey: attempt.id,
                accountScope: auth.user?.id || 'guest',
                email: payload.customer.email,
                currency: SITE.currency,
                paymentMethod: 'cash_on_delivery',
                shipping: {
                  ...(payload.shipping || {}),
                  phone: payload.customer.phone || undefined,
                  locale: lang,
                },
                items: localItems(),
              },
            },
            `New LHA order ${confirmedNumber}`,
          );
          canonicalNumber = notification.orderNumber;
          purchasedLines = rememberCashAttempt(
            attempt,
            items,
            subtotal,
            shippingEstimate,
            canonicalNumber,
            notification.duplicate,
          );
        } catch (notificationError) {
          // A rejection (including a changed session on a retry) says nothing
          // about a prior write whose acknowledgement was lost. Only a verified
          // inactive receipt for this same ID can retire a failed attempt.
          checkoutFailure(scope, notificationError);
          if (!ownsDraft(submittedDraft)) return;
          console.error('Center Vision order confirmation failed', notificationError);
          setFailed(
            lang === 'ar'
              ? 'تعذّر تأكيد الطلب. حقيبتك محفوظة ويمكنك إعادة تأكيد الطلب نقداً.'
              : 'Your order could not be fully confirmed. Your bag is saved. Try placing the cash order again.',
          );
          return;
        } finally {
          endSubmission();
        }
        if (!mounted.current || !ownerReadyRef.current) return;
        const receipt = { number: canonicalNumber, scope: auth.user?.id || 'guest' };
        if (ownsDraft(submittedDraft)) {
          rememberTrackingEmail(auth.user?.id, canonicalNumber, payload.customer.email);
          setOrderConfirmed(receipt);
        }
        try {
          const first = await settleCashAttempt(
            attempt,
            purchasedLines ?? items,
            canonicalNumber,
            removePurchased,
          );
          if (first) confirmed?.();
          // Publish the history redirect only after durable cart cleanup. A
          // reload before that point must run recovery, not skip to tracking.
          if (first !== null && ownsDraft(submittedDraft)) {
            clearCheckoutDraft(auth.user?.id, submittedDraft.revision);
            navigate('/checkout', { replace: true, state: { receipt } });
          }
        } catch {
          // Center has already confirmed this order. Resume the local cleanup
          // with the same key instead of inviting a second purchase.
        }
        attemptRef.current = null;
        return;
      }
      const resumed = await resumeHostedCheckout({
        attempt,
        items,
        userId: auth.user?.id,
        active: () => ownsDraft(submittedDraft),
        removePurchased,
      });
      if (!ownsDraft(submittedDraft)) return;
      if (resumed) {
        attemptRef.current = null;
        const cancelled = ['cancelled', 'expired'].includes(resumed.status);
        navigate((cancelled ? '/checkout/cancelled?ref=' : '/order-tracking/') + resumed.order, {
          replace: true,
        });
        return;
      }
      if (!stillApproved()) return;
      const session = await createCheckoutSession(
        {
          ...payload,
          method: hostedMethod,
          country: hostedCountry,
          expectedSubtotal: quote.displaySubtotal,
          shippingTotal: quote.displayShipping,
          quotedTotal: quote.displayTotal,
          idempotencyKey: attempt.id,
          accountScope: auth.user?.id || 'guest',
        },
        payment.methods,
      );
      if (!ownsDraft(submittedDraft)) return;
      if (
        session?.url &&
        rememberHostedCheckout(
          {
            ...session,
            reportable: Boolean(confirmed),
            amount: quote.displayTotal,
            currency: SITE.currency,
            email: payload.customer.email,
          },
          attempt,
          items,
        )
      ) {
        window.location.href = session.url;
        return;
      }
      setFailed(onlinePaymentFailed);
    } catch {
      // Never fake success — surface a clear message instead.
      setFailed(
        transferring
          ? pick({
              en: 'We could not verify the transfer request. Check its status or retry with the same details before paying.',
              ar: 'تعذر التحقق من طلب التحويل. راجع حالته أو أعد المحاولة بنفس البيانات قبل الدفع.',
            })
          : paymentMethod === 'cash'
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
      {recoveryLinks}

      <section className="checkout-section">
        <div className="container checkout-grid">
          {!recoveryOnly && <CheckoutSummary quote={quote} />}
          <div className="checkout-main">
            {!auth.user && !checkoutMode && (
              <section className="checkout-entry" aria-labelledby="checkout-entry-title">
                <h2 id="checkout-entry-title">
                  {pick({ en: 'How would you like to continue?', ar: 'كيف تفضّل إتمام طلبك؟' })}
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
                    {pick({ en: 'Continue as guest', ar: 'المتابعة كضيف' })}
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
                {recoveryOnly && (
                  <div className="notice notice--info" role="status">
                    <h2>{t.orderTracking.title}</h2>
                    <p>
                      {pick({
                        en: 'Enter the original order details to verify your receipt. No new order will be placed.',
                        ar: 'أدخل بيانات الطلب الأصلية للتحقق من الإيصال. لن يتم إنشاء طلب جديد.',
                      })}
                    </p>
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
                  <fieldset className="form-block checkout-contact">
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
                          {t.checkout.emailError}
                        </span>
                      )}
                    </label>
                    <label className="field">
                      <span>
                        {t.checkout.phone}{' '}
                        {!hasPhysical && (
                          <small>{pick({ en: '(optional)', ar: '(اختياري)' })}</small>
                        )}
                      </span>
                      <input
                        type="tel"
                        dir="ltr"
                        value={form.phone}
                        onChange={set('phone')}
                        autoComplete="tel"
                        required={hasPhysical}
                        aria-invalid={!!errors.phone}
                        aria-describedby={errors.phone ? 'checkout-phone-error' : undefined}
                      />
                      {errors.phone && (
                        <span id="checkout-phone-error" className="form-error">
                          {errors.phone}
                        </span>
                      )}
                    </label>
                  </fieldset>

                  {!showAddress ? (
                    <div className="notice notice--muted">
                      {items.some((i) => i.type === 'training') && (
                        <p>
                          {lang === 'ar'
                            ? 'يتطلب الوصول للتدريب تأكيد الدفع وتفعيل الاشتراك.'
                            : 'Training access requires confirmed payment and activation.'}
                        </p>
                      )}
                      {items.some((i) => i.type === 'event') && (
                        <p>
                          {lang === 'ar'
                            ? 'تحقق من حالة التسجيل للتأكد من حجزك.'
                            : 'Check your registration status for confirmation.'}
                        </p>
                      )}
                    </div>
                  ) : (
                    <fieldset className="form-block">
                      <legend>
                        {!recoveryOnly && digitalOnly
                          ? pick({ en: 'Contact address', ar: 'عنوان التواصل' })
                          : t.checkout.delivery}
                      </legend>
                      {!recoveryOnly && digitalOnly && (
                        <p className="field-help">
                          {pick({
                            en: 'This payment method requires an address. No shipping is needed.',
                            ar: 'تتطلب طريقة الدفع هذه عنواناً. لا يحتاج الطلب إلى شحن.',
                          })}
                        </p>
                      )}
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
                                {address.label || pick({ en: 'Home', ar: 'المنزل' })} —{' '}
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
                      {hasPhysical &&
                        isLibyaAddress &&
                        !items.some((i) => i.type !== 'product') && (
                          <p className="field-help">
                            {pick({
                              en: 'Delivery time depends on the address.',
                              ar: 'تختلف مدة التوصيل حسب العنوان.',
                            })}
                          </p>
                        )}
                      {hasPhysical && !digitalOnly && items.some((i) => i.type !== 'product') && (
                        <p className="field-help">
                          {pick({
                            en: 'Only gear ships to this address. Digital access requires activation.',
                            ar: 'يقتصر التوصيل إلى هذا العنوان على المنتجات المادية. يتطلب الوصول الرقمي التفعيل.',
                          })}
                        </p>
                      )}
                      <div className="field-row">
                        <label className="field">
                          <span>{t.checkout.firstName}</span>
                          <input
                            required={needsAddress}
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
                              {requiredField}
                            </span>
                          )}
                        </label>
                        <label className="field">
                          <span>{t.checkout.lastName}</span>
                          <input
                            required={needsAddress}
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
                              {requiredField}
                            </span>
                          )}
                        </label>
                      </div>
                      <div className="field">
                        <label htmlFor="checkout-country">{t.checkout.country}</label>
                        <CountrySelect
                          key={lang}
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
                          required={needsAddress}
                          value={form.address}
                          onChange={set('address')}
                          autoComplete="address-line1"
                          aria-describedby={errors.address ? 'checkout-address-error' : undefined}
                          aria-invalid={!!errors.address}
                        />
                        {errors.address && (
                          <span id="checkout-address-error" className="form-error">
                            {requiredField}
                          </span>
                        )}
                      </label>
                      {shippingCountryCode && !isLibyaAddress && (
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
                            required={needsAddress}
                            value={form.city}
                            onChange={set('city')}
                            autoComplete="address-level2"
                            aria-describedby={errors.city ? 'checkout-city-error' : undefined}
                            aria-invalid={!!errors.city}
                          />
                          {errors.city && (
                            <span id="checkout-city-error" className="form-error">
                              {requiredField}
                            </span>
                          )}
                        </label>
                        {shippingCountryCode && !isLibyaAddress && (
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
                                  {requiredField}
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
                                  {requiredField}
                                </span>
                              )}
                            </label>
                          </>
                        )}
                      </div>
                    </fieldset>
                  )}

                  {!recoveryOnly && (
                    <>
                      {codEligible || (transferEligible && transferTotal) || configured ? (
                        <fieldset className="form-block payment-methods">
                          <legend>{lang === 'ar' ? 'طريقة الدفع' : 'Payment method'}</legend>
                          {codEligible && (
                            <label
                              className={`payment-choice ${paymentMethod === 'cash' ? 'active' : ''}`}
                            >
                              <input
                                type="radio"
                                name="checkout-payment"
                                checked={paymentMethod === 'cash'}
                                onChange={() => setPaymentMethod('cash')}
                              />
                              <span>
                                <strong>
                                  {lang === 'ar' ? 'الدفع نقدًا' : 'Cash on Delivery'}
                                </strong>
                                <small>
                                  {lang === 'ar'
                                    ? 'متاح لعناوين التوصيل داخل ليبيا فقط'
                                    : 'Available for delivery addresses in Libya only'}
                                </small>
                              </span>
                            </label>
                          )}
                          {transferEligible && transferTotal && (
                            <label className={`payment-choice ${transferring ? 'active' : ''}`}>
                              <input
                                type="radio"
                                name="checkout-payment"
                                checked={transferring}
                                onChange={() => setPaymentMethod('bank_transfer')}
                              />
                              <span>
                                <strong>
                                  {pick({ en: 'Bank Transfer', ar: 'التحويل المصرفي' })}
                                </strong>
                                <small>
                                  {pick({
                                    en: 'Inside Libya only. Payment requires verification.',
                                    ar: 'داخل ليبيا فقط. الدفع يتطلب التحقق.',
                                  })}
                                </small>
                              </span>
                            </label>
                          )}
                          {configured && (
                            <label
                              className={`payment-choice ${paymentMethod === 'online' ? 'active' : ''}`}
                            >
                              <input
                                type="radio"
                                name="checkout-payment"
                                checked={paymentMethod === 'online'}
                                onChange={() => setPaymentMethod('online')}
                              />
                              <span>
                                <strong>
                                  {lang === 'ar' ? 'الدفع الإلكتروني' : 'Online payment'}
                                </strong>
                                <small>
                                  {pick({
                                    en: 'Continue to secure payment',
                                    ar: 'المتابعة إلى الدفع الآمن',
                                  })}
                                </small>
                              </span>
                            </label>
                          )}
                        </fieldset>
                      ) : (
                        <div className="notice notice--info" role="status">
                          {needsDestination
                            ? pick({
                                en: hasPhysical
                                  ? 'Select a delivery country to calculate shipping and see payment options.'
                                  : 'Select your country to see payment options.',
                                ar: hasPhysical
                                  ? 'اختر بلد التوصيل لحساب الشحن وعرض طرق الدفع.'
                                  : 'اختر بلدك لعرض طرق الدفع.',
                              })
                            : foreignDelivery
                              ? pick(SHIPPING_MESSAGES.quoteRequired)
                              : checkingMethods
                                ? checkingLabel
                                : !isLibyaAddress && hasTrainingItems
                                  ? pick({
                                      en: 'Payment for this plan is available only in Libya.',
                                      ar: 'الدفع لهذه الخطة متاح داخل ليبيا فقط.',
                                    })
                                  : t.checkout.notConfigured}
                          {!needsDestination && (foreignDelivery || !checkingMethods) && (
                            <Link to="/contact" className="btn-secondary block">
                              {t.checkout.contactToOrder}
                            </Link>
                          )}
                        </div>
                      )}
                      {errors.payment && (
                        <div className="form-error" role="alert">
                          {errors.payment}
                        </div>
                      )}

                      <div className="checkout-acknowledgement">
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
                            {t.checkout.termsError}
                          </span>
                        )}

                        <Link to="/privacy-policy" className="inline-link">
                          {t.nav.privacy}
                        </Link>
                      </div>

                      {quote.priced === false && (
                        <div className="notice notice--info" role="status">
                          <p>
                            {pick({
                              en: 'An item or quantity is no longer available. Review your bag before placing the order.',
                              ar: 'أحد اختياراتك أو الكمية المطلوبة لم يعد متاحاً. راجع حقيبتك قبل تأكيد الطلب.',
                            })}
                          </p>
                          <Link to="/cart" className="inline-link">
                            {pick({ en: 'Edit bag', ar: 'تعديل الحقيبة' })}
                          </Link>
                        </div>
                      )}
                    </>
                  )}
                  {failed && (
                    <div className="notice notice--info" role="alert">
                      <p>{failed}</p>
                      {!hasTrainingItems &&
                        !recoveryOnly &&
                        (codEligible || transferEligible || configured) && (
                          <Link to="/contact" className="btn-secondary block">
                            {t.checkout.contactToOrder}
                          </Link>
                        )}
                    </div>
                  )}

                  <button
                    type="submit"
                    aria-busy={busy || (!recoveryOnly && !rateReady)}
                    className="btn-primary block"
                    disabled={
                      busy ||
                      (!recoveryOnly &&
                        (!rateReady ||
                          quote.priced === false ||
                          shippingQuoteRequired ||
                          (transferring && !transferTotal) ||
                          (paymentMethod === 'online' && !configured)))
                    }
                  >
                    {busy ? (
                      t.checkout.processing
                    ) : recoveryOnly ? (
                      t.orderTracking.track
                    ) : checkingMethods && paymentMethod === 'online' && !configured ? (
                      checkingLabel
                    ) : transferring ? (
                      <span>
                        {pick({ en: 'View transfer instructions', ar: 'عرض تعليمات التحويل' })} ·{' '}
                        <bdi>{transferTotal} LYD</bdi>
                      </span>
                    ) : paymentMethod === 'cash' ? (
                      <span>
                        {lang === 'ar' ? 'تأكيد الطلب نقداً' : 'Place Cash Order'} ·{' '}
                        <bdi>{quote.totalLabel}</bdi>
                      </span>
                    ) : configured ? (
                      <span>
                        {t.checkout.pay} · <bdi>{quote.totalLabel}</bdi>
                      </span>
                    ) : (
                      t.checkout.placeOrder
                    )}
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
