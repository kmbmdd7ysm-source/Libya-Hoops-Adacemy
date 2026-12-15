import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../icons/Icon';

// Accessible modal with focus handling + Escape to close + backdrop click.
/**
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   title: string,
 *   children: import('react').ReactNode,
 *   labelledBy?: string,
 *   describedBy?: string,
 *   triggerRef: {current: HTMLElement | null}
 * }} props
 */
export default function Modal({
  open,
  onClose,
  title,
  children,
  labelledBy,
  describedBy,
  triggerRef,
}) {
  const { t, dir } = useLanguage();
  const ref = useRef(null);
  const titleId = useId();
  useDialogFocus(open, ref, onClose, { initial: '.modal-close', trigger: triggerRef });
  if (!open) return null;
  return createPortal(
    <div
      className="modal-backdrop"
      dir={dir}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy || titleId}
        aria-describedby={describedBy}
        ref={ref}
        tabIndex={-1}
      >
        <div className="modal-head">
          {title && (
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
          )}
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label={t.common.close}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
