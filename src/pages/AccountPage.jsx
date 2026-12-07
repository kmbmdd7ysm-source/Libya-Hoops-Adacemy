import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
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
import { getMyOrders } from '../services/orders';
import { safeInternalReturnPath } from '../utils/safeReturnPath';
import OrderCard from '../components/account/OrderCard';
import { accountUnavailable, requireAuthAcknowledgement } from '../utils/authOutcome';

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
  const { pick, lang } = useLanguage(),
    auth = useAuth(),
    data = useUserData(),
    cart = useCart(),
    compare = useCompare(),
    commerce = useCommerce();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const returnTo = safeInternalReturnPath(params.get('returnTo'), '');
  const requestedSection = params.get('section');
  const initialSection = ACCOUNT_SECTIONS.includes(requestedSection)
    ? requestedSection
    : 'overview';
  const requestedMode = params.get('mode');
  const initialMode = ['signin', 'signup', 'reset', 'reset-password'].includes(requestedMode)
    ? requestedMode
    : 'signin';
  const [mode, setMode] = useState(initialMode),
    [section, setSection] = useState(initialSection),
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
    [notice, setNotice] = useState(''),
    [retryBusy, setRetryBusy] = useState(false),
    [ordersState, setOrdersState] = useState({ state: 'idle', orders: [], error: null }),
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
      preferredLanguage: data?.profile?.preferred_language || lang,
      preferredSize: data?.profile?.preferred_size || '',
      preferredColors: data?.profile?.preferred_colors || [],
      marketingConsent: Boolean(data?.profile?.marketing_consent),
      phone: auth.user?.user_metadata?.phone || '',
      avatarUrl:
        data?.profile?.avatar_url ||
        data?.profile?.avatarUrl ||
        auth.user?.user_metadata?.avatar_url ||
        '',
    }));
  const nameRef = useRef(null),
    emailRef = useRef(null),
    passwordRef = useRef(null),
    confirmRef = useRef(null),
    photoRef = useRef(null);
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
  useEffect(() => {
    const nextMode = params.get('mode');
    if (['signin', 'signup', 'reset', 'reset-password'].includes(nextMode)) setMode(nextMode);
  }, [params]);
  useEffect(() => {
    if (auth.loading || mode !== 'reset-password' || auth.callbackState === 'recovery') return;
    // A query parameter is not proof of a recovery session.
    setMode('reset');
  }, [auth.loading, auth.callbackState, mode]);
  useEffect(() => {
    if (!auth.user) return;
    setAccountEmail(auth.user.email || '');
    setProfile((current) => ({
      ...current,
      firstName: current.firstName || auth.user.user_metadata?.first_name || '',
      lastName: current.lastName || auth.user.user_metadata?.last_name || '',
      displayName:
        current.displayName ||
        auth.user.user_metadata?.display_name ||
        auth.user.user_metadata?.fullName ||
        '',
      phone: auth.user.user_metadata?.phone || current.phone || '',
      avatarUrl:
        current.avatarUrl ||
        data?.profile?.avatar_url ||
        data?.profile?.avatarUrl ||
        auth.user.user_metadata?.avatar_url ||
        '',
    }));
  }, [auth.user?.id, auth.user?.user_metadata, data?.profile]);
  const selectSection = (nextSection) => {
    setSection(nextSection);
    const nextParams = new URLSearchParams(params);
    if (nextSection === 'overview') nextParams.delete('section');
    else nextParams.set('section', nextSection);
    setParams(nextParams, { replace: true });
  };
  useEffect(
    () => () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    },
    [photoPreview],
  );
  const loadOrders = async () => {
    if (!auth.user?.id) return;
    setOrdersState((current) => ({
      ...current,
      state: current.orders.length ? 'retrying' : 'loading',
    }));
    setOrdersState(await getMyOrders(auth.user.id));
  };
  useEffect(() => {
    loadOrders();
  }, [auth.user?.id]);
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
  const stateMessage = notice || (!auth.configured ? 'auth_network' : '') ||
    (auth.callbackState === 'unavailable' && !msg ? 'auth_network' : '');
  const retryable = stateMessage === 'auth_network' || stateMessage === 'cloud_config';
  const callbackHint = auth.callbackState === 'invalid'
    ? pick({
        en: 'This link could not be confirmed. Sign in or request a new link.',
        ar: 'تعذر تأكيد هذا الرابط. سجّل دخولك أو اطلب رابطًا جديدًا.',
      })
    : auth.callbackState === 'unconfirmed' || (params.get('verified') === '1' && auth.callbackState === 'none')
      ? pick({
          en: 'Sign in to check your account. This page cannot confirm your email by itself.',
          ar: 'سجّل دخولك للتحقق من حسابك. فتح هذه الصفحة وحده لا يؤكد بريدك.',
        })
      : '';
  const verified = auth.callbackState === 'verified'
    ? pick({ en: 'Email verified.', ar: 'تم تأكيد البريد الإلكتروني.' })
    : '';
  if (auth.loading)
    return (
      <div className="section container" role="status">
        {pick({ en: 'Restoring your session…', ar: 'جارٍ استعادة جلستك…' })}
      </div>
    );
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    setNotice('');
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const fail = (message, ref) => {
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
      if (mode !== 'reset' && password.length < 8)
        fail(
          pick({
            en: 'Password must be at least 8 characters.',
            ar: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.',
          }),
          passwordRef,
        );
      if (mode === 'signup' && password !== confirmPassword)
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
        // Keep signup metadata deliberately small. Embedding an uploaded image in
        // auth metadata can exceed Supabase request limits and prevent account creation.
        // The user can save the photo immediately after signing in or verifying email.
        r = await auth.signUp(normalizedEmail, password, {
          fullName: normalizedName,
          full_name: normalizedName,
          first_name: firstName,
          last_name: lastName,
          display_name: normalizedName,
        });
      } else if (mode === 'reset') r = await auth.reset(normalizedEmail);
      else if (mode === 'reset-password') r = await auth.updatePassword(password);
      else r = await auth.signIn(normalizedEmail, password);
      const acknowledgement = requireAuthAcknowledgement(mode, r, { local: !auth.cloudConfigured && r?.data?.user?.app_metadata?.provider === 'local' });
      if (mode === 'reset-password') {
        const nextParams = new URLSearchParams(window.location.search);
        nextParams.delete('mode');
        setParams(nextParams, { replace: true });
      }
      if (mode === 'reset-password') setMode('signin');
      if (mode === 'signup' && !acknowledgement.session) {
        setVerificationEmail(normalizedEmail);
      } else if (mode !== 'signin') {
        setVerificationEmail('');
      }
      setMsg(
        pick({
          en:
            mode === 'reset'
              ? 'If an account exists for that email, check your inbox and spam folder for a reset link.'
              : mode === 'signup'
                ? acknowledgement.session
                  ? 'Account created.'
                  : 'Check your inbox and spam folder for a verification link.'
                : mode === 'reset-password'
                  ? 'Password updated.'
                  : 'Signed in successfully.',
          ar:
            mode === 'reset'
              ? 'لو فيه حساب بهذا البريد، راجع الوارد والرسائل غير المرغوب فيها لرابط إعادة التعيين.'
              : mode === 'signup'
                ? acknowledgement.session
                  ? 'تم إنشاء الحساب.'
                  : 'راجع الوارد والرسائل غير المرغوب فيها لرابط تأكيد الحساب.'
                : mode === 'reset-password'
                  ? 'تم تحديث كلمة المرور.'
                  : 'تم تسجيل الدخول بنجاح.',
        }),
      );
      if (returnTo && mode === 'signin') navigate(returnTo, { replace: true });
      if (returnTo && mode === 'signup' && acknowledgement.session) navigate(returnTo, { replace: true });
    } catch (x) {
      const mapped = mapError(x);
      if (mapped.code === 'auth_unverified') setVerificationEmail(email.trim().toLowerCase());
      if (mapped.code === 'auth_network' || mapped.code === 'cloud_config') setNotice(mapped.code);
      else setMsg(x.fieldRef ? x.message : mapped.message[lang] || mapped.message.en);
      if (x.fieldRef) focusField(x.fieldRef);
      else requestAnimationFrame(() => document.querySelector('.account-access-status, #account-error-summary')?.focus());

    } finally {
      setBusy(false);
    }
  };
  if (!auth.user || mode === 'reset-password')
    return (
      <>
        <Seo title={pick({ en: 'Account', ar: 'الحساب' })} path="/account" />
        <section className="section account-access-section">
          <div className="container account-access-layout">
            <aside
              className="account-access-art"
              aria-label={pick({ en: 'Academy training', ar: 'تدريب الأكاديمية' })}
            >
              <img
                src="/images/programs/youth-development.webp"
                alt=""
                width="1312"
                height="816"
                loading="lazy"
                decoding="async"
              />
              <div className="account-access-art-content">
                <span>{pick({ en: 'LIBYA HOOPS ACADEMY', ar: 'ليبيا هوبس أكاديمي' })}</span>
                <strong>{pick({ en: 'YOUR GAME. YOUR SPACE.', ar: 'لعبتك. مساحتك.' })}</strong>
                <p>
                  {pick({
                    en: 'Access your orders, profile and saved essentials in one place.',
                    ar: 'طلباتك وملفك الشخصي ومفضلاتك كلها في مكان واحد.',
                  })}
                </p>
              </div>
            </aside>
            <form
              className="account-panel auth-form account-access-form"
              onSubmit={submit}
              noValidate
            >
              <p className="section-label">{pick({ en: 'LHA ACCOUNT', ar: 'حساب الأكاديمية' })}</p>
              <h1>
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
              {(retryable || callbackHint || verified) && (
                <div className="account-access-status" role={retryable ? 'alert' : 'status'} tabIndex={-1}>
                  <p>{retryable ? errorText(accountUnavailable(), lang) : callbackHint || verified}</p>
                  {retryable && (
                    <div className="account-access-recovery">
                      {auth.configured ? (
                        <button type="submit" className="link-btn" disabled={busy}>
                          {pick({ en: 'Try again', ar: 'حاول مرة أخرى' })}
                        </button>
                      ) : (
                        <button type="button" className="link-btn" disabled={retryBusy} onClick={async () => {
                          setRetryBusy(true);
                          try {
                            if (await auth.retryAccountConfiguration()) setNotice('');
                            else setNotice('auth_network');
                          } catch {
                            setNotice('auth_network');
                          } finally {
                            setRetryBusy(false);
                          }
                        }}>
                          {retryBusy ? pick({ en: 'Checking…', ar: 'جارٍ التحقق…' }) : pick({ en: 'Try again', ar: 'حاول مرة أخرى' })}
                        </button>
                      )}
                      <Link to="/order-tracking">{pick({ en: 'Track an order', ar: 'تتبّع طلب' })}</Link>
                    </div>
                  )}
                </div>
              )}
              {mode === 'signup' && (
                <>
                  <label>
                    {pick({ en: 'Full name', ar: 'الاسم الكامل' })}
                    <input
                      ref={nameRef}
                      autoComplete="name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </label>
                  <label>
                    {pick({ en: 'Profile photo (optional)', ar: 'الصورة الشخصية (اختيارية)' })}
                    <input
                      ref={photoRef}
                      type="file"
                      accept="image/*"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const result = await validateProfileImage(f);
                        if (!result.valid) {
                          const message =
                            result.reason === 'signature'
                              ? pick({
                                  en: 'This file is not a valid image.',
                                  ar: 'هذا الملف ليس صورة صالحة.',
                                })
                              : pick({
                                  en: 'Choose a JPG, PNG, or WebP image.',
                                  ar: 'اختر صورة بصيغة JPG أو PNG أو WebP.',
                                });
                          setMsg(message);
                          e.target.value = '';
                          focusField(photoRef);
                          return;
                        }
                        if (photoPreview) URL.revokeObjectURL(photoPreview);
                        setPhotoPreview(URL.createObjectURL(f));
                        setMsg('');
                      }}
                    />
                  </label>
                  {photoPreview && (
                    <div className="profile-photo-preview">
                      <img
                        src={photoPreview}
                        alt={pick({ en: 'Profile preview', ar: 'معاينة الصورة الشخصية' })}
                        width="320"
                        height="320"
                        decoding="async"
                      />
                      <button type="button" onClick={clearPhotoPreview}>
                        {pick({ en: 'Remove', ar: 'إزالة' })}
                      </button>
                    </div>
                  )}
                </>
              )}
              {mode !== 'reset-password' && (
                <label>
                  {pick({ en: 'Email', ar: 'البريد الإلكتروني' })}
                  <input
                    ref={emailRef}
                    type="email"
                    dir="ltr"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
              )}
              {mode !== 'reset' && (
                <label>
                  {pick({ en: 'Password', ar: 'كلمة المرور' })}
                  <span className="password-field">
                    <input
                      ref={passwordRef}
                      type={show ? 'text' : 'password'}
                      dir="ltr"
                      minLength="8"
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((v) => !v)}
                      aria-label={pick(
                        show
                          ? { en: 'Hide password', ar: 'إخفاء كلمة المرور' }
                          : { en: 'Show password', ar: 'إظهار كلمة المرور' },
                      )}
                    >
                      {pick(show ? { en: 'Hide', ar: 'إخفاء' } : { en: 'Show', ar: 'إظهار' })}
                    </button>
                  </span>
                </label>
              )}
              {mode === 'signup' && (
                <label>
                  {pick({ en: 'Confirm new password', ar: 'تأكيد كلمة المرور الجديدة' })}
                  <input
                    ref={confirmRef}
                    type={show ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="new-password"
                    required
                    minLength="8"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </label>
              )}
              <button className="btn-primary" type="submit" disabled={busy || !auth.configured}>
                {busy
                  ? pick({ en: 'Please wait…', ar: 'يرجى الانتظار…' })
                  : pick(
                      mode === 'signup'
                        ? { en: 'Create Account', ar: 'إنشاء الحساب' }
                        : { en: 'Continue', ar: 'متابعة' },
                    )}
              </button>
              {msg && (
                <p id="account-error-summary" role="status" tabIndex={-1}>
                  {msg}
                </p>
              )}
              {verificationEmail && auth.cloudConfigured && !auth.user && (
                <div className="account-verification-panel" role="status" aria-live="polite">
                  <strong>{pick({ en: 'Verify your email', ar: 'أكد بريدك الإلكتروني' })}</strong>
                  <p>
                    {pick({
                      en: `Check the inbox and spam folder for ${verificationEmail}. If you do not have a verification link, request one below.`,
                      ar: `راجع الوارد والرسائل غير المرغوب فيها لهذا البريد: ${verificationEmail}. لو ما لقيتش رابط التأكيد، اطلب رابطًا جديدًا هنا.`,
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
                          const result = await auth.resendVerification(verificationEmail);
                          requireAuthAcknowledgement('resend', result);
                          setMsg(
                            pick({
                              en: 'Request accepted. Check your inbox and spam folder for a verification link.',
                              ar: 'تم قبول الطلب. راجع الوارد والرسائل غير المرغوب فيها لرابط التأكيد.',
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
                        setMode('signin');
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
                {mode !== 'signin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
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
                      setMode('signup');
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
                      setMode('reset');
                      setVerificationEmail('');
                      setMsg('');
                    }}
                  >
                    {pick({ en: 'Forgot password?', ar: 'نسيت كلمة المرور؟' })}
                  </button>
                )}
              </div>
              <p className="account-access-guest-note">
                {pick({
                  en: 'Just shopping? You can browse and use guest checkout without creating an account.',
                  ar: 'تبي تتسوق بس؟ تقدر تتصفح وتكمل الشراء كضيف من غير حساب.',
                })}{' '}
                <Link to="/shop">{pick({ en: 'Explore shop', ar: 'تصفح المتجر' })}</Link>
              </p>
            </form>
          </div>
        </section>
      </>
    );
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await data.saveProfile({
        ...profile,
        firstName: clean(profile.firstName),
        lastName: clean(profile.lastName),
        displayName: clean(profile.displayName),
      });
      const firstName = clean(profile.firstName);
      const lastName = clean(profile.lastName);
      const displayName =
        clean(profile.displayName) || [firstName, lastName].filter(Boolean).join(' ');
      const metadataResult = await auth.updateMetadata({
        first_name: firstName,
        last_name: lastName,
        display_name: displayName,
        fullName: displayName,
        phone: clean(profile.phone),
        avatar_url: profile.avatarUrl || null,
      });
      if (metadataResult?.error) throw metadataResult.error;
      const normalizedAccountEmail = accountEmail.trim().toLowerCase();
      if (normalizedAccountEmail && normalizedAccountEmail !== auth.user.email) {
        const emailResult = await auth.updateEmail(normalizedAccountEmail);
        if (emailResult?.error) throw emailResult.error;
        setMsg(
          pick({
            en: 'Profile saved. Check both email inboxes to confirm the new address.',
            ar: 'تم حفظ الملف الشخصي. راجع البريدين لتأكيد العنوان الجديد.',
          }),
        );
      } else {
        setMsg(pick({ en: 'Profile saved.', ar: 'تم حفظ الملف الشخصي.' }));
      }
    } catch (x) {
      setMsg(errorText(x, lang));
      focusField(x.fieldRef);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Seo title={pick({ en: 'Account', ar: 'الحساب' })} path="/account" />
      <section className="section account-page">
        <div className="container">
          <div className="account-heading">
            <label className="account-avatar-editor">
              <Avatar
                name={
                  profile.displayName ||
                  `${profile.firstName} ${profile.lastName}` ||
                  auth.user.email
                }
                src={photoPreview || profile.avatarUrl}
                size="large"
              />
              <span>{pick({ en: 'Change photo', ar: 'تغيير الصورة' })}</span>
              <input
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
                    const nextProfile = {
                      ...profile,
                      avatarUrl,
                      avatar_url: avatarUrl,
                    };

                    // Save to both durable profile storage and auth metadata. Either source can
                    // restore the avatar on another device, and the UI updates immediately.
                    const [profileResult, metadataResult] = await Promise.allSettled([
                      data.saveProfile(nextProfile),
                      auth.updateMetadata({ avatar_url: avatarUrl }),
                    ]);
                    if (
                      profileResult.status === 'rejected' &&
                      metadataResult.status === 'rejected'
                    ) {
                      throw profileResult.reason || metadataResult.reason;
                    }
                    if (metadataResult.status === 'fulfilled' && metadataResult.value?.error) {
                      if (profileResult.status === 'rejected') throw metadataResult.value.error;
                    }

                    setProfile((current) => ({ ...current, avatarUrl }));
                    clearPhotoPreview();
                    setMsg(
                      pick({
                        en: 'Profile photo updated and saved on every device.',
                        ar: 'تم تحديث الصورة الشخصية وحفظها على جميع الأجهزة.',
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
            </label>
            <div>
              <p className="section-label">{pick({ en: 'LHA ACCOUNT', ar: 'حساب الأكاديمية' })}</p>
              <h1>{pick({ en: 'Your account', ar: 'حسابك' })}</h1>
              <p>{auth.user.email}</p>
            </div>
            <button
              className="btn-secondary"
              onClick={async () => {
                try {
                  await data.flush?.();
                } catch {}
                data.clearAuthenticatedState?.();
                await auth.signOut();
              }}
            >
              {pick({ en: 'Sign out', ar: 'تسجيل الخروج' })}
            </button>
          </div>
          <div className="account-layout">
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
              <div className="account-section-heading" aria-live="polite">
                <p className="section-label">{pick({ en: 'ACCOUNT', ar: 'الحساب' })}</p>
                <h2>{t[section]}</h2>
              </div>
              {section === 'overview' && (
                <div className="account-grid">
                  <article>
                    <h2>{pick({ en: 'Cart', ar: 'السلة' })}</h2>
                    <strong>{cart.count}</strong>
                  </article>
                  <article>
                    <h2>{pick({ en: 'Wishlist', ar: 'المفضلة' })}</h2>
                    <strong>{data.wishlist.length}</strong>
                  </article>
                  <article>
                    <h2>{pick({ en: 'Comparisons', ar: 'المقارنات' })}</h2>
                    <strong>{compare.count}</strong>
                  </article>
                  <article>
                    <h2>{pick({ en: 'Orders', ar: 'الطلبات' })}</h2>
                    <strong>{ordersState.orders.length}</strong>
                    <button
                      type="button"
                      className="account-text-link"
                      onClick={() => selectSection('orders')}
                    >
                      {pick({ en: 'View My Orders', ar: 'عرض طلباتي' })}
                    </button>
                  </article>
                </div>
              )}
              {section === 'orders' && (
                <section aria-labelledby="account-orders-title">
                  <div className="section-heading-row">
                    <h2 id="account-orders-title">
                      {pick({ en: 'Recent Orders', ar: 'الطلبات الأخيرة' })}
                    </h2>
                    {['error', 'partial'].includes(ordersState.state) && (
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
                      {pick({ en: 'Loading orders…', ar: 'جاري تحميل الطلبات…' })}
                    </p>
                  )}
                  {ordersState.state === 'partial' && (
                    <div className="notice notice--info" role="status">
                      {pick({
                        en: 'Cloud synchronization is temporarily unavailable. Local orders are shown.',
                        ar: 'المزامنة السحابية غير متاحة مؤقتاً. يتم عرض الطلبات المحلية.',
                      })}
                    </div>
                  )}
                  {ordersState.state === 'error' && (
                    <div className="notice notice--info" role="alert">
                      {pick({ en: 'We could not load your orders.', ar: 'تعذر تحميل طلباتك.' })}
                    </div>
                  )}
                  {!['loading', 'error'].includes(ordersState.state) &&
                    (ordersState.orders.length ? (
                      <div className="orders-list">
                        {ordersState.orders.slice(0, 5).map((order) => (
                          <OrderCard key={order.id} order={order} compact />
                        ))}
                      </div>
                    ) : (
                      <div className="notice notice--muted">
                        {pick({ en: 'No orders yet.', ar: 'لا توجد طلبات حتى الآن.' })}
                      </div>
                    ))}
                  <Link className="btn-secondary" to="/order-tracking">
                    {pick({ en: 'View All Orders', ar: 'عرض كل الطلبات' })}
                  </Link>
                </section>
              )}
              {section === 'profile' && (
                <form onSubmit={save} className="account-form">
                  <div className="account-identity-card">
                    <label>
                      {pick({ en: 'Account email', ar: 'البريد الإلكتروني للحساب' })}
                      <input
                        type="email"
                        value={accountEmail}
                        onChange={(event) => setAccountEmail(event.target.value)}
                        dir="ltr"
                        autoComplete="email"
                      />
                    </label>
                    <div className="verification-row">
                      <strong>
                        {auth.user.email_confirmed_at || auth.user.confirmed_at
                          ? pick({ en: 'Email verified', ar: 'البريد الإلكتروني موثّق' })
                          : pick({ en: 'Email not verified', ar: 'البريد الإلكتروني غير موثّق' })}
                      </strong>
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
                          {pick({ en: 'Verify email', ar: 'توثيق البريد' })}
                        </button>
                      )}
                    </div>
                  </div>
                  <label>
                    {pick({ en: 'First name', ar: 'الاسم الأول' })}
                    <input
                      value={profile.firstName}
                      onChange={(e) => setProfile({ ...profile, firstName: e.target.value })}
                    />
                  </label>
                  <label>
                    {pick({ en: 'Last name', ar: 'اسم العائلة' })}
                    <input
                      value={profile.lastName}
                      onChange={(e) => setProfile({ ...profile, lastName: e.target.value })}
                    />
                  </label>
                  <label>
                    {pick({ en: 'Display name', ar: 'الاسم الظاهر' })}
                    <input
                      value={profile.displayName}
                      onChange={(e) => setProfile({ ...profile, displayName: e.target.value })}
                    />
                  </label>
                  <label>
                    {pick({ en: 'Phone number', ar: 'رقم الهاتف' })}
                    <input
                      type="tel"
                      dir="ltr"
                      autoComplete="tel"
                      value={profile.phone}
                      onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                    />
                  </label>
                  {profile.avatarUrl && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const nextProfile = { ...profile, avatarUrl: '', avatar_url: null };
                          const [profileResult, metadataResult] = await Promise.allSettled([
                            data.saveProfile(nextProfile),
                            auth.updateMetadata({ avatar_url: null }),
                          ]);
                          if (
                            profileResult.status === 'rejected' &&
                            metadataResult.status === 'rejected'
                          ) {
                            throw profileResult.reason || metadataResult.reason;
                          }
                          if (
                            metadataResult.status === 'fulfilled' &&
                            metadataResult.value?.error &&
                            profileResult.status === 'rejected'
                          ) {
                            throw metadataResult.value.error;
                          }
                          clearPhotoPreview();
                          setProfile((current) => ({ ...current, avatarUrl: '' }));
                          setMsg(
                            pick({
                              en: 'Profile photo removed on every device.',
                              ar: 'تمت إزالة الصورة الشخصية من جميع الأجهزة.',
                            }),
                          );
                        } catch (error) {
                          setMsg(errorText(error, lang));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {pick({ en: 'Remove profile photo', ar: 'إزالة الصورة الشخصية' })}
                    </button>
                  )}
                  <button className="btn-primary" disabled={busy}>
                    {pick({ en: 'Save profile', ar: 'حفظ الملف الشخصي' })}
                  </button>
                </form>
              )}
              {section === 'saved' && (
                <div>
                  <h2>{pick({ en: 'Saved activity', ar: 'النشاط المحفوظ' })}</h2>
                  <p>
                    {pick({
                      en: `${data.wishlist.length} wishlist items, ${data.recentlyViewed.length} recently viewed, ${compare.count} compared.`,
                      ar: `${data.wishlist.length} في المفضلة، ${data.recentlyViewed.length} شوهدت مؤخرًا، ${compare.count} في المقارنة.`,
                    })}
                  </p>
                </div>
              )}
              {section === 'addresses' && (
                <AddressesSection userId={auth.user.id} pick={pick} language={lang} />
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
                      onChange={(e) => setProfile({ ...profile, preferredSize: e.target.value })}
                    />
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={profile.marketingConsent}
                      onChange={(e) =>
                        setProfile({ ...profile, marketingConsent: e.target.checked })
                      }
                    />
                    {pick({
                      en: 'Receive academy and product updates',
                      ar: 'استلام تحديثات الأكاديمية والمنتجات',
                    })}
                  </label>
                  <button className="btn-primary">
                    {pick({ en: 'Save preferences', ar: 'حفظ التفضيلات' })}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={data.clearPersonalization}
                  >
                    {pick({ en: 'Clear personalization history', ar: 'مسح سجل التخصيص' })}
                  </button>
                </form>
              )}
              {section === 'security' && <Security auth={auth} pick={pick} lang={lang} />}{' '}
              {(msg || verified) && (
                <p role="status" aria-live="polite">
                  {msg || verified}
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
  const [p, setP] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('');
  const change = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await auth.updatePassword(p);
      setP('');
      setMsg(pick({ en: 'Password changed.', ar: 'تم تغيير كلمة المرور.' }));
    } catch (x) {
      setMsg(errorText(x, lang));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!confirm(pick({ en: 'Permanently delete this account?', ar: 'حذف هذا الحساب نهائيًا؟' })))
      return;
    try {
      await auth.deleteAccount();
    } catch (x) {
      setMsg(x.message);
    }
  };
  return (
    <div className="security-stack">
      <form onSubmit={change}>
        <h2>{pick({ en: 'Change password', ar: 'تغيير كلمة المرور' })}</h2>
        <input
          type="password"
          minLength="8"
          autoComplete="new-password"
          value={p}
          onChange={(e) => setP(e.target.value)}
          required
        />
        <button className="btn-primary" disabled={busy}>
          {pick({ en: 'Update password', ar: 'تحديث كلمة المرور' })}
        </button>
      </form>
      <button className="btn-secondary" onClick={() => auth.signOut('global')}>
        {pick({ en: 'Sign out all devices', ar: 'تسجيل الخروج من جميع الأجهزة' })}
      </button>
      <button className="danger-button" onClick={remove}>
        {pick({ en: 'Delete account', ar: 'حذف الحساب' })}
      </button>
      {msg && <p role="status">{msg}</p>}
    </div>
  );
}
