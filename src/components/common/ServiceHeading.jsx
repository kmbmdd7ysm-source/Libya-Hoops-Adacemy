import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../icons/Icon';

export default function ServiceHeading({ title, to = '/help' }) {
  const { pick, t } = useLanguage();
  return (
    <header className="container service-heading">
      {to && (
        <Link to={to}>
          <Icon name="back" size={16} />
          {to === '/' ? t.nav.home : pick({ en: 'Help', ar: 'المساعدة' })}
        </Link>
      )}
      <h1>{title}</h1>
    </header>
  );
}
