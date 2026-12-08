import Icon from '../icons/Icon';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import SmartImage from '../common/SmartImage';
import Price from '../common/Price';
import Badge from '../common/Badge';
import { findTrainingOptionForDuration, trainingDetailPath } from '../../data/trainingDiscovery';

export default function TrainingCard({ program, eager = false, duration = 'all' }) {
  const { t, pick } = useLanguage();
  const matchingOption = findTrainingOptionForDuration(program, duration);
  const to = trainingDetailPath(program, matchingOption?.id);
  const displayedOptions = matchingOption ? [matchingOption] : (program.purchaseOptions ?? []);
  const hasOptions = displayedOptions.length > 0;
  const openProgram = pick({ en: 'View program', ar: 'عرض البرنامج' });
  return (
    <article className="training-card">
      <Link
        to={to}
        className="training-card-media"
        aria-label={`${openProgram}: ${pick(program.title)}`}
      >
        <SmartImage
          src={program.coverImage}
          alt=""
          width={1312}
          height={816}
          sizes="(min-width: 960px) 33vw, (min-width: 640px) 50vw, 100vw"
          className="training-card-img"
          eager={eager}
        />
        <span className="training-card-media-action" aria-hidden="true">
          {openProgram}
          <Icon name="arrow" size={16} />
        </span>
        <div className="training-card-badges">
          {program.available === false && <Badge tone="limited">{t.training.comingSoon}</Badge>}
        </div>
      </Link>
      <div className="training-card-body">
        <h3 className="training-card-title">
          <Link to={to}>{pick(program.title)}</Link>
        </h3>
        {program.marketingCaption && (
          <p className="training-card-caption">{pick(program.marketingCaption)}</p>
        )}
        <ul className="training-card-meta">
          {program.level && <li>{pick(program.level)}</li>}
          {program.duration && <li>{pick(program.duration)}</li>}
          {program.sessions && (
            <li>
              {program.sessions} {t.training.sessions}
            </li>
          )}
        </ul>
        {program.available !== false && hasOptions && (
          <ul
            className="training-card-plans"
            aria-label={pick({
              en: 'Available durations and prices',
              ar: 'المدد والأسعار المتاحة',
            })}
          >
            {displayedOptions.map((option) => (
              <li key={option.id}>
                <Link to={trainingDetailPath(program, option.id)} className="training-card-tier">
                  <span className="sr-only">{pick(program.title)}: </span>
                  <span className="training-card-tier-duration">
                    {pick(option.duration || option.label)}
                  </span>
                  <Price amount={option.price} size="sm" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div className="training-card-foot">
          {program.available === false ? (
            <span className="status-pill">{t.training.comingSoon}</span>
          ) : !hasOptions ? (
            <Price amount={program.price} compareAt={program.compareAt} size="sm" />
          ) : null}
          <Link to={to} className="training-card-link">
            {t.common.viewDetails} <Icon name="arrow" size={18} />
          </Link>
        </div>
      </div>
    </article>
  );
}
