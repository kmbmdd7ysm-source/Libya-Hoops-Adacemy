import { useSectionAnchor } from '../hooks/useSectionAnchor';
import Icon from '../components/icons/Icon';
import { useCookies } from '../context/CookieContext';
import { useLanguage } from '../context/LanguageContext';
import { SITE } from '../config';
import Seo from '../components/common/Seo';
import ServiceHeading from '../components/common/ServiceHeading';
import { getLegal } from '../data/legal';
import NotFoundPage from './NotFoundPage';

export default function LegalPage({ docKey }) {
  const { t, pick } = useLanguage();
  const { openPreferences } = useCookies();
  const doc = getLegal(docKey);
  useSectionAnchor('policy-');

  if (!doc) return <NotFoundPage />;

  return (
    <>
      <Seo title={pick(doc.title)} description={pick(doc.intro)} path={`/${docKey}`} />
      <ServiceHeading title={pick(doc.title)} />
      <section className="service-section">
        <div className="container legal-doc">
          <p className="legal-updated">
            {t.legal.lastUpdated}: {pick(SITE.legalUpdated)}
          </p>
          {doc.intro && <p className="lead">{pick(doc.intro)}</p>}
          {docKey === 'cookies' && (
            <button type="button" className="btn-secondary" onClick={openPreferences}>
              {t.cookie.manage}
            </button>
          )}
          <details className="policy-index">
            <summary>
              {pick({ en: 'On this page', ar: 'محتويات الصفحة' })}
              <Icon name="chevron" size={18} />
            </summary>
            <nav aria-label={pick({ en: 'Policy sections', ar: 'أقسام السياسة' })}>
              {doc.sections.map((s, i) => (
                <a
                  key={i}
                  href={'#policy-' + (i + 1)}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.currentTarget.closest('details').open = false;
                  }}
                >
                  {pick(s.h)}
                </a>
              ))}
            </nav>
          </details>
          {doc.sections.map((s, i) => (
            <section key={i} id={'policy-' + (i + 1)} tabIndex={-1} className="legal-section">
              <h2>{pick(s.h)}</h2>
              <p>{pick(s.p)}</p>
            </section>
          ))}
        </div>
      </section>
    </>
  );
}
