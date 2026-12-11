import { useEffect, useId, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { trackEvent } from '../../utils/analytics';
async function newsletterRequest(action, payload) {
  const response = await fetch('/api/storefront?action=' + action, { method:'POST', credentials:'same-origin',
    redirect:'error', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload), signal:AbortSignal.timeout(18000) });
  if (!response.ok) throw Error('Newsletter service unavailable');
  const result = await response.json();
  if (result?.ok !== true || (action === 'newsletter-action' && !['ACTIVE','WITHDRAWN'].includes(result.state))) throw Error('Newsletter request incomplete');
  return result;
}
let pendingAction;


const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Newsletter({ compact = false }) {
  const { t, pick, lang } = useLanguage();
  const uid = useId();
  const [invalid, setInvalid] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | sending | success | error
  const [error, setError] = useState('');

  useEffect(() => {
    const value = new URLSearchParams(location.hash.slice(1)).get('newsletter_action');
    if (!value) return;
    const [id, action, token] = value.split('.');
    if (!pendingAction || pendingAction.value !== value) {
      const promise = newsletterRequest('newsletter-action', { id, action, token }).finally(() => {
        if (pendingAction?.promise === promise) pendingAction = undefined;
      });
      pendingAction = { value, promise };
    }
    let active = true;
    pendingAction.promise.then(result => {
      if (active) {
        setStatus(result.state === 'ACTIVE' ? 'confirmed' : 'withdrawn');
        history.replaceState(history.state, '', location.pathname + location.search);
      }
    }).catch(() => { if (active) { setStatus('error'); setError('error'); } });
    return () => { active = false; };
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (status === 'sending') return;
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
    setStatus('sending');
    try {
      await newsletterRequest('newsletter', { email: email.trim(), consent: true, locale: lang });
      setStatus('success');
      trackEvent('newsletter_success', { source: compact ? 'footer' : 'section' });
    } catch {
      setStatus('error');
      setError('error');
    }
  };

  if (['success', 'confirmed', 'withdrawn'].includes(status)) {
    const feedback = status === 'success' ? pick({ en:'Check your inbox to confirm your subscription.', ar:'راجع بريدك لتأكيد الاشتراك.' })
      : status === 'withdrawn' ? pick({ en:'You are unsubscribed.', ar:'تم إلغاء اشتراكك.' }) : t.newsletter.success;
    return <p className="newsletter-success" role="status">{feedback}</p>;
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
