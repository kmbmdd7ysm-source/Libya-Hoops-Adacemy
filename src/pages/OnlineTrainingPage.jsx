import { useTrainingOffers, withTrainingOffer } from '../services/trainingOffers';
import Icon from '../components/icons/Icon';
import { useCatalogParams } from '../hooks/useCatalogParams';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import PageHero from '../components/common/PageHero';
import Breadcrumbs from '../components/common/Breadcrumbs';
import TrainingCard from '../components/training/TrainingCard';
import TrainingPaymentNotice from '../components/training/TrainingPaymentNotice';
import { useCommerce } from '../context/CommerceContext';
import { isQuotedTrainingPlan } from '../utils/commerceGuard';
import {
  bankTransferEnabled,
  hostedPaymentMethod,
  isTrainingCashConfigured,
  usePaymentSettings,
} from '../utils/payments';
import EmptyState from '../components/common/EmptyState';
import { onlineTraining, suppliedTrainingPrograms } from '../data/onlineTraining';
import {
  durationFilters,
  findTrainingOptionForDuration,
  matchesTraining,
  trainingGoals,
} from '../data/trainingDiscovery';

export default function OnlineTrainingPage() {
  const offers = useTrainingOffers();
  const payment = usePaymentSettings();
  const { countryCode, currency } = useCommerce();
  const { t, pick } = useLanguage();
  const [params, setParams] = useCatalogParams();
  const requestedGoal = params.get('goal');
  const requestedDuration = params.get('duration');
  const goal = trainingGoals.some((item) => item.id === requestedGoal) ? requestedGoal : 'all';
  const duration = durationFilters.some((item) => item.id === requestedDuration)
    ? requestedDuration
    : 'all';

  const readyPrograms = onlineTraining
    .filter((program) => program.available !== false)
    .map((program) => withTrainingOffer(program, offers));
  const upcomingPrograms = onlineTraining.filter((program) => program.available === false);
  const filteredPrograms = readyPrograms.filter((program) =>
    matchesTraining(program, goal, duration),
  );
  const paymentsConfigured =
    (hostedPaymentMethod(payment.methods, countryCode, currency) ||
      isTrainingCashConfigured(payment, countryCode) ||
      bankTransferEnabled(payment, countryCode)) &&
    (filteredPrograms.length ? filteredPrograms : readyPrograms).some((program) => {
      if (!program.purchaseOptions?.length)
        return isQuotedTrainingPlan(program.id, null, program.price, offers);
      const selected = findTrainingOptionForDuration(program, duration);
      return (selected ? [selected] : program.purchaseOptions).some((option) =>
        isQuotedTrainingPlan(program.id, option.id, option.price, offers),
      );
    });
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
        position="center 42%"
      />
      <div className="container">
        <Breadcrumbs items={[{ label: t.training.title }]} />
      </div>

      <section className="section training-discovery" aria-labelledby="training-ready-heading">
        <div className="container">
          <h2 id="training-ready-heading" className="sr-only">
            {pick({ en: 'Training programs', ar: 'برامج التدريب' })}
          </h2>
          <div className="training-discovery-controls">
            {[
              {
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
            ].map(({ field, value, options, label }) => (
              <div key={field} className="training-filter-block">
                <label className="training-filter-native">
                  <span>{label}</span>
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
                <div className="training-filter-options" role="group" aria-label={label}>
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
                {pick({
                  en: `${filteredPrograms.length} of ${readyPrograms.length} programs`,
                  ar: `${filteredPrograms.length} من ${readyPrograms.length} برامج`,
                })}
              </p>
              {(goal !== 'all' || duration !== 'all') && (
                <button type="button" className="training-clear-filters" onClick={resetFilters}>
                  {pick({ en: 'Clear filters', ar: 'امسح الفلاتر' })}
                </button>
              )}
            </div>
          </div>

          {readyPrograms.length > 0 && !paymentsConfigured && <TrainingPaymentNotice />}
          {filteredPrograms.length > 0 ? (
            <div className="card-grid card-grid--3 training-discovery-grid">
              {filteredPrograms.map((program, index) => (
                <TrainingCard
                  eager={index < 2}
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
                  en: 'No training system offers this exact goal and duration combination.',
                  ar: 'ما فيش برنامج يجمع الهدف والمدة اللي اخترتهم.',
                })}
              </p>
              <button type="button" className="btn-secondary" onClick={resetFilters}>
                {pick({ en: 'Show all programs', ar: 'عرض كل الأنظمة' })}
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {upcomingPrograms.length > 0 && (
        <section
          className="section training-preview-section"
          aria-labelledby="training-upcoming-heading"
        >
          <div className="container">
            <h2 id="training-upcoming-heading" className="section-title">
              {pick({ en: 'In Preparation', ar: 'قيد التجهيز' })}
            </h2>
            <p className="section-subtitle">
              {pick({
                en: 'These academy systems are being prepared and cannot be ordered yet.',
                ar: 'هذه الأنظمة قيد التجهيز وغير متاحة للطلب حالياً.',
              })}
            </p>
            <div className="card-grid card-grid--3">
              {upcomingPrograms.map((program) => (
                <TrainingCard key={program.id} program={program} />
              ))}
            </div>
          </div>
        </section>
      )}

      {suppliedTrainingPrograms.length > 0 && (
        <section
          className="section section--muted training-preview-section"
          aria-labelledby="training-sources-heading"
        >
          <div className="container">
            <details className="academy-preview-index">
              <summary id="training-sources-heading">
                {pick({ en: 'Programs under review', ar: 'برامج تحت المراجعة' })}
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
