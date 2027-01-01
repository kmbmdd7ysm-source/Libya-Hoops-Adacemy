import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import SmartImage from '../components/common/SmartImage';
import Price from '../components/common/Price';
import { storyCover } from '../data/academyStory';
import Icon from '../components/icons/Icon';
import { trainingDetailPath, trainingOption, trainingSelection } from '../data/trainingDiscovery';
import ProductCard from '../components/shop/ProductCard';
import { stockOf, useCatalogInventory } from '../hooks/useCatalogInventory';
import { storeCatalog } from '../utils/storeCatalog';
import { rotateProducts } from '../utils/productRotation';
import { featuredTraining, onlineTraining } from '../data/onlineTraining';
import { useTrainingOffers, withTrainingOffer } from '../services/trainingOffers';

export default function HomeDeferredContent() {
  const { pick } = useLanguage();
  const { key: visit } = useLocation();
  const stock = useCatalogInventory();
  const [pending, setPending] = useState(true);
  const offers = useTrainingOffers(true, setPending);

  const availableTraining = onlineTraining.filter((program) => program.available !== false);
  const featuredTrainingIds = new Set(
    featuredTraining()
      .filter((program) => program.available !== false)
      .map((program) => program.id),
  );
  const training = [
    ...availableTraining.filter((program) => featuredTrainingIds.has(program.id)),
    ...availableTraining.filter((program) => !featuredTrainingIds.has(program.id)),
  ]
    .slice(0, 3)
    .map((program) => withTrainingOffer(program, offers));

  // Homepage shelf must show products visitors can actually order.
  // The featured flag may also be used for upcoming collections.
  const availableGear = storeCatalog(stock).filter(
    (product) =>
      product.available !== false &&
      !product.comingSoon &&
      product.availability === 'in-stock' &&
      product.price > 0 &&
      product.variants.some((variant) => stockOf(variant, stock) > 0),
  );
  const gear = rotateProducts(availableGear, visit).slice(0, 4);

  return (
    <div className="home-edition">
      {training.length > 0 && (
        <section className="edition-training" aria-labelledby="edition-training-title">
          <header className="edition-heading">
            <h2 id="edition-training-title">
              {pick({ en: 'Featured programs', ar: 'برامج مختارة' })}
            </h2>
            <Link to="/online-training">
              {pick({ en: 'All programs', ar: 'كل البرامج' })}
              <Icon name="arrow" size={18} />
            </Link>
          </header>
          <div className="edition-plans">
            {training.map((program) => {
              const option = trainingOption(program);
              const to = trainingDetailPath(program, option?.id);
              const selection = trainingSelection(program, option);
              return (
                <article
                  className="edition-plan"
                  data-training={program.slug}
                  data-catalog-entry={program.id}
                  key={program.id}
                >
                  <Link
                    to={to}
                    className="edition-plan-photo"
                    data-catalog-link="photo"
                    aria-label={pick(program.title)}
                  >
                    <SmartImage src={program.coverImage} alt="" width={960} height={660} />
                  </Link>
                  <div className="edition-plan-copy">
                    <h3>
                      <Link to={to} data-catalog-link="name">
                        <bdi>{pick(program.title)}</bdi>
                      </Link>
                    </h3>
                    <p>{pick(program.outcomes)?.[0]}</p>
                    {program.purchaseOptions?.length ? (
                      <div
                        className="edition-plan-lengths"
                        role="group"
                        aria-label={pick({ en: 'Program options', ar: 'مدد البرنامج' })}
                      >
                        {program.purchaseOptions.map((tier) => (
                          <Link
                            key={tier.id}
                            to={trainingDetailPath(program, tier.id)}
                            data-catalog-link={tier.id}
                          >
                            <bdi>{pick(tier.duration || tier.label)}</bdi>
                            <Price pending={!offers && pending} amount={tier.price} size="sm" />
                            <Icon name="arrow" size={17} />
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <Link to={to} className="edition-plan-meta" data-catalog-link="details">
                        <bdi>{pick(selection.duration)}</bdi>
                        <Price pending={!offers && pending} amount={selection.price} size="sm" />
                        <Icon name="arrow" size={17} />
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      {gear.length > 0 && (
        <section className="edition-gear" aria-labelledby="edition-gear-title">
          <header className="edition-heading">
            <h2 id="edition-gear-title">{pick({ en: 'Gear picks', ar: 'مختارات المتجر' })}</h2>
            <Link to="/shop">
              {pick({ en: 'Visit the store', ar: 'زيارة المتجر' })}
              <Icon name="arrow" size={18} />
            </Link>
          </header>
          <div className="edition-shelf">
            {gear.map((product) => (
              <ProductCard key={product.id} product={product} editorial />
            ))}
          </div>
        </section>
      )}
      <Link className="edition-story" to="/about">
        <img src={storyCover} width="1312" height="816" alt="" loading="lazy" />
        <span>
          {pick({ en: 'About the academy', ar: 'عن الأكاديمية' })}
          <Icon name="arrow" />
        </span>
      </Link>
    </div>
  );
}
