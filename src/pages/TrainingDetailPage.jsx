import { currentCommerceSetting } from '../services/commerceSettings';
import { withTrainingOffer } from '../services/trainingOffers';
import { useAuth } from '../context/AuthContext';
import { useCatalogParams } from '../hooks/useCatalogParams';
import { writeScoped } from '../services/sync/storage';
import { useCommerce } from '../context/CommerceContext';
import { Link, useParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCart, cartKey } from '../context/CartContext';
import { SITE } from '../config';
import { breadcrumbSchema } from '../utils/breadcrumbSchema';
import Seo from '../components/common/Seo';
import { courseSchema } from '../components/common/structuredData';
import Breadcrumbs from '../components/common/Breadcrumbs';
import SmartImage from '../components/common/SmartImage';
import ShareButtons from '../components/common/ShareButtons';
import TrainingPlanSelector from '../components/training/TrainingPlanSelector';
import TrainingOverview from '../components/training/TrainingOverview';
import useTrainingCatalog, { canChoosePlan } from '../components/training/useTrainingCatalog';
import TrainingCard from '../components/training/TrainingCard';
import { managedProgram, managedId } from '../utils/managedTraining';
import { getTraining, relatedTraining } from '../data/onlineTraining';
import { trainingDetailPath, trainingOption, trainingSelection } from '../data/trainingDiscovery';
import NotFoundPage from './NotFoundPage';
import PurchaseActions from '../components/shop/PurchaseActions';
import TrainingPaymentNotice from '../components/training/TrainingPaymentNotice';
import { isQuotedTrainingPlan } from '../utils/commerceGuard';
import { useWishlist } from '../hooks/useWishlist';

