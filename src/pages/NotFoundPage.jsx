import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';

export default function NotFoundPage() {
  const { t, pick } = useLanguage();
  return (
    <>
      <Seo title={t.errors.notFoundTitle} description={t.errors.notFoundText} path="/404" noindex />
      <section className="notfound">
        <div className="container notfound-inner">
          <p className="notfound-code">404</p>
          <h1 className="display-title">{t.errors.notFoundTitle}</h1>
          <p>{t.errors.notFoundText}</p>
          <nav
            className="notfound-links"
            aria-label={pick({ en: 'Where to go next', ar: 'روابط مقترحة' })}
          >
            <Link to="/" className="btn-primary block">
              {t.errors.returnHome}
            </Link>
            <Link to="/shop" className="inline-link">
              {t.errors.visitShop}
            </Link>
            <Link to="/online-training" className="inline-link">
              {t.nav.onlineTraining}
            </Link>
            <Link to="/search" className="inline-link">
              {t.errors.searchSite}
            </Link>
          </nav>
        </div>
      </section>
    </>
  );
}
