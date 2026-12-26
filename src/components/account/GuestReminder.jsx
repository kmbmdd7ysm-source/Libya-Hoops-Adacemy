import { useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';

async function request(link, choice) {
  const match = /^#guest_renewal=(LHA-E-\d{1,20})\.([A-Za-z0-9_-]{43})$/.exec(link);
  if (!match) throw Error();
  const [, ref, token] = match;
  const response = await fetch('/api/center-vision-order-lookup', {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ guestReminder: { ref, token, ...choice } }),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status !== 200) throw Error();
  const result = await response.json();
  if (
    result?.ok !== true ||
    typeof result.enabled !== 'boolean' ||
    typeof result.closed !== 'boolean' ||
    !Number.isSafeInteger(result.revision) ||
    !Number.isFinite(Date.parse(result.endDate)) ||
    (choice.action !== 'read' &&
      (result.revision !== choice.revision + 1 || result.enabled !== (choice.action === 'request')))
  )
    throw Error();
  return result;
}

export default function GuestReminder({ link }) {
  const { pick, lang } = useLanguage();
  const [state, setState] = useState();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    if (location.hash === link) {
      try {
        history.replaceState(history.state, '', location.pathname + location.search);
      } catch {
        // Cookies, local storage and URL queries never carry the guest link.
      }
    }
    request(link, { action: 'read' }).then(
      (value) => {
        if (current) setState(value);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [link, retry]);
  async function change() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await request(link, {
        revision: state.revision,
        ...(state.enabled ? { action: 'withdraw' } : { action: 'request', language: lang }),
      });
      setState(result);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby="guest-renewal">
      <h2 id="guest-renewal">{pick({ en: 'Training reminder', ar: 'تذكير بتجديد التدريب' })}</h2>
      {failed ? (
        <>
          <p role="alert">
            {pick({
              en: 'We could not confirm this choice. Check the original email link and refresh the status.',
              ar: 'تعذّر تأكيد اختيارك. تأكد من الرابط في البريد الأصلي وحدّث الحالة.',
            })}
          </p>
          <button
            className="btn-secondary"
            onClick={() => {
              setState(undefined);
              setFailed(false);
              setRetry((n) => n + 1);
            }}
          >
            {pick({ en: 'Refresh status', ar: 'تحديث الحالة' })}
          </button>
        </>
      ) : !state ? (
        <p role="status">{pick({ en: 'Checking…', ar: 'جارٍ التحقق…' })}</p>
      ) : state.closed ? (
        <p role="status">
          {pick({
            en: 'The reminder has already been processed.',
            ar: 'تمت معالجة التذكير بالفعل.',
          })}
        </p>
      ) : (
        <>
          <p role="status">
            {state.enabled
              ? pick({
                  en: 'One reminder requested. Use the original email link to cancel before dispatch.',
                  ar: 'طلبت تذكيرًا واحدًا. يمكنك إلغاؤه من رابط البريد الأصلي قبل الإرسال.',
                })
              : pick({ en: 'Reminders are off.', ar: 'التذكيرات متوقفة.' })}
          </p>
          <p>
            {pick({
              en: 'One email in the final 72 hours before your access ends on',
              ar: 'رسالة واحدة خلال آخر 72 ساعة قبل انتهاء الاشتراك في',
            })}{' '}
            <time dateTime={state.endDate}>{new Date(state.endDate).toLocaleString(lang)}</time>.{' '}
            {pick({ en: 'No automatic renewal or payment.', ar: 'بدون تجديد أو دفع تلقائي.' })}
          </p>
          <button className="btn-secondary" disabled={busy} onClick={change}>
            {state.enabled
              ? pick({ en: 'Cancel reminder', ar: 'إلغاء التذكير' })
              : pick({ en: 'Email me once', ar: 'ذكّرني مرة بالبريد' })}
          </button>
        </>
      )}
    </section>
  );
}
