import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { withTrainingOffer } from '../services/trainingOffers';
import Icon from '../components/icons/Icon';
import { useCatalogParams } from '../hooks/useCatalogParams';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import PageHero from '../components/common/PageHero';
import Breadcrumbs from '../components/common/Breadcrumbs';
import useTrainingCatalog, { canChoosePlan } from '../components/training/useTrainingCatalog';
import TrainingCard from '../components/training/TrainingCard';
import TrainingPaymentNotice from '../components/training/TrainingPaymentNotice';
import { useCommerce } from '../context/CommerceContext';
import { isQuotedTrainingPlan } from '../utils/commerceGuard';
import EmptyState from '../components/common/EmptyState';
import { managedPrograms } from '../utils/managedTraining';
import { onlineTraining, suppliedTrainingPrograms } from '../data/onlineTraining';
import {
  durationFilters,
  findTrainingOptionForDuration,
  matchesTraining,
  trainingGoals,
} from '../data/trainingDiscovery';

const goalAnchor = 'training-goals';

export default function OnlineTrainingPage() {
  const { offers, payment, pricesPending, checking } = useTrainingCatalog();
  const { countryCode, currency } = useCommerce();
  const { t, pick } = useLanguage();
  const [params, setParams] = useCatalogParams();
  const { hash } = useLocation();

  // When the catalog is cached, the route announcement focuses its heading
  // in the same commit. Let it finish before focusing the requested group.
  useEffect(() => {
    if (hash !== '#' + goalAnchor) return;
    const frame = requestAnimationFrame(() => {
      const group = document.getElementById(goalAnchor);
      if (!group || document.querySelector('[role="dialog"][aria-modal="true"]:not([hidden])'))
        return;
      group.focus({ preventScroll: true });
      group.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash]);

  const requestedGoal = params.get('goal');
  const requestedDuration = params.get('duration');
  const goal = trainingGoals.some((item) => item.id === requestedGoal) ? requestedGoal : 'all';
  const duration = durationFilters.some((item) => item.id === requestedDuration)
    ? requestedDuration
    : 'all';

  const readyPrograms = [...onlineTraining, ...managedPrograms(offers)]
    .filter((program) => program.available !== false)
    .map((program) => withTrainingOffer(program, offers));
  const upcomingPrograms = onlineTraining.filter((program) => program.available === false);
  const filteredPrograms = readyPrograms.filter((program) =>
    matchesTraining(program, goal, duration),
  );
  const quoted = (filteredPrograms.length ? filteredPrograms : readyPrograms).some((program) => {
    if (!program.purchaseOptions?.length)
      return isQuotedTrainingPlan(program.id, null, program.price, offers);
    const selected = findTrainingOptionForDuration(program, duration);
    return (selected ? [selected] : program.purchaseOptions).some((option) =>
      isQuotedTrainingPlan(program.id, option.id, option.price, offers),
    );
  });
  const paymentsConfigured = quoted && canChoosePlan(payment, countryCode, currency);
  // Keep both filters in the URL so a route remount, refresh or shared link
  // preserves the complete selection instead of silently resetting the goal.
  const changeFilter = (field, value) => {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete(field);
    else next.set(field, value);
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const resetFilters = () => {
    const next = new URLSearchParams(params);
    next.delete('goal');
    next.delete('duration');
    setParams(next, { replace: true, preventScrollReset: true });
  };

  return (
    <>
      <Seo title={t.training.title} description={t.training.sub} path="/online-training" />
      <PageHero
        title={t.training.title}
        image="/images/training/full-body-strength.webp"
        position="center 10%"
      />
      <div className="container">
        <Breadcrumbs items={[{ label: t.training.title }]} />
      </div>

      <section className="training-discovery" aria-labelledby="training-ready-heading">
        <div className="container">
          <h2 id="training-ready-heading" className="sr-only">
            {pick({ en: 'Training programs', ar: 'برامج التدريب' })}
          </h2>
          <div className="training-discovery-controls">
            {[
              {
                id: goalAnchor,
                field: 'goal',
                value: goal,
                options: trainingGoals,
                label: pick({ en: 'Training goal', ar: 'هدف التدريب' }),
              },
              {
                field: 'duration',
                value: duration,
                options: durationFilters,
                label: pick({ en: 'Program length', ar: 'مدة البرنامج' }),
              },
            ].map(({ id, field, value, options, label }) => (
              <div
                key={field}
                id={id}
                tabIndex={id ? -1 : undefined}
                className="training-filter-block"
                role="group"
                aria-label={label}
              >
                <label className="training-filter-native">
                  <span>{label}</span>
                  <span className="training-filter-value" aria-hidden="true">
                    {pick(options.find((item) => item.id === value).label)}
                    <Icon name="chevron" size={20} />
                  </span>
                  <select
                    name={field}
                    value={value}
                    onChange={(e) => changeFilter(field, e.target.value)}
                  >
                    {options.map((item) => (
                      <option key={item.id} value={item.id}>
                        {pick(item.label)}
                      </option>
                    ))}
                  </select>
                </label>
                <h3 className="training-filter-heading">{label}</h3>
                <div className="training-filter-options">
                  {options.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={`training-filter-chip${value === item.id ? ' is-active' : ''}`}
                      aria-pressed={value === item.id}
                      onClick={() => changeFilter(field, item.id)}
                    >
                      {pick(item.label)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="training-filter-summary">
              <p role="status" aria-live="polite">
                {goal === 'all' && duration === 'all'
                  ? pick({
                      en: `${readyPrograms.length} programs`,
                      ar: `${readyPrograms.length} برامج`,
                    })
                  : pick({
                      en: `${filteredPrograms.length} of ${readyPrograms.length} programs`,
                      ar: `${filteredPrograms.length} من ${readyPrograms.length} برامج`,
                    })}
              </p>
              {filteredPrograms.length > 0 && (goal !== 'all' || duration !== 'all') && (
                <button type="button" className="training-clear-filters" onClick={resetFilters}>
                  {pick({ en: 'Clear filters', ar: 'مسح الفلاتر' })}
                </button>
              )}
            </div>
          </div>

          {filteredPrograms.length > 0 && !checking && !paymentsConfigured && (
            <TrainingPaymentNotice
              catalog
              correctCountry={quoted && canChoosePlan(payment, 'LY', currency)}
            />
          )}
          {filteredPrograms.length > 0 ? (
            <div className="card-grid training-discovery-grid">
              {filteredPrograms.map((program, index) => (
                <TrainingCard
                  eager={index < 2}
                  pending={pricesPending}
                  key={program.id}
                  program={program}
                  duration={duration}
                />
              ))}
            </div>
          ) : readyPrograms.length > 0 ? (
            <div className="training-filter-empty">
              <p>
                {pick({
                  en: 'No programs match this goal and duration.',
                  ar: 'لا توجد برامج تطابق الهدف والمدة المحددين.',
                })}
              </p>
              <button type="button" className="btn-secondary" onClick={resetFilters}>
                {pick({ en: 'Show all programs', ar: 'عرض جميع البرامج' })}
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {upcomingPrograms.length > 0 && (
        <section className="training-preview-section" aria-labelledby="training-upcoming-heading">
          <div className="container">
            <h2 id="training-upcoming-heading" className="training-section-heading">
              {pick({ en: 'Coming soon', ar: 'قيد التجهيز' })}
            </h2>
            <div className="card-grid training-upcoming">
              {upcomingPrograms.map((program) => (
                <TrainingCard key={program.id} program={program} preview />
              ))}
            </div>
          </div>
        </section>
      )}

      {suppliedTrainingPrograms.length > 0 && (
        <section
          className="section--muted training-preview-section"
          aria-labelledby="training-sources-heading"
        >
          <div className="container">
            <details className="academy-preview-index">
              <summary id="training-sources-heading">
                {pick({ en: 'Program previews', ar: 'معاينات البرامج' })}
                <span aria-hidden="true">{suppliedTrainingPrograms.length}</span>
                <Icon name="chevron" size={20} />
              </summary>
              <div className="academy-preview-list">
                {suppliedTrainingPrograms.map((program) => (
                  <TrainingCard key={program.id} program={program} />
                ))}
              </div>
            </details>
          </div>
        </section>
      )}

      {readyPrograms.length === 0 && (
        <div className="container">
          <EmptyState
            message={t.training.empty}
            action={{ label: t.common.contactUs, to: '/contact' }}
          />
        </div>
      )}
    </>
  );
}
