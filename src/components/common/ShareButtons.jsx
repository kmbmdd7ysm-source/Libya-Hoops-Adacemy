import { useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import { publicShareUrl, share } from '../../utils/sharing';
import Icon from '../icons/Icon';
import Modal from './Modal';

// Move focus only on the user's failed copy action. A passive effect can run
// after the field has appeared and steal a later keyboard interaction.
function focusManualLink(input) {
  input?.focus();
}

/**
 * @param {{ title: string, text: string, label?: string, color?: string, size?: string }} props
 */
export default function ShareButtons({ title, text, label, color, size }) {
  const { t, pick } = useLanguage();
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const trigger = useRef(null);
  const request = useRef(0);
  const location = useLocation();
  const url = publicShareUrl(window.location.origin, location, { color, size });
  const caption = label || t.common.share;

  function close() {
    request.current++;
    setOpen(false);
    setFeedback('');
  }

  async function act(method) {
    const attempt = ++request.current;
    setFeedback('');
    try {
      await share({ title, text, url, method });
      if (request.current !== attempt) return;
      if (method === 'copy') setFeedback('copied');
      if (method === 'native') close();
    } catch (error) {
      if (request.current !== attempt || error?.name === 'AbortError') return;
      setFeedback(method === 'copy' ? 'manual' : 'error');
    }
  }

  return (
    <div className="share-row">
      <button
        ref={trigger}
        className="share-trigger"
        aria-label={caption}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Icon name="share" size={20} />
        {t.common.share}
      </button>
      <Modal open={open} onClose={close} title={caption} triggerRef={trigger}>
        <div className="share-sheet">
          <p className="share-subject">
            <bdi>{title}</bdi>
          </p>
          <div className="share-destinations">
            <button type="button" onClick={() => act('copy')}>
              <Icon name={feedback === 'copied' ? 'check' : 'copy'} size={19} />
              {t.common.copy}
            </button>
            {typeof navigator.share === 'function' && (
              <button type="button" onClick={() => act('native')}>
                <Icon name="share" size={19} />
                {pick({ en: 'More sharing options', ar: 'خيارات مشاركة أخرى' })}
              </button>
            )}
            {['whatsapp', 'x', 'email'].map((method) => (
              <button key={method} type="button" onClick={() => act(method)}>
                <Icon name={method} size={20} />
                {t.common[method]}
              </button>
            ))}
          </div>
          <div role="status" aria-live="polite">
            {feedback === 'copied' && t.common.copied}
            {feedback === 'manual' &&
              pick({ en: 'Automatic copying is unavailable.', ar: 'تعذّر نسخ الرابط تلقائياً.' })}
            {feedback === 'error' &&
              pick({
                en: 'Sharing is unavailable. You can copy the link.',
                ar: 'تعذّرت المشاركة. يمكنك نسخ الرابط.',
              })}
          </div>
          {feedback === 'manual' && (
            <label className="manual-share">
              {pick({ en: 'Select the link to copy it manually', ar: 'حدّد الرابط وانسخه يدوياً' })}
              <input
                aria-label={pick({ en: 'Link to copy', ar: 'رابط للنسخ' })}
                dir="ltr"
                ref={focusManualLink}
                readOnly
                value={url}
                onFocus={(event) => event.target.select()}
              />
            </label>
          )}
        </div>
      </Modal>
    </div>
  );
}
