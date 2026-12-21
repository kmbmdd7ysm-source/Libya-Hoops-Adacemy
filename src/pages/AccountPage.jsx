import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useUserData } from '../context/UserDataContext';
import { useCart } from '../context/CartContext';
import { useCompare } from '../context/CompareContext';
import { useCommerce } from '../context/CommerceContext';
import Seo from '../components/common/Seo';
import AddressesSection from '../components/account/AddressesSection';
import CurrencySelector from '../components/common/CurrencySelector';
import Avatar from '../components/common/Avatar';
import { errorText, mapError } from '../utils/errors';
import { createProfileImageDataUrl, validateProfileImage } from '../utils/profileImage';
import { useOrderHistory } from '../hooks/useOrderHistory';
import { resumeRecoveredCheckout } from '../services/checkoutCart';
import { safeInternalReturnPath } from '../utils/safeReturnPath';
import ClearListDialog from '../components/common/ClearListDialog';
import Icon from '../components/icons/Icon';
import OrderCard from '../components/account/OrderCard';
import TrainingPlans from '../components/account/TrainingPlans';

const ACCOUNT_SECTIONS = [
  'overview',
  'orders',
  'profile',
  'saved',
  'addresses',
  'preferences',
  'security',
];
const clean = (s) =>
  String(s || '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 100);
export default function AccountPage() {
  const auth = useAuth();
  const { hash } = useLocation();
  const ids = new URLSearchParams(hash.slice(1)).getAll('recovery_id');
  const recoveryId = ids.length === 1 ? ids[0] : null;
  const scope = JSON.stringify([auth.user?.id, auth.recovering, recoveryId]);
  return <AccountView key={scope} recoveryId={recoveryId} />;
}
function AccountView({ recoveryId }) {
  const { pick, lang } = useLanguage(),
    auth = useAuth(),
    data = useUserData(),
    cart = useCart(),
    compare = useCompare(),
    commerce = useCommerce();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const destinations = params.getAll('returnTo');
  const destination = destinations.length === 1 ? destinations[0] : '';
  const returnTo = ['reset', 'reset-password'].includes(params.get('mode'))
    ? destination === '/checkout'
      ? destination
      : ''
    : safeInternalReturnPath(destination, '');
  const requestedSection = params.get('section');
  const initialSection = ACCOUNT_SECTIONS.includes(requestedSection)
    ? requestedSection
    : 'overview';
  const requestedMode = params.get('mode');
  const initialMode = ['signin', 'signup', 'reset', 'reset-password'].includes(requestedMode)
    ? requestedMode
    : 'signin';
  const mode = initialMode;
  const [savingSection, setSavingSection] = useState('');
  const [fieldError, setFieldError] = useState(null);
  const [section, setSection] = useState(initialSection),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [fullName, setFullName] = useState(''),
    [confirmPassword, setConfirmPassword] = useState(''),
    [photoPreview, setPhotoPreview] = useState(''),
    [verificationEmail, setVerificationEmail] = useState(''),
    [accountEmail, setAccountEmail] = useState(auth.user?.email || ''),
    [show, setShow] = useState(false),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(''),
    [visibleOrders, setVisibleOrders] = useState(5),
    [profile, setProfile] = useState(() => ({
      firstName:
        data?.profile?.first_name ||
        data?.profile?.firstName ||
        auth.user?.user_metadata?.first_name ||
        '',
      lastName:
        data?.profile?.last_name ||
        data?.profile?.lastName ||
        auth.user?.user_metadata?.last_name ||
        '',
      displayName:
        data?.profile?.display_name ||
        data?.profile?.displayName ||
        auth.user?.user_metadata?.display_name ||
        auth.user?.user_metadata?.fullName ||
        '',
      preferredSize: data?.profile?.preferred_size || '',
      marketingConsent: Boolean(data?.profile?.marketing_consent),
      phone: auth.user?.user_metadata?.phone || '',
      avatarUrl:
        data?.profile?.avatar_url ||
        data?.profile?.avatarUrl ||
        auth.user?.user_metadata?.avatar_url ||
        '',
    }));
  const [confirmHistory, setConfirmHistory] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const historyTrigger = useRef(null);
  const dirty = useRef(new Set());
  const edits = useRef(new Map());
  const markEdit = (field) => {
    dirty.current.add(field);
    edits.current.set(field, Symbol());
  };
  const consentVersion = useRef(null);
  const nameRef = useRef(null),
    emailRef = useRef(null),
    passwordRef = useRef(null),
    confirmRef = useRef(null);
  const focusField = (ref) =>
    requestAnimationFrame(() => {
      const node = ref?.current;
      if (!node) return;
      node.focus();
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      node.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
    });
  useEffect(() => {
    const nextSection = ACCOUNT_SECTIONS.includes(params.get('section'))
      ? params.get('section')
      : 'overview';
    setSection(nextSection);
  }, [params]);
  function changeMode(nextMode, replace = false) {
    const next = new URLSearchParams(params);
    next.set('mode', nextMode);
    setParams(next, { replace });
  }
  const previousMode = useRef(mode);
  useLayoutEffect(() => {
    // New forms start empty. A deferred mount reset could erase the first input.
    if (previousMode.current === mode) return;
    previousMode.current = mode;
    setFieldError(null);
    setMsg('');
    setVerificationEmail('');
    setPassword('');
    setConfirmPassword('');
    setShow(false);
  }, [mode]);
  useEffect(() => {
    if (auth.loading || params.get('verified') !== '1') return;
    const verified = Boolean(auth.user?.email_confirmed_at || auth.user?.confirmed_at);
    setMsg(
      verified
        ? pick({ en: 'Email verified.', ar: 'تم تأكيد البريد الإلكتروني.' })
        : pick({
            en: 'Sign in to check your email verification.',
            ar: 'سجّل الدخول للتحقق من حالة بريدك.',
          }),
    );
    if (verified && returnTo) {
      navigate(returnTo, { replace: true });
      return;
    }
    const nextParams = new URLSearchParams(params);
    nextParams.delete('verified');
    nextParams.delete('mode');
    setParams(nextParams, { replace: true });
  }, [auth.loading, auth.user?.id, params, pick, setParams]);
  useEffect(() => {
    if (!auth.user) return;
    if (!dirty.current.has('email')) setAccountEmail(auth.user.email || '');
    const saved = data.profile || {};
    const meta = auth.user.user_metadata || {};
    const values = {
      firstName: saved.firstName ?? saved.first_name ?? meta.first_name ?? '',
      lastName: saved.lastName ?? saved.last_name ?? meta.last_name ?? '',
      displayName:
        saved.displayName ?? saved.display_name ?? meta.display_name ?? meta.fullName ?? '',
      phone: saved.phone ?? meta.phone ?? '',
      avatarUrl: saved.avatarUrl ?? saved.avatar_url ?? meta.avatar_url ?? '',
      preferredSize: saved.preferredSize ?? saved.preferred_size ?? meta.preferred_size ?? '',
      marketingConsent:
        saved.marketingConsent ?? saved.marketing_consent ?? meta.marketing_consent ?? false,
    };
    setProfile((current) => ({
      ...current,
      ...Object.fromEntries(Object.entries(values).filter(([k]) => !dirty.current.has(k))),
    }));
  }, [auth.user?.id, auth.user?.email, auth.user?.user_metadata, data?.profile]);
  const selectSection = (nextSection) => {
    setSection(nextSection);
    const nextParams = new URLSearchParams(params);
    if (nextSection === 'overview') nextParams.delete('section');
    else nextParams.set('section', nextSection);
    setMsg('');
    setParams(nextParams);
  };
  useEffect(
    () => () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    },
    [photoPreview],
  );
  const [ordersState, loadOrders] = useOrderHistory(auth.user?.id);
  const clearPhotoPreview = () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoPreview('');
  };
  const t = useMemo(
    () => ({
      overview: pick({ en: 'Overview', ar: 'نظرة عامة' }),
      profile: pick({ en: 'Profile', ar: 'الملف الشخصي' }),
      saved: pick({ en: 'Saved items', ar: 'العناصر المحفوظة' }),
      security: pick({ en: 'Security', ar: 'الأمان' }),
      addresses: pick({ en: 'Addresses', ar: 'العناوين' }),
      preferences: pick({ en: 'Preferences', ar: 'التفضيلات' }),
      orders: pick({ en: 'Orders', ar: 'الطلبات' }),
    }),
    [pick],
  );
  if (auth.loading)
    return (
      <div className="account-loading container" role="status">
        {pick({ en: 'Restoring your session…', ar: 'جارٍ استعادة جلستك…' })}
      </div>
    );
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFieldError(null);
    setMsg('');
    try {
      const normalizedEmail = email.trim().toLowerCase();
      /**
       * @param {string} message
       * @param {{ current: HTMLInputElement | null }} ref
       * @returns {never}
       */
      const fail = (message, ref) => {
        /** @type {Error & { fieldRef?: typeof ref }} */
        const error = new Error(message);
        error.fieldRef = ref;
        throw error;
      };
      if (mode === 'signup' && !clean(fullName))
        fail(pick({ en: 'Enter your full name.', ar: 'أدخل الاسم الكامل.' }), nameRef);
      if (mode !== 'reset-password' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail))
        fail(
          pick({ en: 'Enter a valid email address.', ar: 'أدخل عنوان بريد إلكتروني صالحًا.' }),
          emailRef,
        );
      if (mode === 'signin' && !password)
        fail(pick({ en: 'Enter your password.', ar: 'أدخل كلمة المرور.' }), passwordRef);
      if (['signup', 'reset-password'].includes(mode) && password.length < 8)
        fail(
          pick({
            en: 'Password must be at least 8 characters.',
            ar: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.',
          }),
          passwordRef,
        );
      if (['signup', 'reset-password'].includes(mode) && password !== confirmPassword)
        fail(
          pick({ en: 'Passwords do not match.', ar: 'كلمتا المرور غير متطابقتين.' }),
          confirmRef,
        );
      let r;
      if (mode === 'signup') {
        const normalizedName = clean(fullName);
        const parts = normalizedName.split(/\s+/).filter(Boolean);
        const firstName = parts.shift() || '';
        const lastName = parts.join(' ');
        // The customer can save a profile photo after verifying the account.
        r = await auth.signUp(
          normalizedEmail,
          password,
          {
            fullName: normalizedName,
            full_name: normalizedName,
            first_name: firstName,
            last_name: lastName,
            display_name: normalizedName,
          },
          returnTo,
        );
      } else if (mode === 'reset') {
        if (!auth.cloudConfigured) {
          setMsg(
            pick({
              en: 'Email recovery is unavailable on this device.',
              ar: 'استرجاع الحساب بالبريد غير متاح على هذا الجهاز.',
            }),
          );
          return;
        }
        r = await auth.reset(normalizedEmail, returnTo);
      } else if (mode === 'reset-password') r = await auth.updatePassword(password, recoveryId);
      else r = await auth.signIn(normalizedEmail, password);
      if (r?.error) throw r.error;
      if (mode === 'reset-password') {
        if (!r?.data?.session?.user) throw new Error('Session unconfirmed');
        resumeRecoveredCheckout(returnTo ? r.data.session.user : null);
        if (returnTo) navigate(returnTo, { replace: true });
        else
          navigate('/account?section=security', {
            replace: true,
            state: { passwordUpdated: true },
          });
      }
      if (mode === 'signup' && !r?.data?.session && auth.cloudConfigured) {
        setVerificationEmail(normalizedEmail);
      } else if (mode !== 'signin') {
        setVerificationEmail('');
      }
      setMsg(
        pick({
          en:
            mode === 'reset'
              ? 'If this email has an account, you’ll receive a reset link.'
              : mode === 'signup'
                ? 'Check your email to verify your account.'
                : mode === 'reset-password'
                  ? 'Password updated.'
                  : 'Signed in successfully.',
          ar:
            mode === 'reset'
              ? 'إذا كان هذا البريد مرتبطاً بحساب، فسيصلك رابط لإعادة تعيين كلمة المرور.'
              : mode === 'signup'
                ? 'راجع بريدك لتأكيد الحساب.'
                : mode === 'reset-password'
                  ? 'تم تحديث كلمة المرور.'
                  : 'تم تسجيل الدخول بنجاح.',
        }),
      );
      if (returnTo && mode === 'signin') navigate(returnTo, { replace: true });
      if (returnTo && mode === 'signup' && r?.data?.session) navigate(returnTo, { replace: true });
    } catch (x) {
      const mapped = mapError(x);
      if (mapped.code === 'auth_unverified') setVerificationEmail(email.trim().toLowerCase());
      const ref =
        x.fieldRef ||
        { auth_invalid: passwordRef, weak_password: passwordRef, email_exists: emailRef }[
          mapped.code
        ];
      const message = x.fieldRef ? x.message : mapped.message[lang] || mapped.message.en;
      if (ref) {
        setFieldError({ ref, message });
        focusField(ref);
      } else setMsg(message);
    } finally {
      setBusy(false);
    }
  };
  const errorProps = (ref) => ({
    'aria-invalid': fieldError?.ref === ref || undefined,
    'aria-describedby': fieldError?.ref === ref ? 'account-field-error' : undefined,
  });
  const errorFor = (ref) =>
    fieldError?.ref === ref && (
      <span id="account-field-error" className="field-error" role="alert">
        {fieldError.message}
      </span>
    );
  if (mode === 'reset-password' && (!auth.recovering || !/^[a-f0-9]{64}$/.test(recoveryId))) {
    return (
      <section className="container account-link-state">
        <h1>{pick({ en: 'Request a new reset link', ar: 'اطلب رابط استرجاع جديد' })}</h1>
        <p>
          {pick({
            en: 'Open the latest link from your account email or request another below.',
            ar: 'افتح أحدث رابط أُرسل إلى بريد حسابك أو اطلب رابطاً جديداً.',
          })}
        </p>
        <button className="btn-primary" onClick={() => changeMode('reset', true)}>
          {pick({ en: 'Reset password', ar: 'استرجاع كلمة المرور' })}
        </button>
      </section>
    );
  }
  const showVerification = verificationEmail && auth.cloudConfigured && !auth.user;
  if (!auth.user || mode === 'reset-password')
    return (
      <>
        <Seo title={pick({ en: 'Account', ar: 'الحساب' })} path="/account" />
        <section className="account-access-section">
          <div className="container account-access-layout">
            <div className="account-access-art" aria-hidden="true">
              <img
                src="/images/programs/youth-development.webp"
                alt=""
                width="1312"
                height="816"
                loading="eager"
                decoding="async"
              />
            </div>
            <form
              className="account-panel auth-form account-access-form"
              onSubmit={submit}
              noValidate
            >
              <h1 aria-live="polite">
                {pick({
                  en:
                    mode === 'signup'
                      ? 'Create account'
                      : mode === 'reset'
                        ? 'Reset password'
                        : mode === 'reset-password'
                          ? 'Choose a new password'
                          : 'Sign in',
                  ar:
                    mode === 'signup'
                      ? 'إنشاء حساب'
                      : mode === 'reset'
                        ? 'إعادة تعيين كلمة المرور'
                        : mode === 'reset-password'
                          ? 'اختر كلمة مرور جديدة'
                          : 'تسجيل الدخول',
                })}
              </h1>
              {location.state?.signedOut && mode === 'signin' && (
                <p role="status">{pick({ en: 'You’re signed out.', ar: 'تم تسجيل الخروج.' })}</p>
              )}
              {new URLSearchParams(location.hash.slice(1)).has('account_action') && (
                <p className="form-notice" role="alert">
                  {pick({
                    en: 'We couldn’t verify this link. Open the latest email or request a new link.',
                    ar: 'تعذّر التحقّق من الرابط. افتح أحدث رسالة في بريدك أو اطلب رابطاً جديداً.',
                  })}
                </p>
              )}
              {mode === 'reset' && (
                <p className="access-hint">
                  {pick({
                    en: 'Enter your account email to receive a reset link.',
                    ar: 'أدخل بريد حسابك لاستلام رابط استرجاع كلمة المرور.',
                  })}
                </p>
              )}
              {!auth.configured && (
                <p className="form-notice">
                  {pick({
                    en: 'Account sign-in is currently unavailable. You can continue as a guest.',
                    ar: 'تسجيل الدخول غير متاح حالياً. يمكنك المتابعة كضيف.',
                  })}
                </p>
              )}
              {mode === 'signup' && (
                <>
                  <label>
                    {pick({ en: 'Full name', ar: 'الاسم الكامل' })}
                    <input
                      ref={nameRef}
                      {...errorProps(nameRef)}
                      autoComplete="name"
                      required
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (fieldError?.ref === nameRef) setFieldError(null);
                      }}
                    />
                    {errorFor(nameRef)}
                  </label>
                </>
              )}
              {mode !== 'reset-password' && (
                <label>
                  {pick({ en: 'Email', ar: 'البريد الإلكتروني' })}
                  <input
                    ref={emailRef}
                    {...errorProps(emailRef)}
                    type="email"
                    dir="ltr"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (fieldError?.ref === emailRef) setFieldError(null);
                    }}
                  />
                  {errorFor(emailRef)}
                </label>
              )}
              {mode !== 'reset' && (
                <div className="account-password">
                  <label htmlFor="account-password">
                    {pick({ en: 'Password', ar: 'كلمة المرور' })}
                  </label>
                  <span className="password-field">
                    <input
                      id="account-password"
                      ref={passwordRef}
                      {...errorProps(passwordRef)}
                      type={show ? 'text' : 'password'}
                      dir="ltr"
                      minLength="8"
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      required
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (fieldError?.ref === passwordRef) setFieldError(null);
                      }}
                    />
                    <button
                      type="button"
                      aria-pressed={show}
                      onClick={() => setShow((v) => !v)}
                      aria-label={pick(
                        show
                          ? { en: 'Hide password', ar: 'إخفاء كلمة المرور' }
                          : { en: 'Show password', ar: 'إظهار كلمة المرور' },
                      )}
                    >
                      <Icon name={show ? 'eyeOff' : 'eye'} size={21} />
                    </button>
                  </span>
                  {errorFor(passwordRef)}
                  {mode !== 'signin' && fieldError?.ref !== passwordRef && (
                    <small className="password-hint">
                      {pick({ en: 'At least 8 characters', ar: '8 أحرف على الأقل' })}
                    </small>
                  )}
                </div>
              )}
              {['signup', 'reset-password'].includes(mode) && (
                <label>
                  {pick({ en: 'Confirm new password', ar: 'تأكيد كلمة المرور الجديدة' })}
                  <input
                    ref={confirmRef}
                    {...errorProps(confirmRef)}
                    type={show ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="new-password"
                    required
                    minLength="8"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (fieldError?.ref === confirmRef) setFieldError(null);
                    }}
                  />
                  {errorFor(confirmRef)}
                </label>
              )}
              <button
                className="btn-primary"
                type="submit"
                aria-busy={busy}
                disabled={busy || !auth.configured}
              >
                {busy
                  ? pick({ en: 'Please wait…', ar: 'جارٍ التنفيذ…' })
                  : pick(
                      {
                        signin: { en: 'Sign in', ar: 'تسجيل الدخول' },
                        signup: { en: 'Create Account', ar: 'إنشاء الحساب' },
                        reset: { en: 'Send reset link', ar: 'إرسال رابط الاسترجاع' },
                        'reset-password': {
                          en: 'Save new password',
                          ar: 'حفظ كلمة المرور الجديدة',
                        },
                      }[mode],
                    )}
              </button>
              {msg && !showVerification && (
                <p id="account-error-summary" role="status">
                  {msg}
                </p>
              )}
              {showVerification && (
                <div className="account-verification-panel" role="status" aria-live="polite">
                  {msg && <strong id="account-error-summary">{msg}</strong>}
                  <p>
                    {pick({
                      en: `Open the link sent to ${verificationEmail} before signing in.`,
                      ar: `افتح الرابط المرسل إلى \u2066${verificationEmail}\u2069 قبل تسجيل الدخول.`,
                    })}
                  </p>
                  <div className="account-verification-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const result = await auth.resendVerification(verificationEmail, returnTo);
                          if (result?.error) throw result.error;
                          setMsg(
                            pick({
                              en: 'Verification email sent again. Check your inbox and spam folder.',
                              ar: 'تم إرسال رابط التأكيد من جديد. راجع الوارد والرسائل غير المرغوب فيها.',
                            }),
                          );
                        } catch (error) {
                          setMsg(errorText(error, lang));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {pick({ en: 'Resend verification', ar: 'إعادة إرسال التأكيد' })}
                    </button>
                    <button
                      type="button"
                      className="account-verification-signin"
                      onClick={() => {
                        changeMode('signin');
                        setEmail(verificationEmail);
                        setPassword('');
                      }}
                    >
                      {pick({ en: 'Go to sign in', ar: 'الذهاب لتسجيل الدخول' })}
                    </button>
                  </div>
                </div>
              )}
              <div className="account-switch">
                {mode !== 'signin' && !showVerification && (
                  <button
                    type="button"
                    onClick={() => {
                      changeMode('signin');
                      setVerificationEmail('');
                      setMsg('');
                    }}
                  >
                    {pick({ en: 'Sign in', ar: 'تسجيل الدخول' })}
                  </button>
                )}
                {mode !== 'signup' && (
                  <button
                    type="button"
                    onClick={() => {
                      changeMode('signup');
                      setVerificationEmail('');
                      setMsg('');
                    }}
                  >
                    {pick({ en: 'Create account', ar: 'إنشاء حساب' })}
                  </button>
                )}
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => {
                      changeMode('reset');
                      setVerificationEmail('');
                      setMsg('');
                    }}
                  >
                    {pick({ en: 'Forgot password?', ar: 'نسيت كلمة المرور؟' })}
                  </button>
                )}
              </div>
              <p className="account-access-guest-note">
                {returnTo === '/checkout' ? (
                  <Link to="/checkout">
                    {pick({ en: 'Return to guest checkout', ar: 'العودة لإتمام الطلب كضيف' })}
                  </Link>
                ) : (
                  <Link to="/shop">
                    {pick({ en: 'Continue shopping as a guest', ar: 'متابعة التسوق كضيف' })}
                  </Link>
                )}
              </p>
            </form>
          </div>
        </section>
      </>
    );
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const submitted = new Map(edits.current);
    const acknowledge = (field) => {
      if (submitted.get(field) !== edits.current.get(field)) return false;
      dirty.current.delete(field);
      return true;
    };
    setSavingSection(section);
    setMsg('');
    setBusy(true);
    try {
      if (section === 'preferences') {
        const changesConsent = dirty.current.has('marketingConsent');
        if (changesConsent && !consentVersion.current) {
          throw Object.assign(new Error('Preference unavailable'), { status: 409 });
        }
        const preferences = {
          ...(dirty.current.has('preferredSize')
            ? { preferredSize: profile.preferredSize.trim() }
            : {}),
          ...(changesConsent
            ? {
                marketingConsent: profile.marketingConsent,
                marketing_version: consentVersion.current,
              }
            : {}),
        };
        const receipt = await data.saveProfile(preferences);
        if (changesConsent && receipt.marketing_consent !== profile.marketingConsent)
          throw Object.assign(new Error('Preference unconfirmed'), { status: 409 });
        auth.applyProfileReceipt(receipt);
        acknowledge('preferredSize');
        // A size-only response cannot advance a choice edited during that save.
        if (changesConsent)
          consentVersion.current = acknowledge('marketingConsent')
            ? null
            : receipt.marketing_version;
        setMsg(pick({ en: 'Preferences saved.', ar: 'تم حفظ التفضيلات.' }));
        return;
      }
      const firstName = clean(profile.firstName);
      const lastName = clean(profile.lastName);
      const displayName =
        clean(profile.displayName) || [firstName, lastName].filter(Boolean).join(' ');
      const identity = {
        ...(dirty.current.has('firstName') ? { first_name: firstName } : {}),
        ...(dirty.current.has('lastName') ? { last_name: lastName } : {}),
        ...(dirty.current.has('displayName') ? { display_name: displayName } : {}),
        ...(dirty.current.has('phone') ? { phone: clean(profile.phone) } : {}),
      };
      if (Object.keys(identity).length) {
        const receipt = await data.saveProfile(identity);
        auth.applyProfileReceipt(receipt);
        for (const key of ['firstName', 'lastName', 'displayName', 'phone']) acknowledge(key);
      }
      const normalizedAccountEmail = accountEmail.trim().toLowerCase();
      if (normalizedAccountEmail && normalizedAccountEmail !== auth.user.email) {
        const emailResult = await auth.updateEmail(normalizedAccountEmail);
        if (emailResult?.error) throw emailResult.error;
        setMsg(
          pick({
            en: 'Profile saved. Check your new inbox to confirm the address.',
            ar: 'تم حفظ الملف الشخصي. راجع بريدك الجديد لتأكيد العنوان.',
          }),
        );
      } else {
        setMsg(pick({ en: 'Profile saved.', ar: 'تم حفظ الملف الشخصي.' }));
      }
    } catch (x) {
      if (section === 'preferences' && x.status === 409) {
        if (acknowledge('marketingConsent')) consentVersion.current = null;
        await data.retrySync().catch(() => {});
      }
      setMsg(errorText(x, lang));
      focusField(x.fieldRef);
    } finally {
      setSavingSection('');
      setBusy(false);
    }
  };
  return (
    <>
      <Seo title={pick({ en: 'Account', ar: 'الحساب' })} path="/account" />
      <section className="account-page" data-clarity-mask="true">
        <div className="container">
          <div className="account-heading">
            <div className="account-avatar-editor" aria-busy={Boolean(photoPreview)}>
              <Avatar
                name={
                  profile.displayName ||
                  `${profile.firstName} ${profile.lastName}`.trim() ||
                  auth.user.email
                }
                src={photoPreview || profile.avatarUrl}
                size="large"
              />
              <input
                id="account-profile-photo"
                type="file"
                accept="image/*"
                disabled={busy}
                aria-label={pick({ en: 'Choose profile photo', ar: 'اختر صورة شخصية' })}
                onChange={async (event) => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  if (!file) return;

                  const previousAvatar = profile.avatarUrl;
                  const previewUrl = URL.createObjectURL(file);
                  clearPhotoPreview();
                  setPhotoPreview(previewUrl);
                  setBusy(true);
                  setMsg(pick({ en: 'Saving profile photo…', ar: 'جارٍ حفظ الصورة الشخصية…' }));

                  try {
                    const validation = await validateProfileImage(file);
                    if (!validation.valid) throw new Error('invalid_profile_image');
                    const avatarUrl = await createProfileImageDataUrl(file);
                    const receipt = await data.saveProfile({ avatarUrl });
                    if (receipt.avatar_url !== avatarUrl) throw new Error('Avatar unconfirmed');
                    auth.applyProfileReceipt(receipt);

                    setProfile((current) => ({ ...current, avatarUrl }));
                    clearPhotoPreview();
                    setMsg(
                      pick({
                        en: 'Profile photo updated.',
                        ar: 'تم تحديث الصورة الشخصية.',
                      }),
                    );
                  } catch (error) {
                    setProfile((current) => ({ ...current, avatarUrl: previousAvatar }));
                    clearPhotoPreview();
                    setMsg(
                      error?.message === 'invalid_profile_image'
                        ? pick({
                            en: 'Choose a valid photo under 8 MB. JPG, PNG, WebP, HEIC, and HEIF are supported by compatible devices.',
                            ar: 'اختر صورة صالحة أقل من 8 ميجابايت. يدعم الجهاز الصيغ المتوافقة مثل JPG وPNG وWebP وHEIC وHEIF.',
                          })
                        : errorText(error, lang),
                    );
                  } finally {
                    setBusy(false);
                    input.value = '';
                  }
                }}
              />
            </div>
            <div>
              <h1>{pick({ en: 'Your account', ar: 'حسابك' })}</h1>
              <p>
                <bdi>{auth.user.email}</bdi>
              </p>
            </div>
            <div className="account-photo-actions">
              <label htmlFor="account-profile-photo">
                {pick({ en: 'Change photo', ar: 'تغيير الصورة' })}
              </label>
              {section === 'profile' && profile.avatarUrl && (
                <button
                  type="button"
                  aria-label={pick({ en: 'Remove profile photo', ar: 'إزالة الصورة الشخصية' })}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const receipt = await data.saveProfile({ avatarUrl: '' });
                      if (receipt.avatar_url !== null) throw new Error('Avatar unconfirmed');
                      auth.applyProfileReceipt(receipt);
                      clearPhotoPreview();
                      setProfile((current) => ({ ...current, avatarUrl: '' }));
                      setMsg(
                        pick({
                          en: 'Profile photo removed.',
                          ar: 'تمت إزالة الصورة الشخصية.',
                        }),
                      );
                    } catch (error) {
                      setMsg(errorText(error, lang));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {pick({ en: 'Remove', ar: 'إزالة' })}
                </button>
              )}
            </div>
            <button
              className="account-signout"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await data.flush?.().catch(() => {});
                  const result = await auth.signOut('local');
                  if (result?.error) throw result.error;
                  navigate('/account', { replace: true, state: { signedOut: true } });
                } catch (error) {
                  setMsg(errorText(error, lang));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {pick({ en: 'Sign out', ar: 'تسجيل الخروج' })}
            </button>
          </div>
          <div className="account-layout">
            <label className="account-section-picker">
              <span className="sr-only">{pick({ en: 'Account section', ar: 'قسم الحساب' })}</span>
              <select value={section} onChange={(e) => selectSection(e.target.value)}>
                {Object.entries(t).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <nav
              className="account-nav"
              aria-label={pick({ en: 'Account sections', ar: 'أقسام الحساب' })}
            >
              {Object.entries(t).map(([k, v]) => (
                <button
                  key={k}
                  className={section === k ? 'active' : ''}
                  aria-current={section === k ? 'page' : undefined}
                  onClick={() => selectSection(k)}
                >
                  {v}
                </button>
              ))}
            </nav>
            <div className="account-content" id="account-section-content">
              <div
                className={section === 'orders' ? 'sr-only' : 'account-section-heading'}
                aria-live="polite"
              >
                <h2>{t[section]}</h2>
              </div>
              {['overview', 'saved'].includes(section) &&
                ['offline', 'error'].includes(data.status) && (
                  <div className="sync-warning" role="status">
                    {pick(
                      data.status === 'offline'
                        ? {
                            en: 'You’re offline. Saved items may be out of date.',
                            ar: 'أنت غير متصل. قد لا تظهر أحدث العناصر المحفوظة.',
                          }
                        : {
                            en: 'We couldn’t sync your saved items.',
                            ar: 'تعذّرت مزامنة العناصر المحفوظة.',
                          },
                    )}
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => data.retrySync().catch(() => {})}
                    >
                      {pick({ en: 'Retry', ar: 'إعادة المحاولة' })}
                    </button>
                  </div>
                )}
              {section === 'overview' && (
                <div className="account-destinations">
                  {[
                    ['/cart', 'bag', pick({ en: 'Shopping bag', ar: 'الحقيبة' }), cart.count],
                    [
                      '/favorites',
                      'heart',
                      pick({ en: 'Favorites', ar: 'المفضلة' }),
                      data.wishlist.length,
                    ],
                    ['/compare', 'compare', pick({ en: 'Compare', ar: 'المقارنة' }), compare.count],
                    [
                      '/account?section=orders',
                      'orders',
                      t.orders,
                      ordersState.state === 'success' || ordersState.orders.length
                        ? ordersState.orders.length
                        : null,
                    ],
                  ].map(([href, icon, label, count]) => (
                    <Link key={href} to={href}>
                      <Icon name={icon} size={22} />
                      <span>{label}</span>
                      <small>{count || null}</small>
                      <Icon name="next" size={18} />
                    </Link>
                  ))}
                </div>
              )}
              {section === 'orders' && (
                <section aria-labelledby="account-orders-title">
                  {auth.cloudConfigured &&
                    ordersState.orders.some((order) =>
                      order.items?.some(
                        (item) =>
                          item.type === 'training' ||
                          item.fulfillmentType === 'digital_training' ||
                          item.sku?.startsWith('LHA-ONLINE-OT'),
                      ),
                    ) && <TrainingPlans userId={auth.user.id} />}
                  <div className="section-heading-row">
                    <h2 id="account-orders-title">
                      {pick({ en: 'Recent Orders', ar: 'الطلبات الأخيرة' })}
                    </h2>
                    {['error', 'partial', 'retrying'].includes(ordersState.state) && (
                      <button
                        className="btn-secondary"
                        onClick={loadOrders}
                        disabled={ordersState.state === 'retrying'}
                      >
                        {ordersState.state === 'retrying'
                          ? pick({ en: 'Retrying…', ar: 'جارٍ إعادة المحاولة…' })
                          : pick({ en: 'Retry', ar: 'إعادة المحاولة' })}
                      </button>
                    )}
                  </div>
                  {ordersState.state === 'loading' && (
                    <p role="status">
                      {pick({ en: 'Loading orders…', ar: 'جارٍ تحميل الطلبات…' })}
                    </p>
                  )}
                  {ordersState.state === 'partial' && (
                    <div className="notice notice--info" role="status">
                      {pick({
                        en: 'Some orders may be missing. Retry to refresh the list.',
                        ar: 'قد تكون القائمة ناقصة. أعد المحاولة لتحديثها.',
                      })}
                    </div>
                  )}
                  {ordersState.state === 'error' && (
                    <div className="notice notice--info" role="alert">
                      {pick({ en: 'We could not load your orders.', ar: 'تعذر تحميل طلباتك.' })}
                    </div>
                  )}
                  {['success', 'partial', 'retrying'].includes(ordersState.state) &&
                    (ordersState.orders.length ? (
                      <div className="orders-list">
                        {ordersState.orders.slice(0, visibleOrders).map((order) => (
                          <OrderCard key={order.id} order={order} compact />
                        ))}
                        {ordersState.orders.length > visibleOrders && (
                          <button
                            className="btn-secondary"
                            type="button"
                            onClick={() => setVisibleOrders((count) => count + 5)}
                          >
                            {pick({ en: 'Show more orders', ar: 'عرض المزيد من الطلبات' })}
                          </button>
                        )}
                      </div>
                    ) : (
                      ordersState.state === 'success' && (
                        <div className="account-order-empty">
                          {pick({ en: 'No orders yet.', ar: 'لا توجد طلبات حتى الآن.' })}
                        </div>
                      )
                    ))}
                  <Link className="account-track" to="/order-tracking">
                    <Icon name="orders" size={20} />
                    {pick({ en: 'Track an order', ar: 'تتبّع طلب' })}
                  </Link>
                </section>
              )}
              {section === 'profile' && (
                <form onSubmit={save} className="account-form profile-form">
                  <div className="account-identity-card">
                    <label>
                      {pick({ en: 'Account email', ar: 'البريد الإلكتروني للحساب' })}
                      <input
                        type="email"
                        value={accountEmail}
                        onChange={(event) => {
                          dirty.current.add('email');
                          setAccountEmail(event.target.value);
                        }}
                        dir="ltr"
                        autoComplete="email"
                      />
                    </label>
                    <div className="verification-row">
                      {auth.user.email_confirmed_at || auth.user.confirmed_at ? (
                        <span>
                          <Icon name="check" size={18} />
                          {pick({ en: 'Email verified', ar: 'البريد الإلكتروني مؤكد' })}
                        </span>
                      ) : (
                        <strong>
                          {pick({ en: 'Email not verified', ar: 'البريد الإلكتروني غير مؤكد' })}
                        </strong>
                      )}
                      {!auth.user.email_confirmed_at && !auth.user.confirmed_at && (
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={busy || !auth.cloudConfigured}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              const result = await auth.resendVerification(auth.user.email);
                              if (result?.error) throw result.error;
                              setMsg(
                                pick({
                                  en: 'Verification email sent. Check your inbox and spam folder.',
                                  ar: 'تم إرسال رسالة التحقق. راجع صندوق الوارد والرسائل غير المرغوب فيها.',
                                }),
                              );
                            } catch (error) {
                              setMsg(errorText(error, lang));
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          {pick({ en: 'Verify email', ar: 'تأكيد البريد الإلكتروني' })}
                        </button>
                      )}
                    </div>
                  </div>
                  <label>
                    {pick({ en: 'First name', ar: 'الاسم الأول' })}
                    <input
                      autoComplete="given-name"
                      dir="auto"
                      value={profile.firstName}
                      onChange={(e) => {
                        markEdit('firstName');
                        setProfile({ ...profile, firstName: e.target.value });
                      }}
                    />
                  </label>
                  <label>
                    {pick({ en: 'Last name', ar: 'اسم العائلة' })}
                    <input
                      autoComplete="family-name"
                      dir="auto"
                      value={profile.lastName}
                      onChange={(e) => {
                        markEdit('lastName');
                        setProfile({ ...profile, lastName: e.target.value });
                      }}
                    />
                  </label>
                  <label>
                    {pick({ en: 'Display name', ar: 'الاسم الظاهر' })}
                    <input
                      autoComplete="nickname"
                      dir="auto"
                      value={profile.displayName}
                      onChange={(e) => {
                        markEdit('displayName');
                        setProfile({ ...profile, displayName: e.target.value });
                      }}
                    />
                  </label>
                  <label>
                    {pick({ en: 'Phone number', ar: 'رقم الهاتف' })}
                    <input
                      type="tel"
                      dir="ltr"
                      autoComplete="tel"
                      value={profile.phone}
                      onChange={(e) => {
                        markEdit('phone');
                        setProfile({ ...profile, phone: e.target.value });
                      }}
                    />
                  </label>
                  <button
                    className="btn-primary"
                    disabled={busy}
                    aria-busy={savingSection === 'profile'}
                  >
                    {savingSection === 'profile'
                      ? pick({ en: 'Saving…', ar: 'جارٍ الحفظ…' })
                      : pick({ en: 'Save profile', ar: 'حفظ الملف الشخصي' })}
                  </button>
                </form>
              )}
              {section === 'saved' && (
                <div>
                  <div className="account-destinations">
                    <Link to="/favorites">
                      <Icon name="heart" />
                      <span>{pick({ en: 'Favorites', ar: 'المفضلة' })}</span>
                      <small>{data.wishlist.length || null}</small>
                      <Icon name="next" />
                    </Link>
                    <Link to="/compare">
                      <Icon name="compare" />
                      <span>{pick({ en: 'Compare', ar: 'المقارنة' })}</span>
                      <small>{compare.count || null}</small>
                      <Icon name="next" />
                    </Link>
                  </div>
                </div>
              )}
              {section === 'addresses' && (
                <>
                  {returnTo === '/checkout' && (
                    <Link className="inline-link" to="/checkout">
                      {pick({ en: 'Return to checkout', ar: 'العودة لإتمام الطلب' })}
                    </Link>
                  )}
                  <AddressesSection
                    initialCountry={commerce.countryCode}
                    userId={auth.user.id}
                    pick={pick}
                    language={lang}
                  />
                </>
              )}{' '}
              {section === 'preferences' && (
                <form onSubmit={save} className="account-form">
                  <div className="account-preference-row">
                    <div>
                      <strong>{pick({ en: 'Display currency', ar: 'عملة العرض' })}</strong>
                      <p>
                        {pick({
                          en: 'Saved locally and synchronized with your account when online.',
                          ar: 'تُحفظ محليًا وتتم مزامنتها مع حسابك عند توفر الاتصال.',
                        })}
                      </p>
                    </div>
                    <CurrencySelector />
                    <span role="status" aria-live="polite">
                      {commerce.preferenceStatus === 'synced'
                        ? pick({ en: 'Synced', ar: 'تمت المزامنة' })
                        : commerce.preferenceStatus === 'syncing'
                          ? pick({ en: 'Synchronizing…', ar: 'جارٍ المزامنة…' })
                          : commerce.preferenceStatus === 'offline'
                            ? pick({ en: 'Saved locally — offline', ar: 'محفوظ محليًا — غير متصل' })
                            : commerce.preferenceStatus === 'error'
                              ? pick({
                                  en: 'Saved locally — sync pending',
                                  ar: 'محفوظ محليًا — المزامنة معلقة',
                                })
                              : pick({ en: 'Saved locally', ar: 'محفوظ محليًا' })}
                    </span>
                  </div>
                  <label>
                    {pick({ en: 'Preferred size', ar: 'المقاس المفضل' })}
                    <input
                      value={profile.preferredSize}
                      onChange={(e) => {
                        markEdit('preferredSize');
                        setProfile({ ...profile, preferredSize: e.target.value });
                      }}
                    />
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={profile.marketingConsent}
                      onChange={(e) => {
                        if (!dirty.current.has('marketingConsent'))
                          consentVersion.current = data.profile?.marketing_version;
                        markEdit('marketingConsent');
                        setProfile({ ...profile, marketingConsent: e.target.checked });
                      }}
                    />
                    {pick({
                      en: 'Receive academy and product updates',
                      ar: 'استلام تحديثات الأكاديمية والمنتجات',
                    })}
                  </label>
                  <button
                    className="btn-primary"
                    disabled={busy}
                    aria-busy={savingSection === 'preferences'}
                  >
                    {savingSection === 'preferences'
                      ? pick({ en: 'Saving…', ar: 'جارٍ الحفظ…' })
                      : pick({ en: 'Save preferences', ar: 'حفظ التفضيلات' })}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    ref={historyTrigger}
                    aria-haspopup="dialog"
                    onClick={() => {
                      setHistoryError(false);
                      setConfirmHistory(true);
                    }}
                  >
                    {pick({ en: 'Clear personalization history', ar: 'مسح سجل التخصيص' })}
                  </button>
                  <ClearListDialog
                    open={confirmHistory}
                    triggerRef={historyTrigger}
                    onClose={() => setConfirmHistory(false)}
                    title={pick({ en: 'Clear saved history?', ar: 'هل تريد مسح السجل المحفوظ؟' })}
                    description={
                      <>
                        {pick({
                          en: 'This clears your favorites and recently viewed items.',
                          ar: 'سيُمسح محتوى المفضلة وسجل العناصر التي شاهدتها مؤخراً.',
                        })}
                        {historyError && (
                          <span role="alert" className="field-error">
                            {pick({
                              en: 'We couldn’t confirm this change. Check your connection and try again.',
                              ar: 'تعذّر تأكيد التغيير. تحقّق من اتصالك وحاول مجدداً.',
                            })}
                          </span>
                        )}
                      </>
                    }
                    action={pick({ en: 'Clear history', ar: 'امسح السجل' })}
                    onConfirm={async () => {
                      try {
                        if ((await data.clearPersonalization()) === false)
                          return setHistoryError(true);
                      } catch {
                        return setHistoryError(true);
                      }
                      setConfirmHistory(false);
                      setMsg(pick({ en: 'Saved history cleared.', ar: 'تم مسح السجل المحفوظ.' }));
                    }}
                  />
                </form>
              )}
              {location.state?.passwordUpdated && section === 'security' && (
                <p role="status">
                  {pick({ en: 'New password saved.', ar: 'تم حفظ كلمة المرور الجديدة.' })}
                </p>
              )}
              {section === 'security' && <Security auth={auth} pick={pick} lang={lang} />}{' '}
              {msg && (
                <p role="status" aria-live="polite">
                  {msg}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
function Security({ auth, pick, lang }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [visiblePassword, setVisiblePassword] = useState(false);
  const deleteTrigger = useRef(null);
  const [p, setP] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('');
  const change = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const result = await auth.updatePassword(p);
      if (result?.error) throw result.error;
      setP('');
      setVisiblePassword(false);
      setMsg(pick({ en: 'Password changed.', ar: 'تم تغيير كلمة المرور.' }));
    } catch (x) {
      setMsg(errorText(x, lang));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setConfirmDelete(false);
    try {
      await auth.deleteAccount();
    } catch (x) {
      setMsg(errorText(x, lang));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="security-stack" aria-busy={busy}>
      <form onSubmit={change}>
        <h2>{pick({ en: 'Change password', ar: 'تغيير كلمة المرور' })}</h2>
        <label htmlFor="security-new-password">
          {pick({ en: 'New password', ar: 'كلمة المرور الجديدة' })}
        </label>
        <div className="password-field">
          <input
            id="security-new-password"
            dir="ltr"
            type={visiblePassword ? 'text' : 'password'}
            minLength="8"
            autoComplete="new-password"
            value={p}
            onChange={(e) => setP(e.target.value)}
            required
          />
          <button
            type="button"
            aria-label={
              visiblePassword
                ? pick({ en: 'Hide password', ar: 'إخفاء كلمة المرور' })
                : pick({ en: 'Show password', ar: 'إظهار كلمة المرور' })
            }
            aria-pressed={visiblePassword}
            onClick={() => setVisiblePassword(!visiblePassword)}
          >
            <Icon name={visiblePassword ? 'eyeOff' : 'eye'} size={20} />
          </button>
        </div>
        <button className="btn-primary" disabled={busy}>
          {pick({ en: 'Update password', ar: 'تحديث كلمة المرور' })}
        </button>
      </form>
      <button
        className="btn-secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const result = await auth.signOut('global');
            if (result?.error) throw result.error;
          } catch (error) {
            setMsg(errorText(error, lang));
          } finally {
            setBusy(false);
          }
        }}
      >
        {pick({ en: 'Sign out all devices', ar: 'تسجيل الخروج من جميع الأجهزة' })}
      </button>
      <ClearListDialog
        open={confirmDelete}
        triggerRef={deleteTrigger}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        title={pick({ en: 'Permanently delete your account?', ar: 'حذف حسابك نهائياً؟' })}
        description={pick({
          en: 'You won’t be able to sign in with this account again.',
          ar: 'لن تتمكّن من تسجيل الدخول بهذا الحساب بعد حذفه.',
        })}
        action={pick({ en: 'Delete account', ar: 'حذف الحساب' })}
      />
      <button
        type="button"
        className="danger-button"
        disabled={busy}
        ref={deleteTrigger}
        aria-haspopup="dialog"
        onClick={() => setConfirmDelete(true)}
      >
        {pick({ en: 'Delete account', ar: 'حذف الحساب' })}
      </button>
      {msg && <p role="status">{msg}</p>}
    </div>
  );
}
