import Icon from '../components/icons/Icon';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useSectionAnchor } from '../hooks/useSectionAnchor';
import { SITE } from '../config';
import Seo from '../components/common/Seo';
import PageHero from '../components/common/PageHero';
import Breadcrumbs from '../components/common/Breadcrumbs';
import { useTrainingOffers, withTrainingListing } from '../services/trainingOffers';
import { onlineTraining } from '../data/onlineTraining';
import { enabledPrograms } from '../data/programs';
import { upcomingEvents } from '../data/events';
import { sendContactInquiry } from '../services/formspree';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Match the gateway's requiredText limit in Unicode code points. Never
// truncate an inquiry to make it fit a request.
function validText(value, maximum) {
  const text = value.trim();
  return text !== '' && !text.includes('\0') && Array.from(text).length <= maximum;
}

const TYPE_KEYS = [
  'general',
  'program',
  'event',
  'order',
  'coaching',
  'partnership',
  'sponsorship',
  'media',
];

export default function ContactPage() {
  const { t, pick, lang } = useLanguage();
  const [params] = useSearchParams();
  const location = useLocation();
  useSectionAnchor('contact-form');

  const [form, setForm] = useState({
    inquiryType: TYPE_KEYS.includes(params.get('type')) ? params.get('type') : 'general',
    fullName: '',
    email: '',
    phone: '',
    country: '',
    city: '',
    subject: '',
    message: '',
    program: params.get('program') || '',
    event: params.get('event') || '',
    orderNumber: params.get('type') === 'order' ? location.state?.orderNumber || '' : '',
  });
  const offers = useTrainingOffers(form.inquiryType === 'program');
  const formRef = useRef(null);
  const submitting = useRef(false);
  const draftRevision = useRef(0);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState('idle'); // idle | sending | success | error

  const receiptRef = useRef(null);
  useEffect(() => {
    if (status === 'success' || status === 'queued') receiptRef.current?.focus();
  }, [status]);

  const set = (k) => (e) => {
    const value = e.target.value;
    draftRevision.current++;
    setErrors((old) => ({ ...old, [k]: undefined }));
    setForm((old) => ({ ...old, [k]: value }));
  };

  const socials = Object.entries(SITE.social).filter(([, v]) => v);
  const hasInfo =
    SITE.email || SITE.phone || pick(SITE.address) || pick(SITE.hours) || socials.length > 0;

  const validate = () => {
    const e = {};
    const email = form.email.trim().toLowerCase();
    if (!validText(form.fullName, 160)) e.fullName = true;
    if (email.includes('\0') || email.length > 240 || !EMAIL_RE.test(email)) e.email = true;
    if (!validText(form.message, 5000)) e.message = true;
    if (!consent) e.consent = true;
    setErrors(e);
    if (Object.keys(e).length)
      requestAnimationFrame(() => formRef.current?.querySelector('[aria-invalid="true"]')?.focus());
    return Object.keys(e).length === 0;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    if (submitting.current || !validate()) return;
    submitting.current = true;
    const sentRevision = draftRevision.current;
    setStatus('sending');
    const payload = {
      ...form,
      email: form.email.trim(),
      program: form.inquiryType === 'program' ? form.program : '',
      event: form.inquiryType === 'event' ? form.event : '',
      orderNumber: form.inquiryType === 'order' ? form.orderNumber : '',
      language: lang,
      submittedAt: new Date().toISOString(),
    };
    try {
      const receipt = await sendContactInquiry(
        payload,
        `LHA contact: ${form.subject || form.inquiryType}`,
      );
      // The receipt belongs to the sent draft. Leave newer text and consent
      // editable, even if the previous request succeeded or was queued.
      setStatus(
        sentRevision === draftRevision.current ? (receipt.queued ? 'queued' : 'success') : 'idle',
      );
    } catch {
      setStatus(sentRevision === draftRevision.current ? 'error' : 'idle');
    } finally {
      submitting.current = false;
    }
  };

  return (
    <div className="contact-page">
      <Seo title={t.contact.title} description={t.contact.sub} path="/contact" />
      <PageHero
        title={t.contact.title}
        image="/images/training/basketball-iq.webp"
        position="center 45%"
        description={pick({
          en: 'Ask us about an order, a training program or the academy.',
          ar: 'راسلنا بشأن طلبك أو برنامج تدريبي أو أي استفسار عن الأكاديمية.',
        })}
      />
      <div className="container">
        <Breadcrumbs items={[{ label: t.contact.title }]} />
      </div>

      <section className="section contact-section">
        <div className={`container contact-grid${hasInfo ? '' : ' contact-grid--single'}`}>
          <div id="contact-form" className="contact-form-wrap" tabIndex={-1}>
            {['success', 'queued'].includes(status) ? (
              <div ref={receiptRef} tabIndex={-1} className="notice notice--ok" role="status">
                <h2>
                  {status === 'queued'
                    ? pick({ en: 'Message saved for delivery', ar: 'حُفظت رسالتك للإرسال' })
                    : t.contact.success}
                </h2>
                {status === 'queued' && (
                  <p>
                    {pick({
                      en: 'We’ll retry from this browser when you reconnect or revisit the site.',
                      ar: 'سنعيد محاولة الإرسال من هذا المتصفح عند عودة الاتصال أو زيارتك التالية.',
                    })}
                  </p>
                )}
                <Link to="/help" className="inline-link">
                  {pick({ en: 'Back to help', ar: 'العودة للمساعدة' })}
                </Link>
              </div>
            ) : (
              <form ref={formRef} className="contact-form" onSubmit={submit} noValidate>
                <div className="field-row">
                  <label className="field">
                    <span>{t.contact.inquiryType}</span>
                    <select value={form.inquiryType} onChange={set('inquiryType')}>
                      {TYPE_KEYS.map((k) => (
                        <option key={k} value={k}>
                          {t.contact.types[k]}
                        </option>
                      ))}
                    </select>
                  </label>

                  {form.inquiryType === 'program' && (
                    <label className="field">
                      <span>{t.contact.program}</span>
                      <select value={form.program} onChange={set('program')}>
                        <option value="">{t.contact.select}</option>
                        <optgroup label={t.nav.onlineTraining}>
                          {onlineTraining
                            .filter((p) => p.available !== false)
                            .map((p) => (
                              <option key={p.id} value={'online/' + p.slug}>
                                {pick(withTrainingListing(p, offers).title)}
                              </option>
                            ))}
                        </optgroup>
                        <optgroup label={t.nav.programs}>
                          {enabledPrograms().map((p) => (
                            <option key={p.id} value={p.slug}>
                              {pick(p.name)}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </label>
                  )}
                  {form.inquiryType === 'event' && upcomingEvents().length > 0 && (
                    <label className="field">
                      <span>{t.contact.event}</span>
                      <select value={form.event} onChange={set('event')}>
                        <option value="">{t.contact.select}</option>
                        {upcomingEvents().map((e) => (
                          <option key={e.id} value={e.slug}>
                            {pick(e.title)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {form.inquiryType === 'order' && (
                    <label className="field">
                      <span>{t.contact.orderNumber}</span>
                      <input
                        name="orderNumber"
                        dir="ltr"
                        value={form.orderNumber}
                        onChange={set('orderNumber')}
                      />
                    </label>
                  )}
                </div>
                <div className="field-row">
                  <label className="field">
                    <span>{t.contact.fullName}</span>
                    <input
                      required
                      dir="auto"
                      value={form.fullName}
                      onChange={set('fullName')}
                      autoComplete="name"
                      aria-describedby={errors.fullName ? 'contact-fullName-error' : undefined}
                      aria-invalid={!!errors.fullName}
                    />
                    {errors.fullName && (
                      <span id="contact-fullName-error" className="form-error">
                        {pick(
                          Array.from(form.fullName.trim()).length > 160
                            ? {
                                en: 'Use 160 characters or fewer.',
                                ar: 'اكتب الاسم في 160 حرفاً أو أقل.',
                              }
                            : { en: 'Enter your name.', ar: 'أدخل اسمك.' },
                        )}
                      </span>
                    )}
                  </label>
                  <label className="field">
                    <span>{t.contact.email}</span>
                    <input
                      type="email"
                      dir="ltr"
                      required
                      value={form.email}
                      onChange={set('email')}
                      autoComplete="email"
                      aria-describedby={errors.email ? 'contact-email-error' : undefined}
                      aria-invalid={!!errors.email}
                    />
                    {errors.email && (
                      <span id="contact-email-error" className="form-error">
                        {t.contact.invalidEmail}
                      </span>
                    )}
                  </label>
                </div>

                <label className="field">
                  <span>{t.contact.message}</span>
                  <textarea
                    rows="4"
                    dir="auto"
                    required
                    value={form.message}
                    onChange={set('message')}
                    aria-describedby={errors.message ? 'contact-message-error' : undefined}
                    aria-invalid={!!errors.message}
                  />
                  {errors.message && (
                    <span id="contact-message-error" className="form-error">
                      {pick(
                        Array.from(form.message.trim()).length > 5000
                          ? {
                              en: 'Use 5,000 characters or fewer.',
                              ar: 'اختصر الرسالة إلى 5000 حرف أو أقل.',
                            }
                          : { en: 'Write your message.', ar: 'اكتب رسالتك.' },
                      )}
                    </span>
                  )}
                </label>

                <details className="contact-extra">
                  <summary>
                    {pick({
                      en: 'Subject and contact details (optional)',
                      ar: 'الموضوع وبيانات التواصل (اختياري)',
                    })}
                    <Icon name="chevron" size={18} />
                  </summary>
                  <div className="field-row">
                    <label className="field">
                      <span>{t.contact.subject}</span>
                      <input value={form.subject} onChange={set('subject')} />
                    </label>

                    <label className="field">
                      <span>{t.contact.phone}</span>
                      <input
                        type="tel"
                        dir="ltr"
                        value={form.phone}
                        onChange={set('phone')}
                        autoComplete="tel"
                      />
                    </label>
                    <label className="field">
                      <span>{t.contact.country}</span>
                      <input
                        value={form.country}
                        onChange={set('country')}
                        autoComplete="country-name"
                      />
                    </label>
                    <label className="field">
                      <span>{t.contact.city}</span>
                      <input
                        value={form.city}
                        onChange={set('city')}
                        autoComplete="address-level2"
                      />
                    </label>
                  </div>
                </details>
                <label className="field-check contact-consent">
                  <input
                    type="checkbox"
                    required
                    checked={consent}
                    onChange={(e) => {
                      draftRevision.current++;
                      setConsent(e.target.checked);
                      setErrors((old) => ({ ...old, consent: undefined }));
                    }}
                    aria-describedby={errors.consent ? 'contact-consent-error' : undefined}
                    aria-invalid={!!errors.consent}
                  />
                  <span>
                    {t.contact.consent}{' '}
                    <Link
                      to="/privacy-policy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-link"
                    >
                      {t.nav.privacy}
                    </Link>
                  </span>
                </label>
                {errors.consent && (
                  <span id="contact-consent-error" className="form-error">
                    {pick({
                      en: 'Confirm consent to send your message.',
                      ar: 'أكّد موافقتك لإرسال الرسالة.',
                    })}
                  </span>
                )}

                {status === 'error' && (
                  <div className="notice notice--info" role="alert">
                    <p>{t.contact.error}</p>
                  </div>
                )}

                <button
                  type="submit"
                  className="btn-primary block"
                  aria-busy={status === 'sending'}
                  disabled={status === 'sending'}
                >
                  {status === 'sending' ? t.contact.sending : t.contact.send}
                </button>
              </form>
            )}
          </div>

          {hasInfo && (
            <aside className="contact-info">
              <h2>{t.contact.info}</h2>
              <ul className="contact-list">
                {SITE.email && (
                  <li>
                    <span className="contact-key">{t.contact.email}</span>
                    <bdi dir="ltr">{SITE.email}</bdi>
                    <a className="inline-link" href="#contact-form">
                      {pick({ en: 'Go to contact form', ar: 'الانتقال إلى نموذج التواصل' })}
                    </a>
                  </li>
                )}
                {SITE.phone && (
                  <li>
                    <span className="contact-key">{t.contact.phone}</span>
                    <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} dir="ltr">
                      {SITE.phone}
                    </a>
                  </li>
                )}
                {pick(SITE.address) && (
                  <li>
                    <span className="contact-key">{t.contact.address}</span>
                    <span>{pick(SITE.address)}</span>
                  </li>
                )}
                {pick(SITE.hours) && (
                  <li>
                    <span className="contact-key">{t.contact.hours}</span>
                    <span>{pick(SITE.hours)}</span>
                  </li>
                )}
              </ul>
              {socials.length > 0 && (
                <div className="contact-social">
                  <span className="contact-key">{t.contact.follow}</span>
                  <div className="contact-networks">
                    {socials.map(([k, v]) => (
                      <a
                        key={k}
                        href={v}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-link"
                      >
                        {t.common[k] || k}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </section>
    </div>
  );
}
