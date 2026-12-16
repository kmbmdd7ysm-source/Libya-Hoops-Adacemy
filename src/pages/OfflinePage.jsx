import { useEffect, useState } from 'react';
import Seo from '../components/common/Seo';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
export default function OfflinePage() {
  const { pick } = useLanguage();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const title = online
    ? pick({ en: 'Connection available', ar: 'الاتصال متاح' })
    : pick({ en: 'You are offline', ar: 'أنت غير متصل' });
  return (
    <section className="offline-page">
      <Seo title={title} path="/offline" noindex />
      <img src="/brand/lha-mark-white.png" alt="LHA" width="415" height="482" decoding="async" />
      <h1 aria-live="polite">{title}</h1>
      <p>
        {online
          ? pick({ en: 'You can return to the academy.', ar: 'تقدر ترجع لموقع الأكاديمية.' })
          : pick({
              en: 'Previously visited pages may still be available. Live actions require internet access.',
              ar: 'قد تظل الصفحات التي زرتها متاحة. الإجراءات المباشرة تحتاج إلى اتصال بالإنترنت.',
            })}
      </p>
      <Link to="/" className="btn-primary">
        {pick({ en: 'Return home', ar: 'العودة للرئيسية' })}
      </Link>
    </section>
  );
}
