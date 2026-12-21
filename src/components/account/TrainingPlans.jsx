import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../icons/Icon';
import { customerRequest } from '../../services/customer';

function PrivatePlanFile({ userId, enrollmentPublicId }) {
  const { pick } = useLanguage();
  const [state, setState] = useState('idle');
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  async function download() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setState('loading');
    try {
      const result = await customerRequest('training-file', {
        userId,
        trainingPage: enrollmentPublicId,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (result.enrollmentPublicId !== enrollmentPublicId || !result.pdf.startsWith('JVBERi0'))
        throw Error();
      const bytes = Uint8Array.from(atob(result.pdf), (ch) => ch.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.download = 'LHA-training.pdf';
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setState('idle');
    } catch {
      if (!controller.signal.aborted) setState('failed');
    } finally {
      active.current = null;
    }
  }
  return (
    <button
      type="button"
      className="btn-secondary"
      onClick={download}
      disabled={state === 'loading'}
      aria-live="polite"
    >
      {state === 'loading'
        ? pick({ en: 'Loading…', ar: 'جارٍ التحميل…' })
        : state === 'failed'
          ? pick({ en: 'File unavailable. Retry', ar: 'الملف غير متاح. أعد المحاولة' })
          : pick({ en: 'Download training plan (PDF)', ar: 'تحميل خطة التدريب (PDF)' })}
    </button>
  );
}

function TrainingCard({ plan, userId, reload }) {
  const { lang, pick } = useLanguage();
  const [preference, setPreference] = useState(plan.renewal);
  const [saving, setSaving] = useState(false);
  const { enrollmentPublicId, endDate } = plan;
  const { method, enabled, revision, sent } = preference;
  if (!plan.programPublicId && !enabled) return null;
  const transfer = method === 'bank_transfer';
  const title = plan.programPublicId
    ? pick({ en: plan.nameEn, ar: plan.nameAr })
    : pick({ en: 'Training renewal', ar: 'تجديد التدريب' }) + ' · ' + enrollmentPublicId;
  const material = pick({ en: plan.materialEn, ar: plan.materialAr });

  async function changePreference() {
    if (saving) return;
    setSaving(true);
    const body = {
      enrollmentPublicId,
      revision,
      enabled: !enabled,
      ...(!enabled && { method, endDate, language: lang }),
    };
    try {
      const receipt = await customerRequest('renewals', { userId, body });
      setPreference({ ...preference, enabled: receipt.enabled, revision: receipt.revision });
    } catch {
      // A lost response could have committed. Read the authoritative choice
      // again instead of attempting another write with a stale revision.
      reload(true);
    } finally {
      setSaving(false);
    }
  }

  const explanation = transfer
    ? pick({
        en: 'Get one email with bank transfer instructions in the last 72 hours. A new period starts only after your new payment is verified.',
        ar: 'تصلك رسالة واحدة بتعليمات التحويل المصرفي خلال آخر ٧٢ ساعة. لا تبدأ الفترة الجديدة إلا بعد التحقق من استلام دفعتك الجديدة.',
      })
    : pick({
        en: 'Get one email reminder in the last 72 hours. Choose a new period and pay in cash to renew.',
        ar: 'يصلك تذكير واحد بالبريد الإلكتروني خلال آخر ٧٢ ساعة. للتجديد اختر فترة جديدة وادفع نقداً.',
      });
  return (
    <article className="order-card training-access">
      <div className="order-card-head">
        <div>
          <h3>
            <bdi>{title}</bdi>
          </h3>
          {endDate && (
            <time dateTime={endDate}>
              {pick({ en: 'Access ends ', ar: 'ينتهي الوصول في ' })}
              {new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(
                new Date(endDate),
              )}
            </time>
          )}
        </div>
      </div>
      {plan.fileAvailable === true && (
        <PrivatePlanFile
          key={userId + enrollmentPublicId}
          userId={userId}
          enrollmentPublicId={enrollmentPublicId}
        />
      )}
      {material && (
        <details>
          <summary>
            {pick({ en: 'View training plan', ar: 'عرض خطة التدريب' })}
            <Icon name="chevron" size={20} />
          </summary>
          <p dir="auto">{material}</p>
        </details>
      )}
      <p role="status">
        {sent
          ? pick({ en: 'Renewal email sent.', ar: 'تم إرسال رسالة التجديد.' })
          : enabled
            ? pick({ en: 'Renewal email requested.', ar: 'تم طلب رسالة التجديد.' })
            : pick({ en: 'One-time purchase.', ar: 'شراء لمرة واحدة.' })}{' '}
        {pick({ en: 'No automatic charges.', ar: 'لا يتم خصم أي مبلغ تلقائياً.' })}
      </p>
      {!sent && (method || enabled) && (
        <>
          {!enabled && <p>{explanation}</p>}
          <button
            type="button"
            className="btn-secondary"
            disabled={saving}
            aria-busy={saving}
            onClick={changePreference}
          >
            {saving
              ? pick({ en: 'Saving…', ar: 'جارٍ الحفظ…' })
              : enabled
                ? pick({ en: 'Cancel renewal email', ar: 'إلغاء رسالة التجديد' })
                : transfer
                  ? pick({
                      en: 'Email me renewal instructions',
                      ar: 'أرسلوا لي تعليمات التجديد بالبريد',
                    })
                  : pick({ en: 'Email me a renewal reminder', ar: 'ذكّروني بالتجديد عبر البريد' })}
          </button>
        </>
      )}
    </article>
  );
}

export default function TrainingPlans({ userId }) {
  const { pick } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [warning, setWarning] = useState(false);
  function reload(failed = false) {
    setResult(null);
    setWarning(failed);
    setAttempt((previous) => previous + 1);
  }

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const { signal } = controller;
    let expiry;
    async function read() {
      try {
        const plans = [];
        let trainingPage = 'first';
        do {
          const page = await customerRequest('renewals', { userId, trainingPage, signal });
          plans.push(...page.plans);
          trainingPage = page.next;
        } while (trainingPage);
        if (signal.aborted) return;
        const active = plans.filter(
          (plan) => !plan.endDate || Date.parse(plan.endDate) > Date.now(),
        );
        setResult({ userId, plans: active });
        // Recheck server authorization at expiry even if the tab stays open.
        const ends = active.filter((plan) => plan.endDate).map((plan) => Date.parse(plan.endDate));
        if (ends.length) {
          expiry = setTimeout(
            () => reload(),
            Math.min(2147483647, Math.max(0, Math.min(...ends) - Date.now())),
          );
        }
      } catch {
        if (!signal.aborted) setResult({ userId, error: true });
      }
    }
    const refresh = () => {
      if (document.visibilityState === 'visible') reload();
    };
    void read();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      clearTimeout(expiry);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId, attempt]);

  if (!userId) return null;
  if (!result || result.userId !== userId)
    return (
      <p role="status">{pick({ en: 'Loading training plans…', ar: 'جارٍ تحميل خطط التدريب…' })}</p>
    );
  if (!result.error && !result.plans.length && !warning) return null;
  return (
    <section className="orders-list" aria-labelledby="training-plans-heading">
      <h2 id="training-plans-heading">{pick({ en: 'My training', ar: 'تدريباتي' })}</h2>
      {result.error ? (
        <div className="notice notice--info" role="alert">
          {pick({ en: 'We couldn’t load your training plans.', ar: 'تعذّر تحميل خطط التدريب.' })}{' '}
          <button type="button" className="btn-secondary" onClick={() => reload()}>
            {pick({ en: 'Retry', ar: 'إعادة المحاولة' })}
          </button>
        </div>
      ) : (
        <>
          {warning && (
            <p role="alert">
              {pick({
                en: 'We could not confirm the change. Check your current preference below.',
                ar: 'تعذر تأكيد التغيير. راجع تفضيلك الحالي أدناه.',
              })}
            </p>
          )}
          {result.plans.map((plan) => (
            <TrainingCard
              key={plan.enrollmentPublicId}
              plan={plan}
              userId={userId}
              reload={reload}
            />
          ))}
        </>
      )}
    </section>
  );
}