export default function TrainingDetailPage() {
  const { offers, payment, pricesPending, checking } = useTrainingCatalog();
  const { slug } = useParams();
  const { t, pick, lang } = useLanguage();
  const { currency, countryCode } = useCommerce();
  const userId = useAuth()?.user?.id;
  const { addItem } = useCart();
  const wishlist = useWishlist();
  const program = withTrainingOffer(getTraining(slug) ?? managedProgram(slug, offers), offers);
  const [params, setParams] = useCatalogParams();
  const selectedOptionId = params.get('plan');
  const selectOption = (optionId) => {
    const next = new URLSearchParams(params);
    next.set('plan', optionId);
    setParams(next, { replace: true, preventScrollReset: true });
  };

  if (!program && managedId(slug) && pricesPending)
    return <p role="status">{pick({ en: 'Loading program…', ar: 'جارٍ تحميل البرنامج…' })}</p>;
  if (!program) return <NotFoundPage />;

  const comingSoon = program.available === false;
  const selectedOption = trainingOption(program, selectedOptionId);
  const plan = trainingSelection(program, selectedOption);
  const { price: activePrice, duration, sessions, resources } = plan;
  const quoted = isQuotedTrainingPlan(program.id, selectedOption?.id, activePrice, offers);
  const paymentsConfigured = quoted && canChoosePlan(payment, countryCode, currency);
  const toggleFavorite = () => {
    if (!wishlist.has(program.id))
      writeScoped(`lha.training-plan.${program.id}`, userId, selectedOption?.id || null);
    wishlist.toggle(program.id);
  };
  const crumbs = [
    { label: t.training.title, to: '/online-training' },
    { label: pick(program.title) },
  ];
  const related = relatedTraining(program).map((item) => withTrainingOffer(item, offers));

  const addToCart = () => {
    if (
      comingSoon ||
      !paymentsConfigured ||
      !currentCommerceSetting(payment) ||
      !isQuotedTrainingPlan(program.id, selectedOption?.id, activePrice, offers)
    )
      return;
    addItem({
      key: cartKey('training', program.id, selectedOption?.id || 'default'),
      type: 'training',
      fulfillmentType: 'digital_training',
      id: program.id,
      ...(program.revision ? { publicationRevision: program.revision } : {}),
      slug: program.slug,
      name: selectedOption
        ? {
            en: `${program.title.en} — ${selectedOption.label.en}`,
            ar: `${program.title.ar} — ${selectedOption.label.ar}`,
          }
        : program.title,
      image: program.coverImage,
      price: activePrice,
      href: trainingDetailPath(program, selectedOption?.id),
      purchaseOption: selectedOption?.id || null,
      quantity: 1,
    });
  };

  const facts = [
    !program.sourceDocument &&
      program.level && { label: t.training.level, value: pick(program.level) },
    program.recommendedAge && { label: t.training.age, value: pick(program.recommendedAge) },
    duration && { label: t.training.duration, value: pick(duration) },
    sessions && { label: t.training.sessions, value: String(sessions) },
    program.equipment && {
      label: t.training.equipment,
      value: pick(program.equipment).join(lang === 'ar' ? '، ' : ', '),
    },
    program.deliveryType && { label: t.training.delivery, value: pick(program.deliveryType) },
    program.sourceDocument &&
      resources && {
        label: t.training.included,
        value: pick(resources).join(lang === 'ar' ? '، ' : ', '),
      },
  ].filter((fact) => fact && fact.value);

  const jsonLd = [
    {
      ...courseSchema(pick(program.title), pick(program.description)),
      ...(!checking && program.centralOffer && activePrice
        ? {
            offers: {
              '@type': 'Offer',
              price: activePrice,
              url: SITE.domain + trainingDetailPath(program, selectedOption?.id),
              priceCurrency: SITE.currency,
              availability:
                comingSoon || !paymentsConfigured
                  ? 'https://schema.org/OutOfStock'
                  : 'https://schema.org/InStock',
            },
          }
        : {}),
    },
    breadcrumbSchema(t.nav.home, crumbs),
  ];

  // Text-only previews use the Academy's general training photo as decoration.
  const cover =
    program.coverImage || (program.sourceDocument && '/images/training/full-body-strength.webp');
  return (
    <>
      <Seo
        title={pick(program.title)}
        description={pick(program.description)}
        path={`/online-training/${program.slug}`}
        image={program.coverImage}
        jsonLd={jsonLd}
      />
      <div className="container">
        <Breadcrumbs items={crumbs} />
      </div>

      <section
        className={`detail-hero academy-training-detail${cover || program.trailerUrl ? '' : ' text-detail'}`}
        data-training={program.slug}
      >
        <div className="container detail-hero-grid">
          {(cover || program.trailerUrl) && (
            <div className="detail-media">
              {program.trailerUrl ? (
                <div className="video-embed">
                  <iframe
                    src={program.trailerUrl}
                    title={pick(program.title)}
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : (
                <SmartImage
                  src={cover}
                  alt={program.coverImage ? pick(program.title) : ''}
                  width={1312}
                  height={816}
                  eager
                  className="detail-image"
                />
              )}
            </div>
          )}
          <div className="detail-intro">
            <header className="plan-intro-heading">
              {comingSoon && (
                <p className="training-release">
                  {program.sourceDocument
                    ? pick({ en: 'Program preview', ar: 'معاينة البرنامج' })
                    : pick({ en: 'Coming soon', ar: 'قريبًا' })}
                </p>
              )}
              <h1 className="detail-title">
                <bdi>{pick(program.title)}</bdi>
              </h1>
              <p className="lead">{pick(program.marketingCaption || program.description)}</p>
            </header>
            <div className="detail-cta">
              {comingSoon ? (
                <p className="training-delivery-note">
                  {pick({
                    en: 'This program cannot be purchased yet.',
                    ar: 'لا يمكن شراء هذا البرنامج حاليًا.',
                  })}
                </p>
              ) : (
                <TrainingPlanSelector
                  program={program}
                  selected={selectedOption}
                  plan={plan}
                  pending={pricesPending}
                  onSelect={selectOption}
                />
              )}
              {!comingSoon && !checking && !paymentsConfigured && (
                <TrainingPaymentNotice
                  correctCountry={quoted && canChoosePlan(payment, 'LY', currency)}
                />
              )}
              {comingSoon ? (
                <Link to="/online-training" className="btn-primary">
                  {pick({ en: 'Browse available programs', ar: 'تصفح البرامج المتاحة' })}
                </Link>
              ) : (
                <PurchaseActions
                  quantity={1}
                  showQuantity={false}
                  onAdd={addToCart}
                  addDisabled={!paymentsConfigured}
                  favorite={wishlist.has(program.id)}
                  onFavorite={toggleFavorite}
                  actionLabel={
                    checking
                      ? pick({ en: 'Checking availability…', ar: 'جارٍ التحقق من التوفر…' })
                      : !paymentsConfigured
                        ? pick({ en: 'Unavailable', ar: 'غير متاح حالياً' })
                        : undefined
                  }
                />
              )}
            </div>
            {!comingSoon && (
              <p className="training-delivery-note">
                {pick({
                  en: 'Access begins after payment confirmation and plan activation. You pay once. Renewal is optional and requires a new payment.',
                  ar: 'يبدأ الوصول بعد تأكيد الدفع وتفعيل الخطة. الشراء لمرة واحدة، والتجديد اختياري ويتطلب دفعة جديدة.',
                })}
              </p>
            )}
            <div className="training-tools">
              {!comingSoon && (
                <Link
                  className="inline-link training-contact-link"
                  to={
                    '/contact?' +
                    new URLSearchParams({ type: 'program', program: 'online/' + program.slug })
                  }
                >
                  {pick({ en: 'Ask about this program', ar: 'استفسر عن البرنامج' })}
                </Link>
              )}
              <ShareButtons
                title={pick(program.title)}
                text={pick(program.description)}
                label={t.common.share}
              />
            </div>
          </div>
          {facts.length > 0 && (
            <dl className="plan-facts">
              {facts.map((f) => (
                <div key={f.label}>
                  <dt>{f.label}</dt>
                  <dd>
                    <bdi>{f.value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>

      <TrainingOverview program={program} resources={resources} />

      {related.length > 0 && (
        <section className="section--muted training-related">
          <div className="container">
            <h2 className="training-section-heading">{t.training.related}</h2>
            <div className="card-grid training-related-grid">
              {related.map((p) => (
                <TrainingCard key={p.id} program={p} pending={pricesPending} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
