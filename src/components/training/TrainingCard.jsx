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

export default function TrainingCard({ program, eager = false, duration = 'all', saved = false }) {
  const { t, pick } = useLanguage();
  const userId = useAuth()?.user?.id;
  const remembered = saved && readScoped(`lha.training-plan.${program.id}`, userId, null);
  const matchingOption = findTrainingOptionForDuration(program, duration);
  const selected = matchingOption || trainingOption(program, remembered);
  const to = trainingDetailPath(program, matchingOption?.id || remembered);
  const showPrices = program.available !== false;
  const options = matchingOption ? [matchingOption] : program.purchaseOptions || [];
  const plan = trainingSelection(program, selected);
  const summary =
    pick(program.outcomes)?.[0] || pick(program.marketingCaption || program.description);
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
        {program.level && !program.sourceDocument && (
          <p className="program-level">{pick(program.level)}</p>
        )}
        <h3 className="training-card-title">
          <Link to={to} data-catalog-link="name">
            <bdi>{pick(program.title)}</bdi>
          </Link>
        </h3>
        {summary && <p className="training-card-caption">{summary}</p>}
        {showPrices && options.length > 0 ? (
          <ul
            className="training-card-plans"
            aria-label={pick({ en: 'Durations and prices', ar: 'المدد والأسعار' })}
          >
            {options.map((option) => (
              <li key={option.id}>
                <Link
                  to={trainingDetailPath(program, option.id)}
                  data-catalog-link={option.id}
                  className="training-card-tier"
                >
                  <span>{pick(option.duration || option.label)}</span>
                  <Price amount={option.price} size="sm" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          showPrices && (
            <div className="flat-training-plan">
              <bdi>{pick(plan.duration)}</bdi>
              <Price amount={plan.price} compareAt={plan.compareAt} size="sm" />
            </div>
          )
        )}
        <div className="training-card-foot">
          <Link to={to} className="training-card-link" data-catalog-link="details">
            {showPrices
              ? t.common.viewDetails
              : pick({ en: 'Preview program', ar: 'معاينة البرنامج' })}
            <Icon name="arrow" size={18} />
          </Link>
        </div>
      </div>
    </article>
  );
}
