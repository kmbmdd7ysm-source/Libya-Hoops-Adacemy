import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../icons/Icon';

/**
 * @typedef {{label: string} & (
 *   {to: string, onClick?: never} | {onClick: () => void, to?: never}
 * )} EmptyAction
 * @param {{ message: string, hint?: string, action?: EmptyAction, icon?: string }} props
 */
export default function EmptyState({ message, hint, action, icon = 'basketball' }) {
  const { t } = useLanguage();
  return (
    <div className="empty-state" role="status">
      <span className="empty-mark" aria-hidden="true">
        <Icon name={icon} size={36} />
      </span>
      <p className="empty-message">{message || t.common.results}</p>
      {hint && <p className="empty-hint">{hint}</p>}
      {action &&
        (action.to ? (
          <Link to={action.to} className="btn-secondary">
            {action.label}
          </Link>
        ) : (
          <button type="button" className="btn-secondary" onClick={action.onClick}>
            {action.label}
          </button>
        ))}
    </div>
  );
}
