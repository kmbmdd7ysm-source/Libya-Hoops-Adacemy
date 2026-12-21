import { useId } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../icons/Icon';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { readScoped } from '../../services/sync/storage';
import SmartImage from '../common/SmartImage';
import Price from '../common/Price';
import {
  findTrainingOptionForDuration,
  trainingDetailPath,
  trainingOption,
  trainingSelection,
} from '../../data/trainingDiscovery';

export default function TrainingCard({
  program,
  eager = false,
  duration = 'all',
  saved = false,
  pending = false,
  preview = false,
}) {
  const { pick, t } = useLanguage();
  const titleId = useId();
  const userId = useAuth()?.user?.id;
  const remembered = saved && readScoped(`lha.training-plan.${program.id}`, userId, null);
  const matchingOption = findTrainingOptionForDuration(program, duration);
  const selected = matchingOption || trainingOption(program, remembered);
  const to = trainingDetailPath(program, matchingOption?.id || remembered);
  const showPrices = program.available !== false;
  const options = matchingOption
    ? [matchingOption]
    : program.purchaseOptions?.length
      ? program.purchaseOptions
      : [trainingSelection(program, selected)];
  const details = program.sourceDocument
    ? []
    : [
        pick(program.level),
        pick(program.recommendedAge),
        !showPrices && pick(program.duration),
        !showPrices && !preview && t.training.comingSoon,
      ].filter(Boolean);
  const summary = pick(program.marketingCaption || program.description);
  return (
    <article
      className={`training-card academy-program-card${program.coverImage ? '' : ' text-program'}`}
      data-training={program.slug}
      data-catalog-entry={program.id}
    >
      {program.coverImage && (
        <Link
          to={to}
          className="training-card-media"
          data-catalog-link="photo"
          aria-label={pick(program.title)}
        >
          <SmartImage
            src={program.coverImage}
            alt=""
            width={1312}
            height={816}
            sizes="(min-width: 1100px) 32vw, (min-width: 700px) 48vw, 96vw"
            className="training-card-img"
            eager={eager}
          />
        </Link>
      )}
      <div className="training-card-body">
        <h3 className="training-card-title">
          <Link to={to} className="training-card-link" data-catalog-link="name">
            <bdi id={titleId}>{pick(program.title)}</bdi>
            <Icon name="arrow" size={20} />
          </Link>
        </h3>
        {details.length > 0 && (
          <p className="training-card-details">
            {details.map((value) => (
              <bdi key={value}>{value}</bdi>
            ))}
          </p>
        )}
        {summary && <p className="training-card-caption">{summary}</p>}
        {showPrices && (
          <ul
            className="training-card-plans"
            aria-label={pick({ en: 'Durations and prices', ar: 'المدد والأسعار' })}
          >
            {options.map((option) => {
              const planId = option.id || 'standard';
              const linkId = `${titleId}-${planId}`;
              return (
                <li key={planId}>
                  <Link
                    id={linkId}
                    aria-labelledby={`${titleId} ${linkId}`}
                    to={option.id ? trainingDetailPath(program, option.id) : to}
                    data-catalog-link={planId}
                    className="training-card-tier"
                  >
                    <bdi>{pick(option.duration || option.label)}</bdi>{' '}
                    <Price
                      amount={option.price}
                      compareAt={option.compareAt}
                      size="sm"
                      pending={pending}
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </article>
  );
}
