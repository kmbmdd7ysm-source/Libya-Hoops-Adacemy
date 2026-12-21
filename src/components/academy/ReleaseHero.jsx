import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../icons/Icon';
import { releaseCopy } from '../../data/sectionReleases';
import '../../styles/release-hero.css';

export default function ReleaseHero({
  art,
  status = releaseCopy.soon,
  title,
  description,
  primary,
  secondary,
}) {
  const { pick } = useLanguage();
  return (
    <header
      className="release-hero"
      style={{
        '--release-focus': art.focus,
        '--release-mobile-focus': art.mobileFocus || art.focus,
      }}
    >
      <picture key={art.src}>
        {art.mobileSrc && <source media="(max-width: 640px)" srcSet={art.mobileSrc} />}
        <img
          src={art.src}
          width="1312"
          height="816"
          alt=""
          fetchpriority="high"
          loading="eager"
          decoding="async"
          onLoad={(event) => {
            event.currentTarget.style.visibility = '';
          }}
          onError={(event) => {
            const img = event.currentTarget;
            const source = img.parentElement.querySelector('source');
            if (source && source.media !== 'not all' && img.currentSrc !== img.src) {
              source.media = 'not all';
            } else if (img.src.endsWith('.opt.webp')) {
              img.src = art.src.replace('.opt.webp', '.webp');
            } else {
              img.style.visibility = 'hidden';
            }
          }}
        />
      </picture>
      <div className="release-inner">
        <p className="release-status">{pick(status)}</p>
        <h1>{pick(title)}</h1>
        <p className="release-description">{pick(description)}</p>
        <div className="release-actions">
          {primary.to.startsWith('#') ? (
            <a className="release-primary btn-primary" href={primary.to}>
              {pick(primary.label)}
              <Icon name="chevron" size={18} />
            </a>
          ) : (
            <Link className="release-primary btn-primary" to={primary.to}>
              {pick(primary.label)}
              <Icon name="arrow" size={18} />
            </Link>
          )}
          {secondary && (
            <Link className="release-secondary" to={secondary.to}>
              {pick(secondary.label)}
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
