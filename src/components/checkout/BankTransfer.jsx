import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import { bankReference, transferAmount } from '../../utils/bankTransfer';
import { settleTransfer, updateTransfer } from '../../services/bankTransfer';

const headings = {
  pending: { en: 'Bank transfer pending', ar: 'بانتظار التحويل المصرفي' },
  review: { en: 'Transfer under review', ar: 'التحويل قيد المراجعة' },
  paid: { en: 'Payment confirmed', ar: 'تم تأكيد الدفع' },
  cancelled: { en: 'Order cancelled', ar: 'تم إلغاء الطلب' },
  expired: { en: 'Transfer window expired', ar: 'انتهت مهلة التحويل' },
  refunded: { en: 'Payment refunded', ar: 'تم استرداد المبلغ' },
  partial_refund: { en: 'Payment partially refunded', ar: 'تم استرداد جزء من المبلغ' },
};

function CopyInstructions({ receipt, orderNumber, busy }) {
  const { pick } = useLanguage();
  const [result, setResult] = useState('');
  async function copy() {
    if (busy || Date.now() >= Date.parse(receipt.expiresAt)) return;
    const { bankName, beneficiary, accountNumber } = receipt.instructions;
    try {
      await navigator.clipboard.writeText(
        [
          bankName,
          beneficiary,
          accountNumber,
          receipt.amountLyd + ' LYD',
          pick({ en: 'Transfer reference', ar: 'مرجع التحويل' }) + ' ' + orderNumber,
          pick({ en: 'Send before', ar: 'حوّل قبل' }) + ' ' + receipt.expiresAt,
        ].join('\n'),
      );
      setResult('copied');
    } catch {
      setResult('manual');
    }
  }
  return (
    <>
      <button type="button" className="link-btn" onClick={copy} disabled={busy}>
        {pick({ en: 'Copy transfer instructions', ar: 'نسخ تعليمات التحويل' })}
      </button>
      <span className="field-help" role="status">
        {result === 'copied' && pick({ en: 'Copied', ar: 'تم النسخ' })}
        {result === 'manual' &&
          pick({
            en: 'Select and copy the details above.',
            ar: 'حدّد البيانات أعلاه وانسخها يدوياً.',
          })}
      </span>
    </>
  );
}

