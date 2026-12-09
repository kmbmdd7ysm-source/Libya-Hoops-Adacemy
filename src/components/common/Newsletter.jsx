import { useId, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { trackEvent } from '../../utils/analytics';
import { sendFormspree } from '../../services/formspree';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Newsletter({ compact = false }) {
  const { t, pick } = useLanguage();
  const uid = useId();
  const [invalid, setInvalid] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | sending | success | error
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (status === 'sending') return;
    setError('');
    setInvalid('');
    if (!EMAIL_RE.test(email.trim())) {
      setError(t.newsletter.invalid);
      setInvalid('email');
      e.currentTarget.elements.namedItem('newsletterEmail')?.focus();
      return;
    }
    if (!consent) {
      setError(t.newsletter.required);
      setInvalid('consent');
      e.currentTarget.elements.namedItem('newsletterConsent')?.focus();
      return;
    }
    setStatus('sending');
    try {
      const result = await sendFormspree(
        {
          email: email.trim(),
          source: 'newsletter',
          consent: true,
          submittedAt: new Date().toISOString(),
        },
        'LHA newsletter subscription',
      );
      if (result.queued) {
        setStatus('queued');
        return;
      }
      setStatus('success');
      trackEvent('newsletter_success', { source: compact ? 'footer' : 'section' });
    } catch {
      setStatus('error');
      setError(t.newsletter.error);
    }
  };

  if (status === 'success' || status === 'queued')
    return (
      <p className="newsletter-success" role="status">
        {status === 'queued'
          ? pick({
              en: 'Your subscription request is saved on this device for another delivery attempt.',
              ar: 'حُفظ طلب الاشتراك على هذا الجهاز لإعادة محاولة إرساله.',
            })
          : t.newsletter.success}
      </p>
    );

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
          {error}
        </p>
      )}
    </form>
  );
}
