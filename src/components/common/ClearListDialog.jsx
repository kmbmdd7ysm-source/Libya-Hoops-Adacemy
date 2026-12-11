import { useId } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import Modal from './Modal';

export default function ClearListDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  action,
  triggerRef,
}) {
  const descriptionId = useId();
  const { pick } = useLanguage();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      describedBy={descriptionId}
      triggerRef={triggerRef}
    >
      <p id={descriptionId} className="clear-list-description">
        {description}
      </p>
      <div className="clear-list-actions">
        <button type="button" className="btn-secondary" onClick={onClose}>
          {pick({ en: 'Cancel', ar: 'إلغاء' })}
        </button>
        <button type="button" className="btn-primary" onClick={onConfirm}>
          {action}
        </button>
      </div>
    </Modal>
  );
}
