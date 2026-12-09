import { Link, useLocation } from 'react-router-dom';
import { announcementBar } from '../../data/announcements';
import { useLanguage } from '../../context/LanguageContext';

export default function AnnouncementBar() {
  const { pick } = useLanguage();
  const { pathname } = useLocation();
  if (!announcementBar.enabled) return null;
  const isShop = /^\/(shop|products|cart|checkout)(\/|$)/.test(pathname);
  const message = isShop
    ? announcementBar.shop
    : pathname.startsWith('/online-training')
      ? announcementBar.gear
      : announcementBar.training;
  return (
    <div
      className="announcement-bar"
      role="region"
      aria-label={pick({ en: 'Academy announcements', ar: 'إعلانات الأكاديمية' })}
    >
      <div className="container announcement-inner">
        <Link to={message.link}>{pick(message)}</Link>
      </div>
    </div>
  );
}
