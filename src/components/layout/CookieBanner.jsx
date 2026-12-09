import { useEffect, useRef, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { Link } from 'react-router-dom';
import { useCookies } from '../../context/CookieContext';
import { useLanguage } from '../../context/LanguageContext';

export default function CookieBanner() {
  const { consent, save, preferencesOpen, openPreferences, closePreferences } = useCookies();
  const { t } = useLanguage();
  const manage = preferencesOpen;
  const [analytics, setAnalytics] = useState(Boolean(consent?.analytics));
  const dialogRef = useRef(null);
  const visible = !consent || preferencesOpen;

  useEffect(() => {
    if (preferencesOpen) {
      setAnalytics(Boolean(consent?.analytics));
    }
  }, [preferencesOpen, consent]);

  useDialogFocus(preferencesOpen, dialogRef, closePreferences, {
    initial: '.cookie-options input:not(:disabled)',
  });

  if (!visible) return null;
  return (
    <>
      {manage && (
        <div
          className="cookie-preferences-backdrop"
          aria-hidden="true"
          onClick={closePreferences}
        />
      )}
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="cookie-banner"
        role={manage ? 'dialog' : 'region'}
        aria-modal={manage || undefined}
        aria-label={manage ? t.a11y.cookieDialog : t.cookie.title}
      >
        <div className="cookie-banner-inner">
          <div className="cookie-banner-text">
            <h2>{t.cookie.title}</h2>
            <p>
              {t.cookie.text}{' '}
              <Link to="/cookies" onClick={closePreferences}>
                {t.nav.cookies}
              </Link>
            </p>
          </div>
          {manage && (
            <div className="cookie-options">
              <label className="cookie-option">
                <input type="checkbox" checked disabled />
                <span>
                  <b>{t.cookie.necessary}</b>
                  <small>{t.cookie.always}</small>
                </span>
              </label>
              <label className="cookie-option">
                <input
                  type="checkbox"
                  checked={analytics}
                  onChange={(e) => setAnalytics(e.target.checked)}
                />
                <span>
                  <b>{t.cookie.analytics}</b>
                  <small>{t.cookie.analyticsHelp}</small>
                </span>
              </label>
            </div>
          )}
          <div className="cookie-buttons">
            {manage ? (
              <>
                <button className="btn-primary" onClick={() => save(analytics)}>
                  {t.cookie.save}
                </button>
                <button className="btn-secondary" onClick={closePreferences}>
                  {t.cookie.close}
                </button>
              </>
            ) : (
              <>
                <button className="btn-primary" onClick={() => save(true)}>
                  {t.cookie.accept}
                </button>
                <button className="btn-secondary" onClick={() => save(false)}>
                  {t.cookie.reject}
                </button>
                <button className="cookie-settings-link" onClick={openPreferences}>
                  {t.cookie.manage}
                </button>
              </>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
