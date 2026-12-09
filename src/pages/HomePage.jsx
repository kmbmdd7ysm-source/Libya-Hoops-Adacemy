import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { SITE } from '../config';
import Icon from '../components/icons/Icon';
import Seo, { organizationSchema } from '../components/common/Seo';
import CinematicHero from '../components/experience/CinematicHero';

const HomeDeferredContent = lazy(() => import('./HomeDeferredContent'));

const pathways = [
  {
    id: 'digital',
    href: '/online-training',
    image: '/images/training/full-body-strength.jpg',
    title: { en: 'Online training', ar: 'التدريب أونلاين' },
    action: { en: 'Explore programs', ar: 'اكتشف البرامج' },
  },
  {
    id: 'culture',
    href: '/shop',
    image: '/images/categories/clothing-hero-player.webp',
    title: { en: 'Academy shop', ar: 'متجر الأكاديمية' },
    action: { en: 'Shop the collection', ar: 'تسوّق المجموعة' },
  },
];

function DeferredHomeContent() {
  const anchorRef = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor || ready) return undefined;
    if (!('IntersectionObserver' in globalThis)) {
      setReady(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setReady(true);
        observer.disconnect();
      },
      { rootMargin: '280px 0px', threshold: 0 },
    );
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [ready]);

  return (
    <div ref={anchorRef} className={`home-deferred-anchor${ready ? ' is-ready' : ''}`}>
      {ready && (
        <Suspense fallback={null}>
          <HomeDeferredContent />
        </Suspense>
      )}
    </div>
  );
}

export default function HomePage() {
  const { pick, t } = useLanguage();

  return (
    <>
      <Seo
        title={`${SITE.name} — ${pick(SITE.slogan)}`}
        description={t.home.heroText}
        path="/"
        jsonLd={organizationSchema()}
      />
      <CinematicHero />

      <section id="home-paths" className="home-v2-paths section" aria-labelledby="home-paths-title">
        <div className="container">
          <h2 id="home-paths-title" className="sr-only">{pick({ en: 'Training and shop', ar: 'التدريب والمتجر' })}</h2>
          <div className="home-v2-path-grid">
            {pathways.map((path) => (
              <Link to={path.href} className="home-v2-path" key={path.id} data-path={path.id}>
                <img
                  src={path.image}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width="800"
                  height="1000"
                />
                <span className="home-v2-path-shade" aria-hidden="true" />
                <span className="home-v2-path-content">
                  <strong>{pick(path.title)}</strong>
                  <span className="home-v2-path-action">
                    {pick(path.action)}
                    <Icon name="arrow" size={18} />
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="home-v2-gear-feature section" aria-labelledby="home-gear-feature-title">
        <div className="container">
          <div className="home-v2-gear-feature-head">
            <h2 id="home-gear-feature-title" className="section-title">{pick({ en: 'Shop by collection', ar: 'مجموعات المتجر' })}</h2>
          </div>
          <div className="home-v2-gear-editorial">
            <Link to="/shop/clothing" className="home-v2-gear-tile home-v2-gear-tile--clothing">
              <img
                src="/images/categories/clothing-hero-player.webp"
                alt={pick({
                  en: 'Academy basketball apparel collection',
                  ar: 'مجموعة ملابس ليبيا هوبس أكاديمي',
                })}
                width="1312"
                height="820"
                loading="lazy"
                decoding="async"
              />
              <span className="home-v2-gear-tile-shade" aria-hidden="true" />
              <span className="home-v2-gear-tile-content">
                <strong>{pick({ en: 'Academy apparel', ar: 'ملابس الأكاديمية' })}</strong>
                <span className="home-v2-gear-tile-link">
                  {pick({ en: 'Shop clothing', ar: 'تسوّق الملابس' })} <Icon name="arrow" size={18} />
                </span>
              </span>
            </Link>
            <Link
              to="/shop/accessories"
              className="home-v2-gear-tile home-v2-gear-tile--accessories"
            >
              <img
                src="/images/categories/accessories-hero-player.webp"
                alt={pick({
                  en: 'Academy accessories collection preview',
                  ar: 'معاينة مجموعة إكسسوارات الأكاديمية',
                })}
                width="1312"
                height="820"
                loading="lazy"
                decoding="async"
              />
              <span className="home-v2-gear-tile-shade" aria-hidden="true" />
              <span className="home-v2-gear-tile-content">
                <strong>{pick({ en: 'Accessories', ar: 'الإكسسوارات' })}</strong>
                <span className="home-v2-gear-tile-link">
                  {pick({ en: 'View accessories', ar: 'شوف الإكسسوارات' })} <Icon name="arrow" size={18} />
                </span>
              </span>
            </Link>
          </div>
        </div>
      </section>

      <DeferredHomeContent />
    </>
  );
}
