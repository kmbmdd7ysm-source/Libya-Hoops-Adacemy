import { Link } from 'react-router-dom';
import { SITE } from '../../config';
import { useLanguage } from '../../context/LanguageContext';
import { useCookies } from '../../context/CookieContext';
import { trackEvent } from '../../utils/analytics';
import { footerNav } from '../../data/navigation';
import { footerContacts } from '../../data/footerSocial';
import Newsletter from '../common/Newsletter';

export default function Footer() {
  const { t, pick } = useLanguage();
  const { openPreferences } = useCookies();

  const renderLinks = (items) =>
    items.map((l) => (
      <li key={l.to}>
        <Link to={l.to}>{l.key ? t.nav[l.key] : pick(l.label)}</Link>
      </li>
    ));

  return (
    <footer className="site-footer">
      <div className="container footer-top">
        <div className="footer-brand-col">
          <Link to="/" className="brand footer-brand" aria-label={SITE.name}>
            <img
              src={SITE.wordmarkLight}
              alt=""
              width="244"
              height="68"
              className="footer-brand-wordmark"
            />
          </Link>
          <p className="footer-slogan">{pick(SITE.slogan)}</p>
          <div className="footer-social" role="group" aria-label={t.footer.socialLinks}>
            {footerContacts.map(({ id, href, labelKey, external, icon }) => (
              <a
                key={id}
                href={href}
                {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                aria-label={t.footer.socialLabels[labelKey]}
                onClick={() => trackEvent('outbound_social', { network: id, source: 'footer' })}
              >
                <svg
                  className={`footer-social-icon footer-social-icon--${id}`}
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  focusable="false"
                >
                  {icon}
                </svg>
              </a>
            ))}
          </div>
        </div>

        <nav className="footer-col" aria-label={t.footer.shop}>
          <h2>{t.footer.shop}</h2>
          <ul>{renderLinks(footerNav.shop)}</ul>
        </nav>
        <nav className="footer-col" aria-label={t.footer.academy}>
          <h2>{t.footer.academy}</h2>
          <ul>{renderLinks(footerNav.academy)}</ul>
        </nav>
        <nav className="footer-col" aria-label={t.footer.help}>
          <h2>{t.footer.help}</h2>
          <ul>{renderLinks(footerNav.help)}</ul>
        </nav>

        <div className="footer-col footer-newsletter-col">
          <h2>{t.footer.newsletter}</h2>
          <p className="footer-nl-text">{t.newsletter.text}</p>
          <Newsletter compact />
        </div>
      </div>

      <div className="container footer-mid">
        <p className="footer-payment-note">{t.footer.payments}</p>
      </div>

      <div className="container footer-bottom">
        <nav className="footer-legal" aria-label={t.footer.legal}>
          {footerNav.legal.map((l) => (
            <Link key={l.to} to={l.to}>
              {t.nav[l.key]}
            </Link>
          ))}
          <button className="footer-link-button" onClick={openPreferences}>
            {t.common.changePreferences}
          </button>
        </nav>
        <p className="footer-copy">
          © {new Date().getFullYear()} {SITE.name}. {t.footer.rights}
        </p>
      </div>
    </footer>
  );
}
