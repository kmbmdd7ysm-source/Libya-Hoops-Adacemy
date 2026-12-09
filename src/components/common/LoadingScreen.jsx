import { SITE } from '../../config';
import { useLanguage } from '../../context/LanguageContext';

export default function LoadingScreen() {
  const { t } = useLanguage();
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <img src={SITE.logo} alt="" width="88" height="88" />
      <div className="loading-ring" aria-hidden="true" />
      <span className="loading-label">{t.a11y.loading}</span>
    </div>
  );
}
