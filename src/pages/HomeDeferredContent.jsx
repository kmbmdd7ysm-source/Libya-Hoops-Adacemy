import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import SmartImage from '../components/common/SmartImage';
import Price from '../components/common/Price';
import Icon from '../components/icons/Icon';
import { trainingDetailPath } from '../data/trainingDiscovery';
import ProductCard from '../components/shop/ProductCard';
import { products, featuredProducts, newArrivals } from '../data/products';
import { featuredTraining, onlineTraining } from '../data/onlineTraining';

export default function HomeDeferredContent() {
  const { pick } = useLanguage();

  const availableTraining = onlineTraining.filter((program) => program.available !== false);
  const featuredTrainingIds = new Set(
    featuredTraining()
      .filter((program) => program.available !== false)
      .map((program) => program.id),
  );
  const training = [
    ...availableTraining.filter((program) => featuredTrainingIds.has(program.id)),
    ...availableTraining.filter((program) => !featuredTrainingIds.has(program.id)),
  ].slice(0, 3);

  // Homepage shelf must show products visitors can actually order.
  // The featured flag may also be used for upcoming collections.
  const availableGear = products.filter(
    (product) =>
      product.available !== false &&
      !product.comingSoon &&
      product.availability === 'in-stock' &&
      product.price > 0,
  );
  const featuredGear = featuredProducts().filter((product) => availableGear.includes(product));
  const arrivalGear = newArrivals().filter((product) => availableGear.includes(product));
  const gear = (
    featuredGear.length ? featuredGear : arrivalGear.length ? arrivalGear : availableGear
  ).slice(0, 4);

  return (
    <div className="home-edition">
      {training.length > 0 && (
        <section className="edition-training" aria-labelledby="edition-training-title">
          <header className="edition-heading">
            <h2 id="edition-training-title">{pick({ en: 'Online training', ar: 'التدريب أونلاين' })}</h2>
            <Link to="/online-training">{pick({ en: 'All programs', ar: 'كل البرامج' })}<Icon name="arrow" size={18} /></Link>
          </header>
          <div className="edition-plans">
            {training.map((program) => {
              const option = program.purchaseOptions?.length ? program.purchaseOptions.reduce((lowest, next) => next.price < lowest.price ? next : lowest) : null;
              return (
                <Link className="edition-plan" key={program.id} to={trainingDetailPath(program, option?.id)}>
                  <SmartImage src={program.coverImage} alt="" width={960} height={660} />
                  <div className="edition-plan-copy">
                    <p>{pick(program.outcomes)?.[0]}</p>
                    <h3><bdi>{pick(program.title)}</bdi></h3>
                    <div className="edition-plan-meta">
                      <span>{pick(option?.duration || program.duration)}</span>
                      <Price amount={option?.price ?? program.price} size="sm" />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
      {gear.length > 0 && (
        <section className="edition-gear" aria-labelledby="edition-gear-title">
          <header className="edition-heading">
            <h2 id="edition-gear-title">{pick({ en: 'Academy gear', ar: 'منتجات الأكاديمية' })}</h2>
            <Link to="/shop">{pick({ en: 'Visit the store', ar: 'ادخل للمتجر' })}<Icon name="arrow" size={18} /></Link>
          </header>
          <div className="edition-shelf">{gear.map((product) => <ProductCard key={product.id} product={product} editorial />)}</div>
          <nav className="edition-categories" aria-label={pick({ en: 'Collections', ar: 'المجموعات' })}>
            <Link to="/shop/clothing">{pick({ en: 'Clothing', ar: 'الملابس' })}<Icon name="arrow" size={18} /></Link>
            <Link to="/shop/accessories">{pick({ en: 'Accessories', ar: 'الإكسسوارات' })}<Icon name="arrow" size={18} /></Link>
          </nav>
        </section>
      )}
      <Link className="edition-story" to="/about">
        <img src="/images/programs/youth-development.webp" alt="" loading="lazy" />
        <span>{pick({ en: 'Our academy', ar: 'قصّة الأكاديمية' })}<Icon name="arrow" /></span>
      </Link>
    </div>
  );
}
