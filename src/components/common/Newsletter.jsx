import { useEffect, useId, useRef, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { trackEvent } from '../../utils/analytics';
import { publicReadDelay } from '../../utils/retryAfter';
async function newsletterRequest(action, payload) {
  const response = await fetch('/api/storefront?action=' + action, {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'strict-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(18000),
  });
  if (response.status !== 200)
    throw Object.assign(Error('Newsletter service unavailable'), {
      terminal: [400, 404, 410, 422].includes(response.status),
      delay: publicReadDelay(response),
    });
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

function clearLink(params) {
  params.delete('newsletter_action');
  const rest = params.toString();
  try {
    history.replaceState(
      history.state,
      '',
      location.pathname + location.search + (rest ? '#' + rest : ''),
    );
  } catch {
    // A denied history update cannot invalidate a central receipt.
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Newsletter({ compact = false }) {
  const { t, pick, lang } = useLanguage();
  const uid = useId();
  const [invalid, setInvalid] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | sending | success | error
  const [error, setError] = useState('');

  const submitting = useRef(0);
  const draft = useRef(0);
  useEffect(() => {
    let active = true;
    let revision = 0;
    let timer, heldValue, linkValue, linkDraft;
    let retryAt = 0;
    const run = async (automatic = false) => {
      const params = new URLSearchParams(location.hash.slice(1));
      const values = params.getAll('newsletter_action');
      const [value] = values;
      if (value === heldValue && performance.now() < retryAt) return;
      const attempt = ++revision;
      clearTimeout(timer);
      heldValue = undefined;
      retryAt = 0;
      // Network retries belong to the original link. They cannot supersede
      // a new address or consent change made while the reply was pending.
      if (value !== linkValue) {
        linkValue = value;
        linkDraft = ++draft.current;
      }
      if (!values.length) return;
      const parts = /^(INQ-\d{7,})\.(confirm|cancel)\.([A-Za-z0-9_-]{43})$/.exec(value);
      if (!parts || values.length !== 1) {
        setStatus('error');
        setError('error');
        clearLink(params);
        return;
      }
      const current = () => {
        const latest = new URLSearchParams(location.hash.slice(1)).getAll('newsletter_action');
        return active && attempt === revision && latest.length === 1 && latest[0] === value;
      };
      try {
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
        if (!current()) return;
        clearLink(new URLSearchParams(location.hash.slice(1)));
        // A confirmed withdrawal takes precedence over an in-flight signup,
        // but never discard a newer draft the customer has not submitted.
        const pendingWithdrawal =
          result.state === 'WITHDRAWN' && submitting.current === draft.current;
        if (draft.current !== linkDraft && !pendingWithdrawal) return;
        draft.current++;
        setStatus(result.state === 'ACTIVE' ? 'confirmed' : 'withdrawn');
      } catch (failure) {
        if (!current()) return;
        if (draft.current === linkDraft) {
          setStatus('error');
          setError('error');
        }
        if (failure.terminal) {
          clearLink(new URLSearchParams(location.hash.slice(1)));
          return;
        }
        // Only the same one-use link may be retried. Center Vision acknowledges
        // lost confirmations while the grant is current, never after withdrawal.
        heldValue = value;
        retryAt = performance.now() + (failure.delay || 0);
        if (!automatic) {
          timer = setTimeout(
            () => {
              if (current()) void run(true);
            },
            failure.delay ? failure.delay + 1 : 2500,
          );
        }
      }
    };
    const resume = () => void run();
    void run();
    window.addEventListener('hashchange', resume);
    window.addEventListener('online', resume);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('hashchange', resume);
      window.removeEventListener('online', resume);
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
    const sentDraft = ++draft.current;
    submitting.current = sentDraft;
    setStatus('sending');
    try {
      await newsletterRequest('newsletter', { email: email.trim(), consent: true, locale: lang });
      if (draft.current !== sentDraft) return;
      setStatus('success');
      trackEvent('newsletter_success', { source: compact ? 'footer' : 'section' });
    } catch {
      if (draft.current !== sentDraft) return;
      setStatus('error');
      setError('error');
    } finally {
      submitting.current = 0;
      if (sentDraft !== draft.current)
        setStatus((previous) => (previous === 'sending' ? 'idle' : previous));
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
            draft.current++;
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
            draft.current++;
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
