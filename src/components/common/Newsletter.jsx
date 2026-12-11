import { useEffect, useId, useRef, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { trackEvent } from '../../utils/analytics';
async function newsletterRequest(action, payload) {
  const response = await fetch('/api/storefront?action=' + action, {
    method: 'POST',
    credentials: 'same-origin',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw Error('Newsletter service unavailable');
  const result = await response.json();
  if (
    result?.ok !== true ||
    (action === 'newsletter-action' &&
      result.state !== (payload.action === 'confirm' ? 'ACTIVE' : 'WITHDRAWN'))
  )
    throw Error('Newsletter request incomplete');
  return result;
}
const pendingActions = new Map();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Newsletter({ compact = false }) {
  const { t, pick, lang } = useLanguage();
  const uid = useId();
  const [invalid, setInvalid] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | sending | success | error
  const [error, setError] = useState('');

  const submitting = useRef(false);
  useEffect(() => {
    let active = true;
    let revision = 0;
    const run = async () => {
      const attempt = ++revision;
      const params = new URLSearchParams(location.hash.slice(1));
      const value = params.get('newsletter_action');
      if (!value) return;
      const parts = /^(INQ-\d{7,})\.(confirm|cancel)\.([A-Za-z0-9_-]{43})$/.exec(value);
      try {
        if (!parts) throw new Error('Invalid newsletter link');
        const [, id, action, token] = parts;
        if (!pendingActions.has(value)) {
          pendingActions.set(
            value,
            newsletterRequest('newsletter-action', { id, action, token }).finally(() =>
              pendingActions.delete(value),
            ),
          );
        }
        const result = await pendingActions.get(value);
        const latest = new URLSearchParams(location.hash.slice(1));
        if (!active || attempt !== revision || latest.get('newsletter_action') !== value) return;
        setStatus(result.state === 'ACTIVE' ? 'confirmed' : 'withdrawn');
        latest.delete('newsletter_action');
        const rest = latest.toString();
        history.replaceState(
          history.state,
          '',
          location.pathname + location.search + (rest ? '#' + rest : ''),
        );
      } catch {
        if (active && attempt === revision) {
          setStatus('error');
          setError('error');
        }
      }
    };
    void run();
    window.addEventListener('hashchange', run);
    window.addEventListener('online', run);
    return () => {
      active = false;
      window.removeEventListener('hashchange', run);
      window.removeEventListener('online', run);
    };
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (submitting.current) return;
    setError('');
    setInvalid('');
    if (!EMAIL_RE.test(email.trim())) {
      setError('invalid');
      setInvalid('email');
      e.currentTarget.elements.namedItem('newsletterEmail')?.focus();
      return;
    }
    if (!consent) {
      setError('required');
      setInvalid('consent');
      e.currentTarget.elements.namedItem('newsletterConsent')?.focus();
      return;
    }
    submitting.current = true;
    setStatus('sending');
    try {
      await newsletterRequest('newsletter', { email: email.trim(), consent: true, locale: lang });
      setStatus('success');
      trackEvent('newsletter_success', { source: compact ? 'footer' : 'section' });
    } catch {
      setStatus('error');
      setError('error');
    } finally {
      submitting.current = false;
    }
  };

  if (['success', 'confirmed', 'withdrawn'].includes(status)) {
    const feedback =
      status === 'success'
        ? pick({
            en: 'Check your inbox to confirm your subscription.',
            ar: 'راجع بريدك لتأكيد الاشتراك.',
          })
        : status === 'withdrawn'
          ? pick({ en: 'You are unsubscribed.', ar: 'تم إلغاء اشتراكك.' })
          : t.newsletter.success;
    return (
      <p className="newsletter-success" role="status">
        {feedback}
      </p>
    );
  }

  return (
    <form
      className={`newsletter-form${compact ? ' newsletter-form--compact' : ''}`}
      onSubmit={submit}
      noValidate
    >
      <div className="newsletter-input-row">
        <label className="sr-only" htmlFor={uid}>
          {t.newsletter.placeholder}
        </label>
        <input
          id={uid}
          name="newsletterEmail"
          dir="ltr"
          aria-invalid={invalid === 'email' || undefined}
          aria-describedby={invalid === 'email' ? uid + '-error' : undefined}
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (invalid === 'email') {
              setInvalid('');
              setError('');
            }
          }}
          placeholder={t.newsletter.placeholder}
          required
          autoComplete="email"
        />
        <button type="submit" className="btn-primary" disabled={status === 'sending'}>
          {status === 'sending' ? t.newsletter.subscribing : t.newsletter.subscribe}
        </button>
      </div>
      <label className="newsletter-consent">
        <input
          name="newsletterConsent"
          aria-invalid={invalid === 'consent' || undefined}
          aria-describedby={invalid === 'consent' ? uid + '-error' : undefined}
          type="checkbox"
          checked={consent}
          onChange={(e) => {
            setConsent(e.target.checked);
            if (invalid === 'consent') {
              setInvalid('');
              setError('');
            }
          }}
        />
        <span>{t.newsletter.consent}</span>
      </label>
      {error && (
        <p id={uid + '-error'} className="form-error" role="alert">
          {t.newsletter[error]}
        </p>
      )}
    </form>
  );
}