export default function BankTransfer({ transfer, removePurchased, onClose }) {
  const { pick, lang, t } = useLanguage();
  const { record } = transfer;
  const [receipt, setReceipt] = useState(transfer.receipt);
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [now, setNow] = useState(Date.now);
  const request = useRef(null);
  const heading = useRef(null);
  const status = receipt?.status;
  const pending = status === 'pending';
  const expiry = Date.parse(receipt?.expiresAt);
  const canPay = pending && expiry > now && !failed;
  const finished = status && !pending && status !== 'review';

  async function check(operation, proof = undefined) {
    if (request.current) return;
    const current = {};
    request.current = current;
    setBusy(true);
    setInvalid(false);
    try {
      const verified = await updateTransfer(record, operation, proof);
      if (request.current !== current) return;
      setReceipt(verified);
      setNow(Date.now());
      setFailed(false);
      setReference('');
      setAmount('');
    } catch {
      if (request.current === current) setFailed(true);
    } finally {
      if (request.current === current) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  useEffect(() => {
    heading.current?.focus();
    if (!transfer.receipt) void check('status');
    return () => {
      request.current = null;
    };
  }, [transfer]);

  useEffect(() => {
    if (!canPay) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(86400000, Math.max(0, expiry - Date.now())),
    );
    return () => clearTimeout(timer);
  }, [canPay, expiry, now]);

  useEffect(() => {
    if (!finished) return;
    let active = true;
    void settleTransfer(record, receipt, () => active, removePurchased).catch(() => {
      // Keep the saved receipt for another verified cleanup after a storage outage.
    });
    return () => {
      active = false;
    };
  }, [finished, record, receipt, removePurchased]);

  function submit(event) {
    event.preventDefault();
    if (Date.now() >= expiry) {
      setNow(Date.now());
      return;
    }
    if (
      !bankReference(reference.trim()) ||
      transferAmount(amount.trim()) !== transferAmount(receipt.amountLyd)
    ) {
      setInvalid(true);
      return;
    }
    void check('proof', { bankReference: reference.trim(), amountLyd: amount.trim() });
  }

  return (
    <section className="checkout-state">
      <div className="container">
        <div className="order-confirmed transfer-details">
          <h1 ref={heading} tabIndex={-1} aria-live="polite">
            {pick(headings[status] || { en: 'Bank transfer', ar: 'تحويل مصرفي' })}
          </h1>
          <p>
            {pick({ en: 'Transfer reference', ar: 'مرجع التحويل' })}{' '}
            <strong>
              <bdi>{record.orderNumber}</bdi>
            </strong>
          </p>
          {receipt && (
            <p>
              {pick({ en: 'Order total', ar: 'إجمالي الطلب' })}{' '}
              <strong>
                <bdi>{receipt.amountLyd} LYD</bdi>
              </strong>
            </p>
          )}
          {failed && (
            <p role="alert" className="form-error">
              {pick({
                en: 'We could not verify this transfer. Check its status before trying again. Do not pay twice.',
                ar: 'تعذر التحقق من التحويل. راجع حالته قبل إعادة المحاولة ولا تدفع مرتين.',
              })}
            </p>
          )}
          {pending && !failed && !canPay && (
            <p role="status">
              {pick({
                en: 'The payment window has closed. Do not transfer funds. Check the order status.',
                ar: 'انتهت مهلة الدفع. لا تحوّل المبلغ. تحقّق من حالة الطلب.',
              })}
            </p>
          )}
          {status === 'review' && (
            <p>
              {pick({
                en: 'We received your bank reference. Payment is awaiting verification. Please do not transfer the amount again.',
                ar: 'استلمنا رقم العملية المصرفية والدفع بانتظار التحقق. لا تحوّل المبلغ مرة أخرى.',
              })}
            </p>
          )}
          {canPay && (
            <>
              <p>
                {pick({
                  en: 'Include the transfer reference above in the bank memo. Send the exact amount before',
                  ar: 'اكتب مرجع التحويل أعلاه في وصف العملية وحوّل المبلغ المحدد قبل',
                })}{' '}
                <time dateTime={receipt.expiresAt}>
                  {new Date(expiry).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB')}
                </time>
              </p>
              <dl className="order-detail-status">
                <div>
                  <dt>{pick({ en: 'Bank', ar: 'المصرف' })}</dt>
                  <dd>
                    <bdi>{receipt.instructions.bankName}</bdi>
                  </dd>
                </div>
                <div>
                  <dt>{pick({ en: 'Beneficiary', ar: 'المستفيد' })}</dt>
                  <dd>
                    <bdi>{receipt.instructions.beneficiary}</bdi>
                  </dd>
                </div>
                <div>
                  <dt>{pick({ en: 'Account number', ar: 'رقم الحساب' })}</dt>
                  <dd>
                    <bdi dir="ltr">{receipt.instructions.accountNumber}</bdi>
                  </dd>
                </div>
              </dl>
              <CopyInstructions
                key={record.orderNumber}
                receipt={receipt}
                orderNumber={record.orderNumber}
                busy={busy}
              />
              <form className="checkout-form" onSubmit={submit} aria-busy={busy}>
                <fieldset className="form-block" disabled={busy}>
                  <legend>{pick({ en: 'Proof of transfer', ar: 'إثبات التحويل' })}</legend>
                  <label className="field">
                    <span>
                      {pick({
                        en: 'Bank transaction reference',
                        ar: 'رقم العملية الصادر عن المصرف',
                      })}
                    </span>
                    <input
                      dir="ltr"
                      autoComplete="off"
                      required
                      maxLength={64}
                      spellCheck={false}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? 'transfer-error' : undefined}
                      value={reference}
                      onChange={(event) => setReference(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>{pick({ en: 'Amount sent (LYD)', ar: 'المبلغ المحوّل (د.ل)' })}</span>
                    <input
                      dir="ltr"
                      inputMode="decimal"
                      autoComplete="off"
                      required
                      maxLength={20}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? 'transfer-error' : undefined}
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                    />
                  </label>
                  {invalid && (
                    <p id="transfer-error" className="form-error" role="alert">
                      {pick({
                        en: 'Enter the exact amount and the bank’s 6–64 character reference using letters A–Z, digits or hyphens.',
                        ar: 'أدخل المبلغ المطابق ورقم العملية من المصرف (6–64 حرفًا إنجليزيًا أو رقمًا أو شرطة).',
                      })}
                    </p>
                  )}
                  <button className="btn-primary block" type="submit">
                    {pick({ en: 'Submit transfer proof', ar: 'إرسال إثبات التحويل' })}
                  </button>
                </fieldset>
              </form>
            </>
          )}
          <div className="button-row">
            {!finished && (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => check('status')}
              >
                {busy
                  ? t.checkout.processing
                  : pick({ en: 'Check transfer status', ar: 'تحقّق من حالة التحويل' })}
              </button>
            )}
            {canPay && (
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={() => check('cancel')}
              >
                {pick({ en: 'Cancel unpaid order', ar: 'إلغاء الطلب غير المدفوع' })}
              </button>
            )}
            {['paid', 'refunded', 'partial_refund'].includes(status) && (
              <Link to={'/order-tracking/' + record.orderNumber} className="btn-primary">
                {pick({ en: 'Track order', ar: 'تتبّع الطلب' })}
              </Link>
            )}
            <button type="button" className="link-btn" disabled={busy} onClick={onClose}>
              {pick({ en: 'Back to checkout', ar: 'العودة إلى إتمام الطلب' })}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
