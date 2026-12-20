import { currentCommerceSetting } from '../services/commerceSettings';
import { withTrainingOffer } from '../services/trainingOffers';
import { useAuth } from '../context/AuthContext';
import { useCatalogParams } from '../hooks/useCatalogParams';
import { writeScoped } from '../services/sync/storage';
import { useCommerce } from '../context/CommerceContext';
import { formatMoney } from '../services/money';
import { Link, useParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCart, cartKey } from '../context/CartContext';
import { SITE } from '../config';
import { breadcrumbSchema } from '../utils/breadcrumbSchema';
import Seo from '../components/common/Seo';
import { courseSchema } from '../components/common/structuredData';
import Breadcrumbs from '../components/common/Breadcrumbs';
import SmartImage from '../components/common/SmartImage';
import Price from '../components/common/Price';
import ShareButtons from '../components/common/ShareButtons';
import Accordion from '../components/common/Accordion';
import useTrainingCatalog from '../components/training/useTrainingCatalog';
import TrainingCard from '../components/training/TrainingCard';
import { getTraining, relatedTraining } from '../data/onlineTraining';
import { trainingDetailPath, trainingOption, trainingSelection } from '../data/trainingDiscovery';
import NotFoundPage from './NotFoundPage';
import PurchaseActions from '../components/shop/PurchaseActions';
import TrainingPaymentNotice from '../components/training/TrainingPaymentNotice';
import { isQuotedTrainingPlan } from '../utils/commerceGuard';
import {
  bankTransferEnabled,
  hostedPaymentMethod,
  isTrainingCashConfigured,
} from '../utils/payments';
import { useWishlist } from '../hooks/useWishlist';

export default function TrainingDetailPage() {
  const { offers, payment, pricesPending, checking } = useTrainingCatalog();
  const { slug } = useParams();
  const { t, pick, lang } = useLanguage();
  const { convert, currency, countryCode } = useCommerce();
  const userId = useAuth()?.user?.id;
  const { addItem } = useCart();
  const wishlist = useWishlist();
  const program = withTrainingOffer(getTraining(slug), offers);
  const [params, setParams] = useCatalogParams();
  const selectedOptionId = params.get('plan');
  const selectOption = (optionId) => {
    const next = new URLSearchParams(params);
    next.set('plan', optionId);
    setParams(next, { replace: true, preventScrollReset: true });
  };

  if (!program) return <NotFoundPage />;

  const comingSoon = program.available === false;
  const selectedOption = trainingOption(program, selectedOptionId);
  const {
    price: activePrice,
    compareAt: activeCompareAt,
    duration,
    sessions,
    resources,
  } = trainingSelection(program, selectedOption);
  const paymentsConfigured =
    isQuotedTrainingPlan(program.id, selectedOption?.id, activePrice, offers) &&
    (Boolean(hostedPaymentMethod(payment.methods, countryCode, currency)) ||
      isTrainingCashConfigured(payment, countryCode) ||
      bankTransferEnabled(payment, countryCode));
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

  const renderList = (title, field) => {
    const arr = pick(field);
    if (!Array.isArray(arr) || arr.length === 0) return null;
    return (
      <div className="detail-list-block">
        <h2>{title}</h2>
        <ul className="lesson-list">
          {arr.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </div>
    );
  };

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
  ].filter(Boolean);

  const curriculum = Array.isArray(program.curriculum)
    ? program.curriculum.map((mod) => ({
        title: pick(mod.title),
        content: (
          <ul className="lesson-list">
            {(pick(mod.lessons) || []).map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        ),
      }))
    : [];

  // The catalog provides lesson outlines first and only a preview for later phases.
  for (const phase of program.phasePreview || []) {
    curriculum.push({
      title: `${pick({ en: 'Phase', ar: 'المرحلة' })} ${phase.phase} · ${pick(phase.title)}`,
      content: <p>{pick(phase.days)}</p>,
    });
  }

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
        className={`detail-hero academy-training-detail${program.coverImage || program.trailerUrl ? '' : ' text-detail'}`}
        data-training={program.slug}
      >
        <div className="container detail-hero-grid">
          {(program.coverImage || program.trailerUrl) && (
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
                  src={program.coverImage}
                  alt={pick(program.title)}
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
              <h1 className="detail-title">
                <bdi>{pick(program.title)}</bdi>
              </h1>
              <p className="lead">{pick(program.marketingCaption || program.description)}</p>
            </header>
            <div className="detail-cta">
              {program.purchaseOptions?.length > 0 && (
                <fieldset className="training-purchase-options">
                  <legend>{pick({ en: 'Choose a plan', ar: 'اختر مدة البرنامج' })}</legend>
                  {program.purchaseOptions.map((option) => {
                    const before =
                      option.compareAt > option.price ? convert(option.compareAt) : null;
                    const now = option.price == null ? null : convert(option.price);
                    const saving = before != null && now != null ? before - now : 0;
                    return (
                      <label
                        key={option.id}
                        className={`training-purchase-option${selectedOption?.id === option.id ? ' active' : ''}`}
                      >
                        <input
                          className="sr-only"
                          type="radio"
                          name="training-access-plan"
                          value={option.id}
                          checked={selectedOption?.id === option.id}
                          onChange={() => selectOption(option.id)}
                        />
                        <span className="plan-choice-label">
                          <i aria-hidden="true" />
                          <strong>{pick(option.duration || option.label)}</strong>
                        </span>
                        <span>
                          <Price
                            pending={pricesPending}
                            amount={option.price}
                            compareAt={option.compareAt}
                            size="sm"
                          />
                          {saving > 0 && (
                            <small className="option-saving">
                              {pick({ en: 'Save', ar: 'وفّر' })}{' '}
                              <bdi>{formatMoney(saving, currency, lang)}</bdi>
                            </small>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              )}
              {!comingSoon && (
                <div className="training-active-price" aria-live="polite" aria-atomic="true">
                  <span>
                    {pick({ en: 'Plan total', ar: 'سعر الخطة' })}
                    {duration && (
                      <>
                        {' '}
                        · <bdi>{pick(duration)}</bdi>
                      </>
                    )}
                  </span>
                  <Price
                    pending={pricesPending}
                    amount={activePrice}
                    compareAt={selectedOption ? null : activeCompareAt}
                    size="lg"
                  />
                  {program.id === 'ot10' && (
                    <p className="training-access-period">
                      {selectedOption?.id === 'annual'
                        ? pick({
                            en: `Full program · ${sessions} sessions`,
                            ar: `البرنامج الكامل · ${sessions} حصة`,
                          })
                        : pick({
                            en: 'One month of access. The phases below cover the full program.',
                            ar: 'وصول لمدة شهر واحد. تعرض المراحل أدناه البرنامج الكامل.',
                          })}
                    </p>
                  )}
                </div>
              )}
              {comingSoon && (
                <p className="training-delivery-note">
                  {program.sourceDocument
                    ? pick({
                        en: 'Preview only. This program cannot be purchased.',
                        ar: 'للمعاينة فقط. لا يمكن شراء هذا البرنامج حالياً.',
                      })
                    : pick({
                        en: 'This program is in preparation and cannot be purchased yet.',
                        ar: 'البرنامج قيد التجهيز ولا يمكن شراؤه حالياً.',
                      })}
                </p>
              )}
              {!comingSoon && !checking && !paymentsConfigured && <TrainingPaymentNotice />}
              {comingSoon ? (
                <Link to="/online-training" className="academy-text-link">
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
                  en: 'Access starts after payment is confirmed and your plan is activated.',
                  ar: 'يبدأ التدريب بعد تأكيد الدفع وتفعيل خطتك.',
                })}{' '}
                {pick({
                  en: 'One-time purchase. Renewal is optional and requires a new payment.',
                  ar: 'الشراء لمرة واحدة. التجديد اختياري ويتطلب دفعة جديدة.',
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

      <section className="academy-plan-body">
        <div className="container detail-body">
          <div className="detail-lists">
            {program.marketingCaption &&
              pick(program.marketingCaption) !== pick(program.description) && (
                <div className="detail-list-block">
                  <h2 className="training-section-heading">
                    {pick({ en: 'Program overview', ar: 'عن البرنامج' })}
                  </h2>
                  <p>{pick(program.description)}</p>
                </div>
              )}
            {renderList(
              pick({ en: 'Program highlights', ar: 'مميزات البرنامج' }),
              program.programHighlights,
            )}
            {(program.outcomes || pick(program.forWho)) && (
              <div className="training-goals">
                {renderList(t.training.outcomes, program.outcomes)}
                {pick(program.forWho) && (
                  <div className="detail-list-block">
                    <h2>{t.training.forWho}</h2>
                    <p>{pick(program.forWho)}</p>
                  </div>
                )}
              </div>
            )}
            {renderList(t.training.included, resources)}
          </div>

          {curriculum.length > 0 && (
            <div className="detail-copy">
              <h2 className="training-section-heading">{t.training.curriculum}</h2>
              {program.curriculum.some((mod) => pick(mod.lessons)?.length) ? (
                <Accordion key={program.id} items={curriculum} />
              ) : (
                <ul className="academy-outline">
                  {curriculum.map((mod) => (
                    <li key={mod.title}>
                      <bdi>{mod.title}</bdi>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      {related.length > 0 && (
        <section className="section--muted training-related">
          <div className="container">
            <h2 className="training-section-heading">{t.training.related}</h2>
            <div className="card-grid card-grid--3">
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
